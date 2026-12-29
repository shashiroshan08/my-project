"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Home,
  Loader2,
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
import { Input } from "@/components/ui/input";
import {
  buildAssistantSuggestedLinks,
  classifyAssistantIntent,
  type AssistantSuggestedLink,
} from "@/lib/ai/intent";
import type { AssistantMessageDTO, AssistantThreadDTO } from "@/lib/dal/assistant";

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
  authConfigured,
}: AssistantViewProps) {
  const [threadId, setThreadId] = useState<string | null>(initialThread?.id ?? null);
  const [messages, setMessages] = useState<
    (AssistantMessageDTO & { suggestedLinks?: AssistantSuggestedLink[] })[]
  >(initialThread?.messages ?? []);
  const [draft, setDraft] = useState("");
  const [isResponding, setIsResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
              : "Configure DATABASE_URL and BETTER_AUTH_SECRET in .env.local."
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

    setError(null);
    setDraft("");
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
        setError(data.error ?? "Could not generate an answer right now.");
        setDraft(trimmed);
        return;
      }

      if (data.threadId) setThreadId(data.threadId);
      setMessages((prev) => [
        ...prev,
        data.userMessage!,
        {
          ...data.assistantMessage!,
          suggestedLinks: data.suggestedLinks ?? [],
        },
      ]);
    } catch {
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
  };

  return (
    <div className="space-y-6">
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

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-4 py-2.5 text-xs font-medium text-danger-600"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="flex min-h-[520px] flex-col lg:col-span-8">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-royal-700 text-white">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-bold text-navy-900">Smart Household Assistant</p>
                <p className="text-[11px] text-ink-500">Scoped to {roomName} only</p>
              </div>
            </div>
            <Badge variant="success">Read-only</Badge>
          </div>

          <div className="scrollbar-subtle flex-1 space-y-4 overflow-y-auto p-5">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-12 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-soft-50 text-royal-700 ring-1 ring-sky-soft-200">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h3 className="text-base font-bold text-navy-900">
                  Ask anything about {roomName}
                </h3>
                <p className="mt-1 max-w-sm text-xs text-ink-500 leading-relaxed">
                  Get instant spending summaries, balance checks, unusual expense alerts, bill
                  deadlines, and household task statuses using your live Neon database data.
                </p>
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
                    <span className="mt-1 px-1 text-[10px] text-ink-400">
                      {formatISTTime(message.createdAt)}
                    </span>
                  </div>
                );
              })
            )}

            {isResponding && (
              <div className="flex items-center gap-2 text-xs font-medium text-ink-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-royal-700" />
                Analyzing {roomName} data...
              </div>
            )}
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void sendPrompt(draft);
            }}
            className="flex items-center gap-2 border-t border-border p-4"
          >
            <Input
              placeholder="Ask about rent, electricity, household tasks, or balances..."
              maxLength={600}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button type="submit" disabled={!draft.trim() || isResponding} className="shrink-0">
              {isResponding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">Ask</span>
            </Button>
          </form>
        </Card>

        <div className="space-y-5 lg:col-span-4">
          <Card>
            <CardContent className="p-5">
              <h3 className="text-sm font-bold text-navy-900">Quick Prompts</h3>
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
