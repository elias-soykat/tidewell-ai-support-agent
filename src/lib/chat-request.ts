import { z } from "zod";

// Validates incoming POST /api/chat bodies from Vercel AI SDK `useChat`.
// Prior messages may include `step-start`, `tool-*`, and `providerMetadata` parts;
// they are accepted structurally so multi-turn requests succeed, while callers MUST
// ignore client-supplied history and load authoritative transcript from Postgres.
const UserTextPartSchema = z.object({
  type: z.literal("text"),
  text: z.string().max(2000),
});

export const LatestUserMessageSchema = z.object({
  id: z.string().max(100).optional(),
  role: z.literal("user"),
  parts: z.array(UserTextPartSchema).min(1).max(10).optional(),
  content: z.string().max(2000).optional(),
});

export const ChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional().nullable(),
  messages: z.array(z.unknown()).min(1).max(60),
});

export type ParsedChatRequest =
  | { ok: true; conversationId: string | null; latestUserText: string }
  | { ok: false; status: 400; error: string };

export function parseChatRequestBody(rawBody: unknown): ParsedChatRequest {
  const parsed = ChatRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return { ok: false, status: 400, error: "Invalid chat request." };
  }

  const rawLatest = parsed.data.messages[parsed.data.messages.length - 1];
  const latestParsed = LatestUserMessageSchema.safeParse(rawLatest);
  if (!latestParsed.success) {
    return {
      ok: false,
      status: 400,
      error: "Latest message must be a valid text user message.",
    };
  }

  const latest = latestParsed.data;
  const text = Array.isArray(latest.parts)
    ? latest.parts
        .map((p) => p.text)
        .join("")
        .trim()
    : (latest.content ?? "").trim();

  if (!text) {
    return {
      ok: false,
      status: 400,
      error: "Please enter a message before sending.",
    };
  }
  if (text.length > 2000) {
    return {
      ok: false,
      status: 400,
      error: "Message is too long (maximum 2,000 characters).",
    };
  }

  return {
    ok: true,
    conversationId: parsed.data.conversationId ?? null,
    latestUserText: text,
  };
}
