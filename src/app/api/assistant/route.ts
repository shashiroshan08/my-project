import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { getVerifiedSessionForAction } from "@/lib/dal/auth";
import { buildAssistantContext } from "@/lib/dal/assistant";
import { requireRoomMember } from "@/lib/dal/rooms";
import { getAssistantProvider } from "@/lib/ai/provider";
import { isAuthConfigured } from "@/lib/env";
import {
  buildRateLimitErrorResponse,
  checkRateLimit,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  threadId: z.string().trim().min(1).max(100).optional(),
  prompt: z
    .string()
    .trim()
    .min(1, "Enter a question")
    .max(600, "Question must be 600 characters or fewer"),
});

export async function POST(request: Request) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: "Database is not configured." },
      { status: 503 }
    );
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limitResult = await checkRateLimit({
    namespace: "assistant:prompt",
    identifier: session.user.id,
    rule: RATE_LIMIT_POLICIES.assistantPrompt,
  });
  if (!limitResult.allowed) {
    return buildRateLimitErrorResponse(
      limitResult,
      "Too many questions. Please wait a minute and try again."
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid prompt." },
      { status: 400 }
    );
  }

  const { roomId, threadId: requestedThreadId, prompt } = parsed.data;
  const membership = await requireRoomMember(session.user.id, roomId);
  if (!membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const context = await buildAssistantContext(roomId);
  if (!context) {
    return NextResponse.json(
      { error: "Could not load room context." },
      { status: 404 }
    );
  }

  const db = getDb();
  const now = new Date();
  let activeThreadId = requestedThreadId ?? null;
  const creatingNewThread = !activeThreadId;

  try {
    if (activeThreadId) {
      // Verify thread belongs to BOTH this user AND this room
      const owned = await db
        .select({ id: schema.assistantThreads.id })
        .from(schema.assistantThreads)
        .where(
          and(
            eq(schema.assistantThreads.id, activeThreadId),
            eq(schema.assistantThreads.userId, session.user.id),
            eq(schema.assistantThreads.roomId, roomId)
          )
        )
        .limit(1);

      if (owned.length === 0) {
        return NextResponse.json({ error: "Thread not found." }, { status: 404 });
      }
    } else {
      activeThreadId = randomUUID();
    }

    const reply = await getAssistantProvider().reply(prompt, context);
    const userMsgId = randomUUID();
    const assistantMsgId = randomUUID();
    const replyTime = new Date(now.getTime() + 10);

    await db.transaction(async (tx) => {
      if (creatingNewThread) {
        await tx.insert(schema.assistantThreads).values({
          id: activeThreadId!,
          roomId,
          userId: session.user.id,
          title: prompt.slice(0, 60),
          createdAt: now,
          updatedAt: replyTime,
        });
      }

      await tx.insert(schema.assistantMessages).values([
        {
          id: userMsgId,
          threadId: activeThreadId!,
          role: "user",
          content: prompt,
          source: "deterministic-fallback",
          createdAt: now,
        },
        {
          id: assistantMsgId,
          threadId: activeThreadId!,
          role: "assistant",
          content: reply.message,
          source: reply.source,
          createdAt: replyTime,
        },
      ]);

      if (!creatingNewThread) {
        await tx
          .update(schema.assistantThreads)
          .set({ updatedAt: replyTime })
          .where(eq(schema.assistantThreads.id, activeThreadId!));
      }
    });

    return NextResponse.json(
      {
        threadId: activeThreadId,
        userMessage: {
          id: userMsgId,
          role: "user",
          content: prompt,
          source: "deterministic-fallback",
          createdAt: now.toISOString(),
        },
        assistantMessage: {
          id: assistantMsgId,
          role: "assistant",
          content: reply.message,
          source: reply.source,
          createdAt: replyTime.toISOString(),
        },
        insights: reply.insights,
        suggestedLinks: reply.suggestedLinks,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Could not process your request right now. Please try again." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
