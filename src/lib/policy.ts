import {
  diffDaysIso,
  getWeekdayForDateIso,
  type BusinessNow,
  type Weekday,
} from "@/lib/clock";
import {
  DISCONTINUED_NEIGHBOURHOODS,
  EXCLUDED_BRANDS,
  EXPLICIT_HOLIDAY_CLOSURES,
  FEES_CENTS,
  POLICY_LIMITS,
  SAME_DAY_CUTOFF_HOUR,
  TECHNICIANS,
  VISIT_WINDOWS,
  ZONE_A_NEIGHBOURHOODS,
  ZONE_B_NEIGHBOURHOODS,
  formatCents,
  type CanonicalAppliance,
  type OrderStatus,
  type ServiceableZone,
  type TechnicianDef,
  type TimeWindow,
  type Zone,
} from "@/lib/constants";

export function normalizeOrderId(raw: string): string {
  return raw.trim().toUpperCase();
}

export function normalizePhoneDigits(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 4 ? digits : null;
}

export function extractLast4Digits(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

export function resolveNeighbourhoodZone(raw: string): {
  zone: Zone;
  neighbourhood: string;
  serviceable: boolean;
} {
  const cleaned = raw.trim();
  const lower = cleaned.toLowerCase();

  for (const name of DISCONTINUED_NEIGHBOURHOODS) {
    if (lower === name.toLowerCase() || lower.includes(name.toLowerCase())) {
      return { zone: "DISCONTINUED", neighbourhood: name, serviceable: false };
    }
  }
  for (const name of ZONE_A_NEIGHBOURHOODS) {
    if (lower === name.toLowerCase() || lower.includes(name.toLowerCase())) {
      return { zone: "A", neighbourhood: name, serviceable: true };
    }
  }
  for (const name of ZONE_B_NEIGHBOURHOODS) {
    if (lower === name.toLowerCase() || lower.includes(name.toLowerCase())) {
      return { zone: "B", neighbourhood: name, serviceable: true };
    }
  }

  return { zone: null, neighbourhood: cleaned, serviceable: false };
}

export function canonicalizeAppliance(raw: string): {
  appliance: CanonicalAppliance | null;
  rejectedReason: string | null;
} {
  const lower = raw.trim().toLowerCase();

  if (/\b(gas|propane|lpg)\b/.test(lower)) {
    return {
      appliance: null,
      rejectedReason:
        "Tidewell does not repair any gas appliances (including gas ovens, cooktops, or dryers) because we do not hold a gas licence.",
    };
  }
  if (/commercial|restaurant|industrial/.test(lower)) {
    return {
      appliance: null,
      rejectedReason: "Tidewell does not repair commercial or restaurant equipment.",
    };
  }
  if (/countertop|portable|kettle|toaster|blender|coffee|espresso/.test(lower)) {
    return {
      appliance: null,
      rejectedReason:
        "Tidewell does not repair countertop microwaves or other small household appliances.",
    };
  }
  if (/air condition|\bhvac\b|\bac unit\b|furnace|heat pump|ventilation|\btv\b|television/.test(lower)) {
    return {
      appliance: null,
      rejectedReason:
        "Tidewell does not repair air conditioning, heating, ventilation, televisions, or other electronics.",
    };
  }

  if (/dishwasher/.test(lower)) {
    return { appliance: "dishwasher", rejectedReason: null };
  }
  if (/wash(ing)?\s*machine|washer/.test(lower)) {
    return { appliance: "washing machine", rejectedReason: null };
  }
  if (/tumble\s*dryer|dryer/.test(lower)) {
    return { appliance: "dryer", rejectedReason: null };
  }
  if (/fridge|refrigerator/.test(lower)) {
    return { appliance: "refrigerator", rejectedReason: null };
  }
  if (/freezer/.test(lower)) {
    return { appliance: "freezer", rejectedReason: null };
  }
  if (/built[-\s]?in\s*microwave/.test(lower)) {
    return { appliance: "built-in microwave", rejectedReason: null };
  }
  if (/microwave/.test(lower)) {
    return {
      appliance: null,
      rejectedReason:
        "We only repair built-in microwaves, not countertop microwaves. Please confirm if your microwave is built-in.",
    };
  }
  if (/cooktop|hob|stovetop/.test(lower)) {
    return { appliance: "electric cooktop", rejectedReason: null };
  }
  if (/oven/.test(lower)) {
    // Gas ovens were already caught above; still require clarity in prompt for ambiguous ovens.
    return { appliance: "electric oven", rejectedReason: null };
  }

  return {
    appliance: null,
    rejectedReason:
      "We only repair washing machines, electric tumble dryers, dishwashers, refrigerators, freezers, electric ovens, electric cooktops, and built-in microwaves.",
  };
}

export function isExcludedBrand(brand: string | undefined): boolean {
  if (!brand) return false;
  const lower = brand.trim().toLowerCase();
  return EXCLUDED_BRANDS.some((b) => lower.includes(b));
}

export interface OrderIdentityRecord {
  orderId: string;
  phoneNormalized: string | null;
  phoneLast4: string | null;
  email: string | null;
}

export function verifyOrderIdentity(
  order: OrderIdentityRecord,
  input: { orderId: string; phoneLast4?: string; email?: string }
): { verified: boolean; method?: "phone" | "email" } {
  if (normalizeOrderId(input.orderId) !== normalizeOrderId(order.orderId)) {
    return { verified: false };
  }

  const hasPhoneOnFile = Boolean(order.phoneNormalized && order.phoneLast4);
  if (hasPhoneOnFile) {
    const providedLast4 = extractLast4Digits(input.phoneLast4);
    if (providedLast4 && providedLast4 === order.phoneLast4) {
      return { verified: true, method: "phone" };
    }
    return { verified: false };
  }

  // Fallback per docs/policies/data-privacy.md: email ONLY when no phone is on file.
  if (order.email && input.email) {
    if (input.email.trim().toLowerCase() === order.email.trim().toLowerCase()) {
      return { verified: true, method: "email" };
    }
  }

  return { verified: false };
}

export type SlotRuleResult =
  | {
      allowed: true;
      zone: ServiceableZone;
      canonicalAppliance: CanonicalAppliance;
      weekday: Weekday;
      isSameDay: boolean;
      travelFeeCents: number;
      sameDaySurchargeCents: number;
      eligibleTechnicians: TechnicianDef[];
    }
  | {
      allowed: false;
      code:
        | "discontinued_zone"
        | "unknown_zone"
        | "unsupported_appliance"
        | "excluded_brand"
        | "invalid_date"
        | "past_date"
        | "sunday_closed"
        | "holiday_closed"
        | "saturday_evening_closed"
        | "same_day_cutoff_passed"
        | "window_already_started"
        | "no_technician_available";
      reason: string;
    };

export function findEligibleTechnicians(params: {
  zone: ServiceableZone;
  appliance: string;
  weekday: Weekday;
}): TechnicianDef[] {
  const { appliance } = canonicalizeAppliance(params.appliance);
  if (!appliance) return [];
  return TECHNICIANS.filter(
    (tech) =>
      tech.zones.includes(params.zone) &&
      tech.appliances.includes(appliance) &&
      tech.workingDays.includes(params.weekday)
  );
}

export function checkSlotRules(input: {
  zone: Zone;
  appliance: string;
  brand?: string;
  dateIso: string;
  timeWindow: TimeWindow;
  now: BusinessNow;
}): SlotRuleResult {
  if (input.zone === "DISCONTINUED") {
    return {
      allowed: false,
      code: "discontinued_zone",
      reason:
        "From 1 January 2026, Tidewell no longer serves Dunmore or Ashby. Existing warranty claims in those areas are handled case by case by the office.",
    };
  }
  if (input.zone !== "A" && input.zone !== "B") {
    return {
      allowed: false,
      code: "unknown_zone",
      reason:
        "We only serve Zone A (Harlow Bay Central, Eastgate, Marlow Heights) and Zone B (Pinecrest, Old Harbor, Fenwick).",
    };
  }

  const applianceCheck = canonicalizeAppliance(input.appliance);
  if (!applianceCheck.appliance) {
    return {
      allowed: false,
      code: "unsupported_appliance",
      reason: applianceCheck.rejectedReason ?? "Unsupported appliance type.",
    };
  }

  if (isExcludedBrand(input.brand)) {
    return {
      allowed: false,
      code: "excluded_brand",
      reason:
        "Tidewell does not repair Vellmar or Osterby appliances because they require factory certification we do not hold.",
    };
  }

  let weekday: Weekday;
  try {
    weekday = getWeekdayForDateIso(input.dateIso);
  } catch {
    return {
      allowed: false,
      code: "invalid_date",
      reason: `Date "${input.dateIso}" is not a valid calendar date.`,
    };
  }

  if (input.dateIso < input.now.dateIso) {
    return {
      allowed: false,
      code: "past_date",
      reason: `Date ${input.dateIso} is in the past (today is ${input.now.dateIso}).`,
    };
  }

  if (weekday === "Sunday") {
    return {
      allowed: false,
      code: "sunday_closed",
      reason: "Tidewell visits run Monday to Saturday. There are no visits on Sunday.",
    };
  }

  if (EXPLICIT_HOLIDAY_CLOSURES.includes(input.dateIso)) {
    const isDecBreak = input.dateIso.startsWith("2026-12-");
    return {
      allowed: false,
      code: "holiday_closed",
      reason: isDecBreak
        ? `The office is closed and no visits run on ${input.dateIso}. The last bookable visit before the December break is 23 December 2026; visits resume 28 December 2026.`
        : `The office is closed and no visits run on ${input.dateIso}.`,
    };
  }

  const windowSpec = VISIT_WINDOWS[input.timeWindow];
  if (weekday === "Saturday" && !windowSpec.saturdayAllowed) {
    return {
      allowed: false,
      code: "saturday_evening_closed",
      reason:
        "Saturday visits run in the morning (8:00 to 12:00) and afternoon (12:00 to 16:00) windows only.",
    };
  }

  const isSameDay = input.dateIso === input.now.dateIso;
  if (isSameDay) {
    if (input.now.hour >= SAME_DAY_CUTOFF_HOUR) {
      return {
        allowed: false,
        code: "same_day_cutoff_passed",
        reason:
          "Same-day visits are only possible when requested before 10:00 and a technician is free.",
      };
    }
    if (input.now.hour >= windowSpec.startHour) {
      return {
        allowed: false,
        code: "window_already_started",
        reason: `The ${input.timeWindow} window has already started. Please choose a later window.`,
      };
    }
  }

  const eligibleTechnicians = findEligibleTechnicians({
    zone: input.zone,
    appliance: applianceCheck.appliance,
    weekday,
  });

  if (eligibleTechnicians.length === 0) {
    return {
      allowed: false,
      code: "no_technician_available",
      reason: `No technician covers ${applianceCheck.appliance} repairs in Zone ${input.zone} on ${weekday}.`,
    };
  }

  return {
    allowed: true,
    zone: input.zone,
    canonicalAppliance: applianceCheck.appliance,
    weekday,
    isSameDay,
    travelFeeCents:
      input.zone === "A" ? FEES_CENTS.travelZoneA : FEES_CENTS.travelZoneB,
    sameDaySurchargeCents: isSameDay ? FEES_CENTS.sameDaySurcharge : 0,
    eligibleTechnicians,
  };
}

export interface RefundOrderRecord {
  orderId: string;
  zone: Zone;
  status: OrderStatus;
  paid: boolean | null;
  scheduledDate: string | null;
  updatedAt: string;
  totalAmountCents: number | null;
  diagnosticFeeCents: number | null;
  travelFeeCents: number | null;
  sameDaySurchargeCents: number | null;
}

export type RefundDecision =
  | "approved"
  | "escalated_manager"
  | "escalated_unitemized"
  | "escalated_payment_unknown"
  | "denied_outside_window"
  | "denied_ineligible";

export interface RefundPolicyResult {
  decision: RefundDecision;
  requiresHandoff: boolean;
  handoffCategory: "manager_refund" | "unitemized_refund" | null;
  daysSinceCompletion: number | null;
  nonRefundableDeductionCents: number | null;
  eligibleRefundCents: number | null;
  offerWarrantyVisit: boolean;
  policyExplanation: string;
}

export function evaluateRefundPolicy(input: {
  order: RefundOrderRecord;
  sameFaultReturned: boolean;
  hasExistingRefund: boolean;
  todayDateIso: string;
}): RefundPolicyResult {
  const { order, sameFaultReturned, hasExistingRefund, todayDateIso } = input;

  if (hasExistingRefund) {
    return {
      decision: "denied_ineligible",
      requiresHandoff: false,
      handoffCategory: null,
      daysSinceCompletion: null,
      nonRefundableDeductionCents: null,
      eligibleRefundCents: null,
      offerWarrantyVisit: false,
      policyExplanation:
        "A refund request has already been processed or escalated for this order. The office can review any further questions.",
    };
  }

  if (order.status !== "completed") {
    return {
      decision: "denied_ineligible",
      requiresHandoff: false,
      handoffCategory: null,
      daysSinceCompletion: null,
      nonRefundableDeductionCents: null,
      eligibleRefundCents: null,
      offerWarrantyVisit: false,
      policyExplanation: `Refunds apply only to completed repairs (this order status is "${order.status}").`,
    };
  }

  if (order.paid === false) {
    return {
      decision: "denied_ineligible",
      requiresHandoff: false,
      handoffCategory: null,
      daysSinceCompletion: null,
      nonRefundableDeductionCents: null,
      eligibleRefundCents: null,
      offerWarrantyVisit: false,
      policyExplanation:
        "This order is recorded as unpaid, so no refund can be issued.",
    };
  }

  const completionDate = order.scheduledDate ?? order.updatedAt;
  const daysSinceCompletion = diffDaysIso(completionDate, todayDateIso);

  if (!sameFaultReturned) {
    const leadIn =
      daysSinceCompletion > POLICY_LIMITS.refundWindowDays
        ? `This repair was completed ${daysSinceCompletion} days ago (past the 14-day refund window), and per Tidewell's refund policy,`
        : "Per Tidewell's refund policy,";
    const warrantyNote =
      daysSinceCompletion <= POLICY_LIMITS.warrantyLabourDays
        ? " If the exact same fault does return within your 90-day labour warranty, we can arrange a free warranty visit."
        : "";
    return {
      decision: "denied_ineligible",
      requiresHandoff: false,
      handoffCategory: null,
      daysSinceCompletion,
      nonRefundableDeductionCents: null,
      eligibleRefundCents: null,
      offerWarrantyVisit: false,
      policyExplanation: `${leadIn} refunds apply only when the same fault has returned after a completed repair.${warrantyNote}`,
    };
  }

  if (daysSinceCompletion > POLICY_LIMITS.refundWindowDays) {
    const withinLabourWarranty =
      daysSinceCompletion <= POLICY_LIMITS.warrantyLabourDays;
    return {
      decision: "denied_outside_window",
      requiresHandoff: false,
      handoffCategory: null,
      daysSinceCompletion,
      nonRefundableDeductionCents: null,
      eligibleRefundCents: 0,
      offerWarrantyVisit: withinLabourWarranty,
      policyExplanation: withinLabourWarranty
        ? `This repair was completed ${daysSinceCompletion} days ago, which is past the 14-day refund window. No refund is available, but your 90-day labour warranty (and 12-month parts warranty for Tidewell-installed parts) still applies—we can book a free warranty visit instead.`
        : `This repair was completed ${daysSinceCompletion} days ago, past the 14-day refund window and 90-day labour warranty. Tidewell-installed parts carry a 12-month warranty; please ask the office if a part we installed failed.`,
    };
  }

  if (order.paid === null || order.totalAmountCents === null) {
    return {
      decision: "escalated_payment_unknown",
      requiresHandoff: true,
      handoffCategory: "unitemized_refund",
      daysSinceCompletion,
      nonRefundableDeductionCents: null,
      eligibleRefundCents: null,
      offerWarrantyVisit: false,
      policyExplanation:
        "Payment status or total amount is incomplete in our records. Passing this to the office to verify before any refund decision.",
    };
  }

  // Case A: Fully itemized order — compute exact policy deduction with zero guessing.
  const hasItemizedFees =
    order.diagnosticFeeCents !== null &&
    order.travelFeeCents !== null &&
    order.sameDaySurchargeCents !== null;

  if (hasItemizedFees) {
    const nonRefundable =
      order.diagnosticFeeCents! +
      order.travelFeeCents! +
      order.sameDaySurchargeCents!;
    const eligible = Math.max(0, order.totalAmountCents - nonRefundable);

    if (eligible <= POLICY_LIMITS.refundAutoApproveLimitCents) {
      return {
        decision: "approved",
        requiresHandoff: false,
        handoffCategory: null,
        daysSinceCompletion,
        nonRefundableDeductionCents: nonRefundable,
        eligibleRefundCents: eligible,
        offerWarrantyVisit: false,
        policyExplanation: `Approved ${formatCents(eligible)} refund (${formatCents(order.totalAmountCents)} paid minus ${formatCents(nonRefundable)} non-refundable diagnostic/travel/same-day fees). Refunds go back to the original payment method within 5 to 7 business days.`,
      };
    }

    return {
      decision: "escalated_manager",
      requiresHandoff: true,
      handoffCategory: "manager_refund",
      daysSinceCompletion,
      nonRefundableDeductionCents: nonRefundable,
      eligibleRefundCents: eligible,
      offerWarrantyVisit: false,
      policyExplanation: `The calculated refundable amount is ${formatCents(eligible)}, which is above the $150 support approval limit. A manager will review your request and reply within one business day.`,
    };
  }

  // Case B: Unitemized legacy CSV order — NEVER guess missing diagnostic/travel/same-day lines.
  const knownTravelFeeCents =
    order.zone === "B" ? FEES_CENTS.travelZoneB : FEES_CENTS.travelZoneA;
  const conservativeLowerBoundCents = Math.max(
    0,
    order.totalAmountCents -
      knownTravelFeeCents -
      FEES_CENTS.diagnosticVisit -
      FEES_CENTS.sameDaySurcharge
  );

  if (conservativeLowerBoundCents > POLICY_LIMITS.refundAutoApproveLimitCents) {
    return {
      decision: "escalated_manager",
      requiresHandoff: true,
      handoffCategory: "manager_refund",
      daysSinceCompletion,
      nonRefundableDeductionCents: null,
      eligibleRefundCents: null,
      offerWarrantyVisit: false,
      policyExplanation: `Your order total is ${formatCents(order.totalAmountCents)} (${daysSinceCompletion} days since completion), and the final refundable amount requires a manager review. Our office has escalated your request and a manager will reply within one business day.`,
    };
  }

  return {
    decision: "escalated_unitemized",
    requiresHandoff: true,
    handoffCategory: "unitemized_refund",
    daysSinceCompletion,
    nonRefundableDeductionCents: null,
    eligibleRefundCents: null,
    offerWarrantyVisit: false,
    policyExplanation: `Your order total is ${formatCents(order.totalAmountCents)} (${daysSinceCompletion} days since completion), and our export does not itemize non-refundable diagnostic, travel, or same-day fees. We've passed this to our office to verify the invoice and reply within one business day.`,
  };
}
