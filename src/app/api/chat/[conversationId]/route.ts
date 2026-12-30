import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { conversations, messages } from "@/db/schema";

const IdSchema = z.string().uuid();

export async function GET(
  _req: Request,
  context: { params: Promise<{ conversationId: string }> }
) {
  const { conversationId } = await context.params;
  if (!IdSchema.safeParse(conversationId).success) {
    return Response.json({ error: "Invalid conversation ID." }, { status: 400 });
  }

  try {
    const db = getDb();
    const conv = await db
      .select({ id: conversations.id, status: conversations.status })
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), isNull(conversations.evalRunId)))
      .limit(1);

    if (!conv[0]) {
      return Response.json({ error: "Conversation not found." }, { status: 404 });
    }

    const rows = await db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        citedDocs: messages.citedDocs,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(asc(messages.createdAt));

    return Response.json(
      { conversation: conv[0], messages: rows },
      { headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err) {
    console.error("Chat GET error:", err);
    return Response.json(
      { error: "Unable to load conversation right now." },
      { status: 500 }
    );
  }
}
