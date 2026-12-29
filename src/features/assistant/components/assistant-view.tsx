"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  Home,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/input";
import {
  buildAssistantSuggestedLinks,
  classifyAssistantIntent,
  type AssistantSuggestedLink,
} from "@/lib/ai/intent";
import type {
  AssistantMessageDTO,
  AssistantThreadDTO,
  AssistantThreadSummaryDTO,
} from "@/lib/dal/assistant";
import { cn } from "@/lib/utils";

const QUICK_PROMPTS = [
  "Summarize our monthly spending vs budget",
  "What is my current balance and settlement plan?",
  "Which category has the highest or unusual spend?",
  "Which bills are due today or overdue?",
  "Any overdue household tasks we should rotate?",
];

interface AssistantViewProps {
  roomId: string | null;
  roomName: string | null;
  initialThread: AssistantThreadDTO | null;
  threads?: AssistantThreadSummaryDTO[];
  authConfigured: boolean;
}

function formatISTTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export function AssistantView({
  roomId,
  roomName,
  initialThread,
  threads = [],
  authConfigured,
}: AssistantViewProps) {
  const router = useRouter();
  const [threadId, setThreadId] = useState<string | null>(initialThread?.id ?? null);
  const [threadList, setThreadList] = useState<AssistantThreadSummaryDTO[]>(threads);
  const [messages, setMessages] = useState<
    (AssistantMessageDTO & { suggestedLinks?: AssistantSuggestedLink[] })[]
  >(initialThread?.messages ?? []);
  const [draft, setDraft] = useState("");
  const [isResponding, setIsResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const optimisticSeqRef = useRef(0);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, isResponding]);

  if (!authConfigured || !roomId || !roomName) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="RoomieFlow Assistant"
          description="Ask questions about your flat's spending, balances, bills, and household tasks."
        />
        <EmptyState
          icon={Home}
          title={authConfigured ? "Create or join a flat first" : "Database setup required"}
          description={
            authConfigured
              ? "The Smart Assistant answers strictly using your active flat's live data."
              : "Configure your environment variables and database to use the assistant."
          }
          action={
            authConfigured ? (
              <Link href="/rooms" className={buttonVariants({ variant: "primary", size: "sm" })}>
                Go to Rooms &amp; Members
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || isResponding) return;

    optimisticSeqRef.current += 1;
    const optimisticId = `optimistic-${optimisticSeqRef.current}`;
    const optimisticMsg: AssistantMessageDTO = {
      id: optimisticId,
      role: "user",
      content: trimmed,
      source: "deterministic-fallback",
      createdAt: new Date().toISOString(),
    };

    setError(null);
    setDraft("");
    setMessages((prev) => [...prev, optimisticMsg]);
    setIsResponding(true);

    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId,
          threadId: threadId ?? undefined,
          prompt: trimmed,
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        threadId?: string;
        userMessage?: AssistantMessageDTO;
        assistantMessage?: AssistantMessageDTO;
        suggestedLinks?: AssistantSuggestedLink[];
      };

      if (!res.ok || !data.userMessage || !data.assistantMessage) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        setError(data.error ?? "Could not generate an answer right now.");
        setDraft(trimmed);
        return;
      }

      if (data.threadId) {
        setThreadId(data.threadId);
        setThreadList((prev) => {
          const exists = prev.some((t) => t.id === data.threadId);
          const updatedAt = new Date().toISOString();
          if (exists) {
            return [
              ...prev.map((t) =>
                t.id === data.threadId ? { ...t, updatedAt } : t
              ),
            ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          }
          return [
            {
              id: data.threadId!,
              roomId,
              title: trimmed.slice(0, 60),
              updatedAt,
            },
            ...prev,
          ].slice(0, 15);
        });
      }

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticId),
        data.userMessage!,
        {
          ...data.assistantMessage!,
          suggestedLinks: data.suggestedLinks ?? [],
        },
      ]);
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setError("Network error while contacting RoomieFlow Assistant. Please try again.");
      setDraft(trimmed);
    } finally {
      setIsResponding(false);
    }
  };

  const startNewChat = () => {
    setThreadId(null);
    setMessages([]);
    setError(null);
    router.replace("/assistant");
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="RoomieFlow Assistant"
        description={`Real-time insights and Q&A grounded strictly in ${roomName}.`}
        badge={<Badge variant="default">Smart Insights</Badge>}
        actions={
          messages.length > 0 ? (
            <Button variant="outline" size="sm" onClick={startNewChat}>
              <RotateCcw className="h-3.5 w-3.5" />
              New Chat
            </Button>
          ) : undefined
        }
      />

      {/* Mobile thread switcher */}
      {threadList.length > 0 && (
        <div className="lg:hidden">
          <Select
            aria-label="Switch conversation thread"
            value={threadId ?? "NEW"}
            onChange={(e) => {
              const val = e.target.value;
              if (val === "NEW") startNewChat();
              else router.push(`/assistant?thread=${encodeURIComponent(val)}`);
            }}
          >
            <option value="NEW">+ New conversation</option>
            {threadList.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </Select>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-4 py-2.5 text-xs font-medium text-danger-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="flex h-[calc(100dvh-16rem)] min-h-[420px] max-h-[680px] min-w-0 flex-col lg:col-span-8">
          <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3 sm:px-5 sm:py-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-royal-700 text-white">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-navy-900">
                  Smart Household Assistant
                </p>
                <p className="truncate text-[11px] text-ink-500">Scoped to {roomName} only</p>
              </div>
            </div>
            <Badge variant="success">Read-only</Badge>
          </div>

          <div
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            aria-label="Assistant conversation"
            className="scrollbar-subtle flex-1 space-y-4 overflow-y-auto p-4 sm:p-5"
          >
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-8 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-soft-50 text-royal-700 ring-1 ring-sky-soft-200">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="text-base font-bold text-navy-900">
                  Ask anything about {roomName}
                </h2>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-ink-500">
                  Get instant spending summaries, balance checks, unusual expense alerts, bill
                  deadlines, and household task statuses using your live room data.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-1.5 lg:hidden">
                  {QUICK_PROMPTS.slice(0, 3).map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={isResponding}
                      onClick={() => void sendPrompt(prompt)}
                      className="rounded-full border border-sky-soft-200 bg-sky-soft-50 px-3 py-1.5 text-[11px] font-semibold text-royal-800 hover:bg-sky-soft-100"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((message, index) => {
                const isUser = message.role === "user";
                const previousUserPrompt =
                  !isUser && index > 0 && messages[index - 1]?.role === "user"
                    ? messages[index - 1].content
                    : "";
                const links = !isUser
                  ? message.suggestedLinks ??
                    (previousUserPrompt
                      ? buildAssistantSuggestedLinks(
                          classifyAssistantIntent(previousUserPrompt)
                        )
                      : [])
                  : [];

                return (
                  <div
                    key={message.id}
                    className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[80%] ${
                        isUser
                          ? "rounded-br-md bg-royal-700 text-white"
                          : "rounded-bl-md border border-border bg-surface-muted text-navy-900"
                      }`}
                    >
                      <p className="whitespace-pre-line">{message.content}</p>
                      {links.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/70 pt-2.5">
                          {links.map((link) => (
                            <Link
                              key={`${message.id}-${link.href}`}
                              href={link.href}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-soft-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-royal-700 transition-colors hover:bg-sky-soft-50"
                            >
                              {link.label}
                              <ArrowUpRight className="h-3 w-3" />
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                    <span className="mt-1 px-1 text-[11px] text-ink-500">
                      {formatISTTime(message.createdAt)}
                    </span>
                  </div>
                );
              })
            )}

            {isResponding && (
              <div
                role="status"
                className="flex items-center gap-2 text-xs font-medium text-ink-500"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin text-royal-700" />
                Analyzing {roomName} data...
              </div>
            )}
            <div ref={transcriptEndRef} />
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void sendPrompt(draft);
            }}
            className="shrink-0 border-t border-border p-3 sm:p-4"
          >
            <div className="flex items-end gap-2">
              <textarea
                aria-label="Message RoomieFlow Assistant"
                rows={1}
                placeholder="Ask about rent, electricity, tasks, or balances..."
                maxLength={600}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void sendPrompt(draft);
                  }
                }}
                className="min-h-[42px] max-h-28 flex-1 resize-none rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 transition-colors focus:border-royal-600 focus:outline-none focus:ring-2 focus:ring-royal-500/35"
              />
              <Button
                type="submit"
                disabled={!draft.trim() || isResponding}
                className="h-[42px] shrink-0"
              >
                {isResponding ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">Ask</span>
              </Button>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-ink-500">
              <span>Enter to send · Shift+Enter for new line</span>
              <span className="tabular-nums">{draft.length}/600</span>
            </div>
          </form>
        </Card>

        <div className="space-y-5 lg:col-span-4">
          {threadList.length > 0 && (
            <Card className="hidden lg:block">
              <CardContent className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-navy-900">Recent Chats</h2>
                  <button
                    type="button"
                    onClick={startNewChat}
                    className="text-xs font-semibold text-royal-700 hover:underline cursor-pointer"
                  >
                    + New
                  </button>
                </div>
                <div className="mt-3 space-y-1.5">
                  {threadList.slice(0, 6).map((t) => (
                    <Link
                      key={t.id}
                      href={`/assistant?thread=${encodeURIComponent(t.id)}`}
                      className={cn(
                        "flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors",
                        t.id === threadId
                          ? "border-royal-600 bg-sky-soft-50 text-royal-900"
                          : "border-border bg-surface-muted/60 text-ink-700 hover:border-sky-soft-200 hover:text-navy-900"
                      )}
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-royal-700" />
                      <span className="truncate">{t.title}</span>
                    </Link>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="p-5">
              <h2 className="text-sm font-bold text-navy-900">Quick Prompts</h2>
              <p className="mt-1 text-xs text-ink-500">
                Tap a suggestion to query live data from {roomName}.
              </p>
              <div className="mt-4 space-y-2">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isResponding}
                    onClick={() => void sendPrompt(prompt)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-surface-muted px-3.5 py-2.5 text-left text-xs font-semibold text-navy-900 transition-colors hover:border-royal-500 hover:bg-sky-soft-50 cursor-pointer disabled:opacity-60"
                  >
                    <span>{prompt}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-royal-700" />
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className="border-sky-soft-200 bg-sky-soft-50/70">
            <CardContent className="p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-royal-900">
                <ShieldCheck className="h-4 w-4 text-royal-700" />
                Private &amp; Read-Only
              </div>
              <p className="mt-2 text-xs leading-relaxed text-ink-700">
                Conversations are saved strictly to your personal account inside{" "}
                <strong>{roomName}</strong>. RoomieFlow Assistant never changes balances,
                deletes expenses, or sends payments.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
