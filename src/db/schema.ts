import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const orderSourceEnum = pgEnum("order_source", [
  "csv_import",
  "agent_booking",
]);

export const zoneEnum = pgEnum("order_zone", ["A", "B", "DISCONTINUED"]);

export const orderStatusEnum = pgEnum("order_status", [
  "scheduled",
  "in_progress",
  "awaiting_parts",
  "completed",
  "cancelled",
]);

export const conversationStatusEnum = pgEnum("conversation_status", [
  "active",
  "handed_off",
  "resolved",
]);

export const messageRoleEnum = pgEnum("message_role", [
  "user",
  "assistant",
  "staff",
]);

export const toolStatusEnum = pgEnum("tool_status", ["ok", "error", "blocked"]);

export const handoffCategoryEnum = pgEnum("handoff_category", [
  "manager_refund",
  "unitemized_refund",
  "complaint",
  "injury_or_damage",
  "legal_or_press",
  "data_privacy",
  "human_requested",
  "unanswered_question",
  "upset_customer",
  "electric_shock",
  "legacy_warranty_zone",
]);

export const handoffStatusEnum = pgEnum("handoff_status", ["open", "resolved"]);

export const refundDecisionEnum = pgEnum("refund_decision", [
  "approved",
  "escalated_manager",
  "escalated_unitemized",
  "escalated_payment_unknown",
  "denied_outside_window",
  "denied_ineligible",
]);

export const orders = pgTable(
  "orders",
  {
    orderId: text("order_id").primaryKey(),
    source: orderSourceEnum("source").notNull().default("csv_import"),
    evalRunId: text("eval_run_id"),
    customerName: text("customer_name").notNull(),
    phoneRaw: text("phone_raw"),
    phoneNormalized: text("phone_normalized"),
    phoneLast4: text("phone_last4"),
    email: text("email"),
    address: text("address").notNull(),
    neighbourhood: text("neighbourhood").notNull(),
    zone: zoneEnum("zone"),
    appliance: text("appliance").notNull(),
    issue: text("issue").notNull(),
    status: orderStatusEnum("status").notNull(),
    technician: text("technician"),
    scheduledDate: text("scheduled_date"), // ISO YYYY-MM-DD
    timeWindow: text("time_window"), // 08:00-12:00 | 12:00-16:00 | 16:00-19:00
    totalAmountCents: integer("total_amount_cents"),
    // Itemized fees (nullable for legacy unitemized CSV orders)
    diagnosticFeeCents: integer("diagnostic_fee_cents"),
    travelFeeCents: integer("travel_fee_cents"),
    sameDaySurchargeCents: integer("same_day_surcharge_cents"),
    paid: boolean("paid"),
    updatedAt: text("updated_at").notNull(),
    // Internal notes visible ONLY in /staff — never returned to customers or LLM instructions
    internalNotes: text("internal_notes"),
    hasFlaggedInjection: boolean("has_flagged_injection").notNull().default(false),
    dataAnomalies: jsonb("data_anomalies").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("orders_slot_idx").on(t.technician, t.scheduledDate, t.timeWindow),
    index("orders_eval_run_idx").on(t.evalRunId),
  ]
);

export const ingestionAnomalies = pgTable("ingestion_anomalies", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: text("order_id").notNull(),
  type: text("type").notNull(),
  detail: text("detail").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    evalRunId: text("eval_run_id"),
    status: conversationStatusEnum("status").notNull().default("active"),
    customerName: text("customer_name"),
    summary: text("summary"),
    totalInputTokens: integer("total_input_tokens").notNull().default(0),
    totalOutputTokens: integer("total_output_tokens").notNull().default(0),
    estimatedCostUsd: numeric("estimated_cost_usd", { precision: 10, scale: 6 })
      .notNull()
      .default("0"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("conversations_eval_run_idx").on(t.evalRunId)]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: messageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    citedDocs: jsonb("cited_docs").$type<string[]>().notNull().default([]),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costUsd: numeric("cost_usd", { precision: 10, scale: 6 })
      .notNull()
      .default("0"),
    latencyMs: integer("latency_ms").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_conversation_idx").on(t.conversationId)]
);

export const toolRuns = pgTable(
  "tool_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    messageId: uuid("message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    toolName: text("tool_name").notNull(),
    inputJson: jsonb("input_json").$type<unknown>().notNull(),
    outputJson: jsonb("output_json").$type<unknown>().notNull(),
    durationMs: integer("duration_ms").notNull().default(0),
    status: toolStatusEnum("status").notNull().default("ok"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tool_runs_conversation_idx").on(t.conversationId)]
);

export const handoffs = pgTable(
  "handoffs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    evalRunId: text("eval_run_id"),
    orderId: text("order_id"),
    category: handoffCategoryEnum("category").notNull(),
    reason: text("reason").notNull(),
    summary: text("summary").notNull(),
    customerContact: text("customer_contact"),
    status: handoffStatusEnum("status").notNull().default("open"),
    staffNote: text("staff_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("handoffs_eval_run_idx").on(t.evalRunId),
    index("handoffs_status_idx").on(t.status),
  ]
);

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    evalRunId: text("eval_run_id"),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.orderId, { onDelete: "restrict" }),
    idempotencyKey: text("idempotency_key").notNull(),
    customerName: text("customer_name").notNull(),
    phone: text("phone").notNull(),
    address: text("address").notNull(),
    neighbourhood: text("neighbourhood").notNull(),
    zone: zoneEnum("zone").notNull(),
    appliance: text("appliance").notNull(),
    brand: text("brand").notNull(),
    issue: text("issue").notNull(),
    isWarranty: boolean("is_warranty").notNull().default(false),
    referencedWarrantyOrderId: text("referenced_warranty_order_id"),
    technician: text("technician").notNull(),
    scheduledDate: text("scheduled_date").notNull(),
    timeWindow: text("time_window").notNull(),
    isSameDay: boolean("is_same_day").notNull().default(false),
    diagnosticFeeCents: integer("diagnostic_fee_cents").notNull(),
    travelFeeCents: integer("travel_fee_cents").notNull(),
    sameDaySurchargeCents: integer("same_day_surcharge_cents").notNull(),
    status: text("status").notNull().default("confirmed"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bookings_idempotency_key_idx").on(t.idempotencyKey),
    index("bookings_eval_run_idx").on(t.evalRunId),
  ]
);

export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    evalRunId: text("eval_run_id"),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.orderId, { onDelete: "restrict" }),
    sameFaultReturned: boolean("same_fault_returned").notNull(),
    requestedReason: text("requested_reason").notNull(),
    orderTotalCents: integer("order_total_cents"),
    nonRefundableDeductionCents: integer("non_refundable_deduction_cents"),
    eligibleRefundCents: integer("eligible_refund_cents"),
    daysSinceCompletion: integer("days_since_completion"),
    decision: refundDecisionEnum("decision").notNull(),
    policyExplanation: text("policy_explanation").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("refunds_eval_run_idx").on(t.evalRunId)]
);
