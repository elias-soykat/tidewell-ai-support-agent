import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { conversations, handoffs, messages, toolRuns } from "@/db/schema";
import { getStaffSessionFromCookies } from "@/lib/auth";

const IdSchema = z.string().uuid();
const PatchSchema = z.object({
  status: z.enum(["active", "handed_off", "resolved"]).optional(),
  summary: z.string().max(300).optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getStaffSessionFromCookies(req.headers.get("cookie"));
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!IdSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid ID" }, { status: 400 });
  }

  try {
    const db = getDb();
    const convRows = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), isNull(conversations.evalRunId)))
      .limit(1);

    if (!convRows[0]) {
      return Response.json({ error: "Conversation not found" }, { status: 404 });
    }

    const [msgRows, traceRows, handoffRows] = await Promise.all([
      db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, id))
        .orderBy(asc(messages.createdAt)),
      db
        .select()
        .from(toolRuns)
        .where(eq(toolRuns.conversationId, id))
        .orderBy(asc(toolRuns.createdAt)),
      db
        .select()
        .from(handoffs)
        .where(eq(handoffs.conversationId, id))
        .orderBy(asc(handoffs.createdAt)),
    ]);

    return Response.json({
      conversation: convRows[0],
      messages: msgRows,
      toolRuns: traceRows,
      handoffs: handoffRows,
    });
  } catch (err) {
    console.error("Staff conversation GET error:", err);
    return Response.json(
      { error: "Database temporarily unavailable." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getStaffSessionFromCookies(req.headers.get("cookie"));
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!IdSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid ID" }, { status: 400 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = PatchSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "Invalid update payload" }, { status: 400 });
  }

  try {
    const db = getDb();
    const updated = await db
      .update(conversations)
      .set({
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.summary !== undefined
          ? { summary: parsed.data.summary }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(conversations.id, id), isNull(conversations.evalRunId)))
      .returning();

    if (!updated[0]) {
      return Response.json({ error: "Conversation not found" }, { status: 404 });
    }
    return Response.json({ conversation: updated[0] });
  } catch (err) {
    console.error("Staff conversation PATCH error:", err);
    return Response.json(
      { error: "Database temporarily unavailable." },
      { status: 500 }
    );
  }
}
