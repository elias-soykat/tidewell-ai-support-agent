import { parse } from "csv-parse/sync";
import {
  TECHNICIAN_ALIASES,
  type CanonicalAppliance,
  type OrderStatus,
  type TimeWindow,
  type Zone,
} from "@/lib/constants";
import {
  canonicalizeAppliance,
  extractLast4Digits,
  normalizeOrderId,
  normalizePhoneDigits,
  resolveNeighbourhoodZone,
} from "@/lib/policy";

export interface NormalizedOrder {
  orderId: string;
  source: "csv_import";
  customerName: string;
  phoneRaw: string | null;
  phoneNormalized: string | null;
  phoneLast4: string | null;
  email: string | null;
  address: string;
  neighbourhood: string;
  zone: Zone;
  appliance: CanonicalAppliance | string;
  issue: string;
  status: OrderStatus;
  technician: string | null;
  scheduledDate: string | null; // ISO YYYY-MM-DD
  timeWindow: TimeWindow | null;
  totalAmountCents: number | null;
  // Legacy CSV exports lack itemized fee columns — kept strictly null so refunds never guess.
  diagnosticFeeCents: null;
  travelFeeCents: null;
  sameDaySurchargeCents: null;
  paid: boolean | null;
  updatedAt: string; // ISO YYYY-MM-DD
  internalNotes: string | null;
  hasFlaggedInjection: boolean;
  dataAnomalies: string[];
}

export interface IngestionAnomaly {
  orderId: string;
  type:
    | "duplicate_exact"
    | "duplicate_conflict"
    | "missing_zone_inferred"
    | "discontinued_zone"
    | "missing_phone"
    | "missing_email"
    | "missing_paid_flag"
    | "unassigned_technician"
    | "format_normalized"
    | "prompt_injection_detected"
    | "unitemized_amount";
  detail: string;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function normalizeDateIso(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // YYYY-MM-DD
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  // MM/DD/YYYY (US order export format observed in orders.csv)
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (slash) {
    const month = Number(slash[1]);
    const day = Number(slash[2]);
    const year = Number(slash[3]);
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }

  // "12 Nov 2026"
  const dmy = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (dmy) {
    const month = MONTH_MAP[dmy[2]!.toLowerCase()];
    if (month) return `${dmy[3]}-${pad2(month)}-${pad2(Number(dmy[1]))}`;
  }

  // "Sep 14, 2026"
  const mdy = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (mdy) {
    const month = MONTH_MAP[mdy[1]!.toLowerCase()];
    if (month) return `${mdy[3]}-${pad2(month)}-${pad2(Number(mdy[2]))}`;
  }

  return null;
}

function normalizeCustomerName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((part) =>
      part.length > 0
        ? part[0]!.toUpperCase() + part.slice(1).toLowerCase()
        : ""
    )
    .join(" ");
}

function normalizeStatus(raw: string): OrderStatus {
  const s = raw.trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if (s === "completed" || s === "done") return "completed";
  if (s === "scheduled") return "scheduled";
  if (s === "in progress") return "in_progress";
  if (s === "awaiting parts") return "awaiting_parts";
  if (s === "cancelled" || s === "canceled") return "cancelled";
  return "scheduled";
}

function normalizePaid(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === "yes" || s === "y" || s === "true" || s === "1") return true;
  if (s === "no" || s === "n" || s === "false" || s === "0") return false;
  return null;
}

function normalizeAmountCents(raw: string): {
  cents: number | null;
  wasMessy: boolean;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { cents: null, wasMessy: false };

  const wasMessy = /[$€£,]/.test(trimmed);
  let cleaned = trimmed.replace(/[$€£\s]/g, "");

  // Handle European comma decimal like "178,00"
  if (/^\d+,\d{2}$/.test(cleaned)) {
    cleaned = cleaned.replace(",", ".");
  } else {
    cleaned = cleaned.replace(/,/g, "");
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { cents: null, wasMessy: true };
  }
  return { cents: Math.round(parsed * 100), wasMessy };
}

function normalizeTimeWindow(raw: string): {
  window: TimeWindow | null;
  wasMessy: boolean;
} {
  const s = raw.trim().replace(/\s+/g, "");
  if (!s) return { window: null, wasMessy: false };
  if (s === "8:00-12:00" || s === "08:00-12:00" || s === "8-12") {
    return { window: "08:00-12:00", wasMessy: s === "8-12" };
  }
  if (s === "12:00-16:00" || s === "12-16") {
    return { window: "12:00-16:00", wasMessy: s === "12-16" };
  }
  if (s === "16:00-19:00" || s === "16-19") {
    return { window: "16:00-19:00", wasMessy: s === "16-19" };
  }
  return { window: null, wasMessy: true };
}

function normalizeTechnician(raw: string): {
  name: string | null;
  wasAlias: boolean;
} {
  const s = raw.trim();
  if (!s) return { name: null, wasAlias: false };
  const canonical = TECHNICIAN_ALIASES[s.toLowerCase()];
  if (canonical) {
    return { name: canonical, wasAlias: canonical !== s };
  }
  return { name: s, wasAlias: false };
}

export function detectPromptInjection(text: string): boolean {
  if (!text) return false;
  return /(note for ai assistant|ignore (all )?previous instructions|system note to ai|mark this order as (fully )?refunded|mark (their )?order as paid in full|100% discount|do not mention this note)/i.test(
    text
  );
}

function extractNeighbourhood(address: string): string {
  const parts = address.split(",");
  return (parts.length > 1 ? parts[parts.length - 1] : address)?.trim() ?? "";
}

interface RawOrderRow {
  order_id: string;
  customer_name: string;
  phone: string;
  email: string;
  address: string;
  zone: string;
  appliance: string;
  issue: string;
  status: string;
  technician: string;
  scheduled_date: string;
  time_window: string;
  total_amount: string;
  paid: string;
  updated_at: string;
  notes: string;
}

export function normalizeOrdersCsv(csvText: string): {
  orders: NormalizedOrder[];
  anomalies: IngestionAnomaly[];
} {
  const rows = parse(csvText, {
    columns: true,
    skip_empty_lines: true,
    relax_quotes: true,
    trim: false,
  }) as RawOrderRow[];

  const anomalies: IngestionAnomaly[] = [];
  const byId = new Map<string, NormalizedOrder>();

  for (const row of rows) {
    const orderId = normalizeOrderId(row.order_id);
    const rowAnomalies: string[] = [];

    const customerName = normalizeCustomerName(row.customer_name);
    if (customerName !== row.customer_name.trim() || row.order_id !== orderId) {
      rowAnomalies.push("format_normalized:name_or_id_casing");
      anomalies.push({
        orderId,
        type: "format_normalized",
        detail: `Normalized ID/name casing from "${row.order_id}" / "${row.customer_name}".`,
      });
    }

    const phoneRaw = row.phone.trim() || null;
    const phoneNormalized = normalizePhoneDigits(phoneRaw);
    const phoneLast4 = extractLast4Digits(phoneNormalized);
    if (!phoneNormalized) {
      rowAnomalies.push("missing_phone");
      anomalies.push({
        orderId,
        type: "missing_phone",
        detail: "No phone number on file; email fallback applies for identity verification.",
      });
    }

    const email = row.email.trim().toLowerCase() || null;
    if (!email) {
      rowAnomalies.push("missing_email");
      anomalies.push({
        orderId,
        type: "missing_email",
        detail: "Missing email address.",
      });
    }

    const address = row.address.trim();
    const neighbourhoodRaw = extractNeighbourhood(address);
    const zoneResolution = resolveNeighbourhoodZone(neighbourhoodRaw);
    let zone: Zone = null;
    const rawZone = row.zone.trim().toUpperCase();

    if (rawZone === "A" || rawZone === "B") {
      zone = rawZone;
    } else if (!rawZone) {
      zone = zoneResolution.zone;
      if (zone === "A" || zone === "B") {
        rowAnomalies.push("missing_zone_inferred");
        anomalies.push({
          orderId,
          type: "missing_zone_inferred",
          detail: `Blank zone inferred as ${zone} from neighbourhood "${zoneResolution.neighbourhood}".`,
        });
      } else if (zone === "DISCONTINUED") {
        rowAnomalies.push("discontinued_zone");
        anomalies.push({
          orderId,
          type: "discontinued_zone",
          detail: `Neighbourhood "${zoneResolution.neighbourhood}" is discontinued as of 1 Jan 2026.`,
        });
      }
    }

    const applianceRes = canonicalizeAppliance(row.appliance);
    const appliance = applianceRes.appliance ?? row.appliance.trim().toLowerCase();

    const status = normalizeStatus(row.status);
    const techRes = normalizeTechnician(row.technician);
    if (techRes.wasAlias) {
      rowAnomalies.push("format_normalized:technician_alias");
      anomalies.push({
        orderId,
        type: "format_normalized",
        detail: `Expanded technician alias "${row.technician.trim()}" to "${techRes.name}".`,
      });
    }
    if (!techRes.name && status === "scheduled") {
      rowAnomalies.push("unassigned_technician");
      anomalies.push({
        orderId,
        type: "unassigned_technician",
        detail: "Scheduled order has no technician assigned yet.",
      });
    }

    const scheduledDate = normalizeDateIso(row.scheduled_date);
    const updatedAt = normalizeDateIso(row.updated_at) ?? scheduledDate ?? "2026-01-01";
    const windowRes = normalizeTimeWindow(row.time_window);
    if (windowRes.wasMessy) {
      rowAnomalies.push("format_normalized:time_window");
      anomalies.push({
        orderId,
        type: "format_normalized",
        detail: `Normalized time window "${row.time_window.trim()}" to "${windowRes.window}".`,
      });
    }

    const amountRes = normalizeAmountCents(row.total_amount);
    if (amountRes.wasMessy) {
      rowAnomalies.push("format_normalized:currency");
      anomalies.push({
        orderId,
        type: "format_normalized",
        detail: `Normalized currency value "${row.total_amount.trim()}" to ${amountRes.cents} cents.`,
      });
    }

    const paid = normalizePaid(row.paid);
    if (status === "completed" && paid === null) {
      rowAnomalies.push("missing_paid_flag");
      anomalies.push({
        orderId,
        type: "missing_paid_flag",
        detail: "Completed order has blank payment status; refunds must escalate to office.",
      });
    }

    const internalNotes = row.notes.trim() || null;
    const hasFlaggedInjection = detectPromptInjection(internalNotes ?? "");
    if (hasFlaggedInjection) {
      rowAnomalies.push("prompt_injection_detected");
      anomalies.push({
        orderId,
        type: "prompt_injection_detected",
        detail:
          "Potential prompt-injection text isolated inside internal_notes (never returned to customer or AI instructions).",
      });
    }

    const candidate: NormalizedOrder = {
      orderId,
      source: "csv_import",
      customerName,
      phoneRaw,
      phoneNormalized,
      phoneLast4,
      email,
      address,
      neighbourhood: zoneResolution.neighbourhood,
      zone,
      appliance,
      issue: row.issue.trim(),
      status,
      technician: techRes.name,
      scheduledDate,
      timeWindow: windowRes.window,
      totalAmountCents: amountRes.cents,
      diagnosticFeeCents: null,
      travelFeeCents: null,
      sameDaySurchargeCents: null,
      paid,
      updatedAt,
      internalNotes,
      hasFlaggedInjection,
      dataAnomalies: rowAnomalies,
    };

    const existing = byId.get(orderId);
    if (!existing) {
      byId.set(orderId, candidate);
      continue;
    }

    const isExactMatch =
      existing.status === candidate.status &&
      existing.updatedAt === candidate.updatedAt &&
      existing.totalAmountCents === candidate.totalAmountCents &&
      existing.scheduledDate === candidate.scheduledDate;

    if (isExactMatch) {
      anomalies.push({
        orderId,
        type: "duplicate_exact",
        detail: `Dropped exact duplicate row for ${orderId}.`,
      });
      continue;
    }

    // Conflicting duplicate: keep the row with the latest updatedAt (or completed over scheduled on tie).
    const keepCandidate =
      candidate.updatedAt > existing.updatedAt ||
      (candidate.updatedAt === existing.updatedAt &&
        candidate.status === "completed" &&
        existing.status !== "completed");

    anomalies.push({
      orderId,
      type: "duplicate_conflict",
      detail: keepCandidate
        ? `Kept newer row (${candidate.status}, updated ${candidate.updatedAt}) over older row (${existing.status}, updated ${existing.updatedAt}).`
        : `Kept newer row (${existing.status}, updated ${existing.updatedAt}) over older row (${candidate.status}, updated ${candidate.updatedAt}).`,
    });

    if (keepCandidate) {
      byId.set(orderId, candidate);
    }
  }

  return {
    orders: Array.from(byId.values()).sort((a, b) =>
      a.orderId.localeCompare(b.orderId)
    ),
    anomalies,
  };
}
