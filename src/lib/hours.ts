/** Clinic opening hours: when the team can actually pick things up. All times are clinic-local. */
import { addDays, zonedParts, zonedTime } from "./time";

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type DayHours = { open: string; close: string } | null; // "08:00" / "18:00"; null = closed
export type OpeningHours = Record<Weekday, DayHours>;

export const DEFAULT_HOURS: OpeningHours = {
  Mon: { open: "08:00", close: "18:00" },
  Tue: { open: "08:00", close: "18:00" },
  Wed: { open: "08:00", close: "18:00" },
  Thu: { open: "08:00", close: "18:00" },
  Fri: { open: "08:00", close: "18:00" },
  Sat: { open: "08:00", close: "13:00" },
  Sun: null,
};

const FULL_DAY: Record<Weekday, string> = {
  Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday",
};

const toMins = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** "8 am", "5:30 pm" */
export function clockLabel(hhmm: string): string {
  const mins = toMins(hhmm);
  const h = Math.floor(mins / 60), m = mins % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** Parse "8:00-18:00", "8-6pm", "closed" or "" into DayHours. Returns undefined if unreadable. */
export function parseDayHours(input: string): DayHours | undefined {
  const s = input.trim().toLowerCase();
  if (!s || s === "closed") return null;
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[-–to]+\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return undefined;
  const fix = (h: number, min: string | undefined, ap: string | undefined, isClose: boolean) => {
    let hh = h;
    if (ap === "pm" && hh < 12) hh += 12;
    if (ap === "am" && hh === 12) hh = 0;
    if (!ap && isClose && hh < 12 && hh <= 9) hh += 12; // "8-6" means 8 am to 6 pm
    return `${String(hh).padStart(2, "0")}:${min ?? "00"}`;
  };
  const open = fix(Number(m[1]), m[2], m[3], false);
  const close = fix(Number(m[4]), m[5], m[6], true);
  return toMins(close) > toMins(open) ? { open, close } : undefined;
}

export function formatDayHours(d: DayHours): string {
  return d ? `${clockLabel(d.open)} to ${clockLabel(d.close)}` : "closed";
}

/** "Mon–Fri 8 am to 6 pm; Sat 8 am to 1 pm; Sun closed" */
export function formatHours(h: OpeningHours): string {
  const groups: { from: Weekday; to: Weekday; label: string }[] = [];
  for (const d of WEEKDAYS) {
    const label = formatDayHours(h[d]);
    const last = groups.at(-1);
    if (last && last.label === label) last.to = d;
    else groups.push({ from: d, to: d, label });
  }
  return groups.map((g) => `${g.from === g.to ? g.from : `${g.from}–${g.to}`} ${g.label}`).join("; ");
}

function localMinutes(date: Date, tz: string): number {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(date);
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return get("hour") * 60 + get("minute");
}

export interface TeamAvailability {
  openNow: boolean;
  /** When a person at the clinic can next act: now, or the next opening time. */
  nextAt: Date;
  /** Plain phrase for patients: "today", "today from 8 am", "tomorrow (Monday) from 8 am", "on Monday from 8 am". */
  when: string;
}

/**
 * When the clinic team can next pick something up. Treats the last `bufferMins` before closing
 * as closed, so Kina doesn't promise "today" at 5:55 pm.
 */
export function teamAvailability(hours: OpeningHours | null | undefined, tz: string, now = new Date(), bufferMins = 60): TeamAvailability {
  const h = hours ?? DEFAULT_HOURS;
  for (let i = 0; i < 8; i++) {
    const p = zonedParts(addDays(now, i), tz);
    const day = h[p.weekday as Weekday];
    if (!day) continue;
    const openM = toMins(day.open), closeM = toMins(day.close);
    if (i === 0) {
      const nowM = localMinutes(now, tz);
      if (nowM >= openM && nowM < closeM - bufferMins) return { openNow: true, nextAt: now, when: "today" };
      if (nowM >= openM) continue; // closing soon or closed for the day
    }
    const nextAt = zonedTime(p.y, p.m, p.d, Math.floor(openM / 60), openM % 60, tz);
    const at = clockLabel(day.open);
    const name = FULL_DAY[p.weekday as Weekday];
    const when = i === 0 ? `today from ${at}` : i === 1 ? `tomorrow (${name}) from ${at}` : `on ${name} from ${at}`;
    return { openNow: false, nextAt, when };
  }
  return { openNow: false, nextAt: addDays(now, 1), when: "as soon as the clinic reopens" };
}
