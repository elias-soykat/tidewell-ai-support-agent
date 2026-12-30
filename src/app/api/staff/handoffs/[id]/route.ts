import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { conversations, handoffs } from "@/db/schema";
import { getStaffSessionFromCookies } from "@/lib/auth";

const IdSchema = z.string().uuid();
const PatchSchema = z.object({
  status: z.enum(["open", "resolved"]).optional(),
  staffNote: z.string().max(1000).optional(),
});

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
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  try {
    const db = getDb();
    const updated = await db
      .update(handoffs)
      .set({
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.staffNote !== undefined
          ? { staffNote: parsed.data.staffNote }
          : {}),
      })
      .where(and(eq(handoffs.id, id), isNull(handoffs.evalRunId)))
      .returning();

    if (!updated[0]) {
      return Response.json({ error: "Handoff not found" }, { status: 404 });
    }

    if (parsed.data.status === "resolved") {
      const stillOpen = await db
        .select({ id: handoffs.id })
        .from(handoffs)
        .where(
          and(
            eq(handoffs.conversationId, updated[0].conversationId),
            eq(handoffs.status, "open"),
            isNull(handoffs.evalRunId)
          )
        )
        .limit(1);

      if (stillOpen.length === 0) {
        await db
          .update(conversations)
          .set({ status: "resolved", updatedAt: new Date() })
          .where(
            and(
              eq(conversations.id, updated[0].conversationId),
              isNull(conversations.evalRunId)
            )
          );
      }
    }

    return Response.json({ handoff: updated[0] });
  } catch (err) {
    console.error("Staff handoff PATCH error:", err);
    return Response.json(
      { error: "Database temporarily unavailable." },
      { status: 500 }
    );
  }
}
