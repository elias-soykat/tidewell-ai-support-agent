import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db/index";
import {
  bookings,
  conversations,
  handoffs,
  ingestionAnomalies,
  orders,
  refunds,
  toolRuns,
} from "@/db/schema";
import { getStaffSessionFromCookies } from "@/lib/auth";

export async function GET(req: Request) {
  const session = await getStaffSessionFromCookies(req.headers.get("cookie"));
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = getDb();

    const [
      convRows,
      handoffRows,
      bookingRows,
      refundRows,
      orderRows,
      anomalyRows,
      failedToolRows,
    ] = await Promise.all([
      db
        .select()
        .from(conversations)
        .where(isNull(conversations.evalRunId))
        .orderBy(desc(conversations.updatedAt)),
      db
        .select()
        .from(handoffs)
        .where(isNull(handoffs.evalRunId))
        .orderBy(desc(handoffs.createdAt)),
      db
        .select()
        .from(bookings)
        .where(isNull(bookings.evalRunId))
        .orderBy(desc(bookings.createdAt)),
      db
        .select()
        .from(refunds)
        .where(isNull(refunds.evalRunId))
        .orderBy(desc(refunds.createdAt)),
      db
        .select({
          orderId: orders.orderId,
          source: orders.source,
          customerName: orders.customerName,
          zone: orders.zone,
          neighbourhood: orders.neighbourhood,
          appliance: orders.appliance,
          status: orders.status,
          technician: orders.technician,
          scheduledDate: orders.scheduledDate,
          timeWindow: orders.timeWindow,
          totalAmountCents: orders.totalAmountCents,
          paid: orders.paid,
          hasFlaggedInjection: orders.hasFlaggedInjection,
          dataAnomalies: orders.dataAnomalies,
        })
        .from(orders)
        .where(isNull(orders.evalRunId)),
      db
        .select()
        .from(ingestionAnomalies)
        .orderBy(desc(ingestionAnomalies.createdAt)),
      db
        .select({ conversationId: toolRuns.conversationId })
        .from(toolRuns)
        .innerJoin(conversations, eq(toolRuns.conversationId, conversations.id))
        .where(
          and(eq(toolRuns.status, "error"), isNull(conversations.evalRunId))
        ),
    ]);

    const failedByConv = new Map<string, number>();
    for (const row of failedToolRows) {
      failedByConv.set(
        row.conversationId,
        (failedByConv.get(row.conversationId) ?? 0) + 1
      );
    }

    const enrichedConvs = convRows.map((c) => ({
      ...c,
      failedToolCount: failedByConv.get(c.id) ?? 0,
    }));

    // Numeric descending sort for TW-XXXX order IDs so TW-10000 sorts above TW-9999.
    const sortedOrders = [...orderRows].sort((a, b) => {
      const na = Number(a.orderId.replace(/\D/g, "")) || 0;
      const nb = Number(b.orderId.replace(/\D/g, "")) || 0;
      return nb - na;
    });

    const totalCost = convRows.reduce(
      (sum, c) => sum + Number(c.estimatedCostUsd ?? 0),
      0
    );
    const avgCostUsd = convRows.length > 0 ? totalCost / convRows.length : 0;

    return Response.json({
      staffEmail: session.email,
      kpis: {
        totalConversations: convRows.length,
        openHandoffs: handoffRows.filter((h) => h.status === "open").length,
        totalBookings: bookingRows.length,
        approvedRefunds: refundRows.filter((r) => r.decision === "approved").length,
        escalatedRefunds: refundRows.filter((r) =>
          r.decision.startsWith("escalated_")
        ).length,
        failedToolRuns: enrichedConvs.reduce((s, c) => s + c.failedToolCount, 0),
        avgCostUsd: Number(avgCostUsd.toFixed(5)),
      },
      conversations: enrichedConvs,
      handoffs: handoffRows,
      bookings: bookingRows,
      refunds: refundRows,
      orders: sortedOrders,
      anomalies: anomalyRows,
    });
  } catch (err) {
    console.error("Staff overview error:", err);
    return Response.json(
      { error: "Database temporarily unavailable. Please click Refresh." },
      { status: 500 }
    );
  }
}
