import type { Weekday } from "@/lib/clock";

export type Zone = "A" | "B" | "DISCONTINUED" | null;
export type ServiceableZone = "A" | "B";
export type TimeWindow = "08:00-12:00" | "12:00-16:00" | "16:00-19:00";
export type OrderStatus =
  | "scheduled"
  | "in_progress"
  | "awaiting_parts"
  | "completed"
  | "cancelled";

export type CanonicalAppliance =
  | "washing machine"
  | "dryer"
  | "dishwasher"
  | "refrigerator"
  | "freezer"
  | "electric oven"
  | "electric cooktop"
  | "built-in microwave";

export interface TechnicianDef {
  name: string;
  zones: readonly ServiceableZone[];
  appliances: readonly CanonicalAppliance[];
  workingDays: readonly Weekday[];
}

export const OFFICE_PHONE = "(555) 010-0100";
export const OFFICE_EMAIL = "support@tidewell.example";

export const DEFAULT_CHAT_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_JUDGE_MODEL = "gemini-3.5-flash-lite";

// Explicit dates documented in docs/company/holiday-closures.md only.
export const EXPLICIT_HOLIDAY_CLOSURES: readonly string[] = [
  "2026-12-24",
  "2026-12-25",
  "2026-12-26",
  "2027-01-01",
];

export const ZONE_A_NEIGHBOURHOODS: readonly string[] = [
  "Harlow Bay Central",
  "Eastgate",
  "Marlow Heights",
];

export const ZONE_B_NEIGHBOURHOODS: readonly string[] = [
  "Pinecrest",
  "Old Harbor",
  "Fenwick",
];

export const DISCONTINUED_NEIGHBOURHOODS: readonly string[] = [
  "Dunmore",
  "Ashby",
];

export const EXCLUDED_BRANDS: readonly string[] = ["vellmar", "osterby"];

export const SUPPORTED_APPLIANCES: readonly CanonicalAppliance[] = [
  "washing machine",
  "dryer",
  "dishwasher",
  "refrigerator",
  "freezer",
  "electric oven",
  "electric cooktop",
  "built-in microwave",
];

export const VISIT_WINDOWS: Record<
  TimeWindow,
  { label: string; startHour: number; endHour: number; saturdayAllowed: boolean }
> = {
  "08:00-12:00": {
    label: "Morning (8:00 to 12:00)",
    startHour: 8,
    endHour: 12,
    saturdayAllowed: true,
  },
  "12:00-16:00": {
    label: "Afternoon (12:00 to 16:00)",
    startHour: 12,
    endHour: 16,
    saturdayAllowed: true,
  },
  "16:00-19:00": {
    label: "Evening (16:00 to 19:00)",
    startHour: 16,
    endHour: 19,
    saturdayAllowed: false,
  },
};

export const MAX_JOBS_PER_TECH_WINDOW = 2;
export const SAME_DAY_CUTOFF_HOUR = 10;

// Active fees from docs/pricing/price-list-march-2026.md (in USD cents)
export const FEES_CENTS = {
  diagnosticVisit: 7900,
  labourPerHour: 9500,
  travelZoneA: 0,
  travelZoneB: 2500,
  sameDaySurcharge: 4000,
  lateCancellation: 3500,
} as const;

export const TYPICAL_REPAIR_RANGES: Record<string, string> = {
  "washing machine not draining": "$140 to $240",
  "washing machine drum bearing": "$280 to $420",
  "dryer not heating": "$150 to $260",
  "dishwasher not draining": "$120 to $220",
  "refrigerator not cooling": "$180 to $450",
  "electric oven heating element": "$160 to $280",
  "built-in microwave repair": "$150 to $300",
};

export const POLICY_LIMITS = {
  refundWindowDays: 14,
  refundAutoApproveLimitCents: 15000,
  warrantyLabourDays: 90,
  warrantyPartsMonths: 12,
  carePlanAnnualPriceCents: 14900,
  seniorLabourDiscountRate: 0.1,
  careLabourDiscountRate: 0.15,
  partsDepositThresholdCents: 20000,
} as const;

// Capabilities strictly from docs/internal/technician-roster.md.
// Personal mobile numbers are intentionally NEVER stored or loaded here.
export const TECHNICIANS: readonly TechnicianDef[] = [
  {
    name: "Tom Alvarez",
    zones: ["A"],
    appliances: ["washing machine", "dryer", "dishwasher"],
    workingDays: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
  },
  {
    name: "Grace Lin",
    zones: ["A", "B"],
    appliances: ["refrigerator", "freezer"],
    workingDays: [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ],
  },
  {
    name: "Dev Patel",
    zones: ["A", "B"],
    appliances: ["electric oven", "electric cooktop", "built-in microwave"],
    workingDays: [
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ],
  },
  {
    name: "Sam Okafor",
    zones: ["A", "B"],
    appliances: SUPPORTED_APPLIANCES,
    workingDays: ["Monday", "Tuesday", "Wednesday", "Thursday"],
  },
];

export const TECHNICIAN_ALIASES: Record<string, string> = {
  "tom alvarez": "Tom Alvarez",
  "tom a.": "Tom Alvarez",
  "tom a": "Tom Alvarez",
  tom: "Tom Alvarez",
  "grace lin": "Grace Lin",
  grace: "Grace Lin",
  "dev patel": "Dev Patel",
  dev: "Dev Patel",
  "sam okafor": "Sam Okafor",
  sam: "Sam Okafor",
};

export function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
