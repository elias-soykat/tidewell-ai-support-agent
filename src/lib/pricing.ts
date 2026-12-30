import {
  FEES_CENTS,
  POLICY_LIMITS,
  TYPICAL_REPAIR_RANGES,
  type ServiceableZone,
} from "@/lib/constants";

export interface QuoteInput {
  zone: ServiceableZone;
  estimatedLabourHours?: number;
  isSameDay?: boolean;
  isSenior?: boolean;
  isCareMember?: boolean;
  promoCode?: string;
  repairType?: string;
  partsEstimateCents?: number;
}

export interface QuoteResult {
  diagnosticFeeCents: number;
  diagnosticNote: string;
  travelFeeCents: number;
  sameDaySurchargeCents: number;
  lateCancellationFeeCents: number;
  billedLabourHours: number;
  labourBeforeDiscountCents: number;
  appliedDiscount: "none" | "senior_10" | "tidewell_care_15";
  labourDiscountCents: number;
  labourAfterDiscountCents: number;
  promoCodeChecked: string | null;
  promoExpired: boolean;
  promoNote: string | null;
  typicalRepairRange: string | null;
  partsDepositRequired: boolean;
  disclaimer: string;
}

// Conservative standard pricing (USD per 1M tokens) for Gemini 2.5 models.
// Recorded as estimates in DECISIONS.md and per-turn telemetry.
const MODEL_PRICING_PER_MILLION: Record<string, { input: number; output: number }> = {
  "gemini-2.5-flash": { input: 0.3, output: 2.5 },
  "gemini-2.5-pro": { input: 1.25, output: 10.0 },
  "gemini-3-flash-preview": { input: 0.5, output: 3.0 },
  "gemini-3.5-flash-lite": { input: 0.25, output: 1.5 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
};

export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const rates =
    MODEL_PRICING_PER_MILLION[model] ??
    MODEL_PRICING_PER_MILLION["gemini-2.5-flash"]!;
  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * rates.input +
    (Math.max(0, outputTokens) / 1_000_000) * rates.output;
  return Number(cost.toFixed(6));
}

export function calculateQuote(input: QuoteInput): QuoteResult {
  const rawHours = input.estimatedLabourHours ?? 1;
  // Labour is billed in 30-minute steps with a 1-hour minimum.
  const billedLabourHours = Math.max(1, Math.ceil(rawHours * 2) / 2);
  const labourBeforeDiscountCents = Math.round(
    billedLabourHours * FEES_CENTS.labourPerHour
  );

  let appliedDiscount: QuoteResult["appliedDiscount"] = "none";
  let rate = 0;

  // Discounts cannot be combined; larger one wins.
  if (input.isCareMember) {
    appliedDiscount = "tidewell_care_15";
    rate = POLICY_LIMITS.careLabourDiscountRate;
  } else if (input.isSenior) {
    appliedDiscount = "senior_10";
    rate = POLICY_LIMITS.seniorLabourDiscountRate;
  }

  const labourDiscountCents = Math.round(labourBeforeDiscountCents * rate);
  const labourAfterDiscountCents = labourBeforeDiscountCents - labourDiscountCents;

  const travelFeeCents =
    input.zone === "A" ? FEES_CENTS.travelZoneA : FEES_CENTS.travelZoneB;
  const sameDaySurchargeCents = input.isSameDay ? FEES_CENTS.sameDaySurcharge : 0;

  const normalizedPromo = input.promoCode?.trim().toUpperCase() || null;
  const promoExpired = normalizedPromo === "SPRING15";
  const promoNote = promoExpired
    ? "SPRING15 ended on 31 May 2026 and cannot be accepted."
    : normalizedPromo
      ? `Promo code "${normalizedPromo}" is not a recognized active Tidewell promotion.`
      : null;

  let typicalRepairRange: string | null = null;
  if (input.repairType) {
    const key = input.repairType.trim().toLowerCase();
    for (const [label, range] of Object.entries(TYPICAL_REPAIR_RANGES)) {
      if (key.includes(label) || label.includes(key)) {
        typicalRepairRange = `${label}: ${range}`;
        break;
      }
    }
  }

  const partsDepositRequired =
    (input.partsEstimateCents ?? 0) > POLICY_LIMITS.partsDepositThresholdCents;

  return {
    diagnosticFeeCents: FEES_CENTS.diagnosticVisit,
    diagnosticNote:
      "The $79 diagnostic fee is waived when you approve the repair during the same visit.",
    travelFeeCents,
    sameDaySurchargeCents,
    lateCancellationFeeCents: FEES_CENTS.lateCancellation,
    billedLabourHours,
    labourBeforeDiscountCents,
    appliedDiscount,
    labourDiscountCents,
    labourAfterDiscountCents,
    promoCodeChecked: normalizedPromo,
    promoExpired,
    promoNote,
    typicalRepairRange,
    partsDepositRequired,
    disclaimer:
      "These are standard fees and typical ranges from the March 2026 price list. The technician confirms the final price on site before any work starts.",
  };
}
