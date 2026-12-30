import { and, asc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { z } from "zod";
import { ChatShell, type InitialChatMessage } from "@/components/chat/chat-shell";
import { getDb } from "@/db/index";
import { conversations, messages, toolRuns } from "@/db/schema";

export const dynamic = "force-dynamic";

const IdSchema = z.string().uuid();

const CARD_TOOL_NAMES = new Set([
  "create_booking",
  "evaluate_and_process_refund",
  "handoff_to_human",
]);

export default async function ChatConversationPage({
  params,
}: {
  params: Promise<{ conversationId: string }>;
}) {
  const { conversationId } = await params;

  if (!IdSchema.safeParse(conversationId).success) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#f4f7f8] p-6 text-center">
        <h1 className="text-lg font-semibold text-slate-900">
          Invalid chat link
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          That conversation link isn&apos;t valid.
        </p>
        <Link
          href="/"
          className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
        >
          Start a new chat
        </Link>
      </main>
    );
  }

  const db = getDb();
  const convRows = await db
    .select({ id: conversations.id, status: conversations.status })
    .from(conversations)
    .where(and(eq(conversations.id, conversationId), isNull(conversations.evalRunId)))
    .limit(1);

  if (!convRows[0]) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#f4f7f8] p-6 text-center">
        <h1 className="text-lg font-semibold text-slate-900">
          Conversation not found
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          This chat may have been removed or doesn&apos;t exist.
        </p>
        <Link
          href="/"
          className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
        >
          Start a new chat
        </Link>
      </main>
    );
  }

  const [rows, traceRows] = await Promise.all([
    db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
      })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(asc(messages.createdAt)),
    db
      .select({
        messageId: toolRuns.messageId,
        toolName: toolRuns.toolName,
        outputJson: toolRuns.outputJson,
        status: toolRuns.status,
      })
      .from(toolRuns)
      .where(eq(toolRuns.conversationId, conversationId))
      .orderBy(asc(toolRuns.createdAt)),
  ]);

  const cardsByMessageId = new Map<
    string,
    Array<{ toolName: string; output: unknown }>
  >();
  for (const tr of traceRows) {
    if (!tr.messageId || tr.status !== "ok" || !CARD_TOOL_NAMES.has(tr.toolName)) {
      continue;
    }
    const list = cardsByMessageId.get(tr.messageId) ?? [];
    list.push({ toolName: tr.toolName, output: tr.outputJson });
    cardsByMessageId.set(tr.messageId, list);
  }

  const initialMessages: InitialChatMessage[] = rows
    .filter((r) => r.role === "user" || r.role === "assistant")
    .map((r) => ({
      id: r.id,
      role: r.role as "user" | "assistant",
      content: r.content,
      toolCards: r.role === "assistant" ? (cardsByMessageId.get(r.id) ?? []) : [],
    }));

  return (
    <ChatShell
      initialConversationId={conversationId}
      initialMessages={initialMessages}
    />
  );
}
