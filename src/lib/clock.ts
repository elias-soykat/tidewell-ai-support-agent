export type Weekday =
  | "Sunday"
  | "Monday"
  | "Tuesday"
  | "Wednesday"
  | "Thursday"
  | "Friday"
  | "Saturday";

export interface BusinessNow {
  dateIso: string; // YYYY-MM-DD
  hour: number; // 0-23
  minute: number; // 0-59
  weekday: Weekday;
  timezone: string;
  isFixed: boolean;
  isoTimestamp: string;
}

export interface BusinessClockOptions {
  APP_FIXED_NOW?: string;
  BUSINESS_TIMEZONE?: string;
  now?: Date;
}

const WEEKDAYS: readonly Weekday[] = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function validateTimezone(tz: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    throw new Error(`Invalid BUSINESS_TIMEZONE: "${tz}"`);
  }
}

export function getBusinessNow(options: BusinessClockOptions = {}): BusinessNow {
  const fixedRaw =
    options.APP_FIXED_NOW !== undefined
      ? options.APP_FIXED_NOW
      : process.env.APP_FIXED_NOW;
  const tzRaw =
    options.BUSINESS_TIMEZONE !== undefined
      ? options.BUSINESS_TIMEZONE
      : process.env.BUSINESS_TIMEZONE;

  const timezone = validateTimezone(tzRaw?.trim() || "UTC");

  let instant: Date;
  let isFixed = false;

  if (fixedRaw && fixedRaw.trim().length > 0) {
    const parsed = new Date(fixedRaw.trim());
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid APP_FIXED_NOW timestamp: "${fixedRaw}"`);
    }
    instant = parsed;
    isFixed = true;
  } else {
    instant = options.now ?? new Date();
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "long",
  }).formatToParts(instant);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";

  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = Number(get("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(get("minute"));
  const weekdayPart = get("weekday") as Weekday;

  return {
    dateIso: `${year}-${month}-${day}`,
    hour,
    minute,
    weekday: WEEKDAYS.includes(weekdayPart) ? weekdayPart : "Monday",
    timezone,
    isFixed,
    isoTimestamp: instant.toISOString(),
  };
}

export function getWeekdayForDateIso(dateIso: string): Weekday {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!match) {
    throw new Error(`Invalid ISO date: "${dateIso}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    throw new Error(`Calendar date does not exist: "${dateIso}"`);
  }
  return WEEKDAYS[utcDate.getUTCDay()] ?? "Monday";
}

export function diffDaysIso(earlierDateIso: string, laterDateIso: string): number {
  const a = new Date(`${earlierDateIso}T00:00:00Z`).getTime();
  const b = new Date(`${laterDateIso}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}
