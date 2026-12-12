import { describe, expect, it } from "vitest";
import { DEFAULT_HOURS, formatHours, parseDayHours, teamAvailability } from "@/lib/hours";
import { EMERGENCY_REPLY, URGENT_REPLY } from "@/lib/kina";
import { zonedTime } from "@/lib/time";

const TZ = "Australia/Sydney";
const at = (y: number, m: number, d: number, h: number, min = 0) => zonedTime(y, m, d, h, min, TZ);

describe("opening hours", () => {
  it("formats grouped hours", () => {
    expect(formatHours(DEFAULT_HOURS)).toBe("Mon–Fri 8 am to 6 pm; Sat 8 am to 1 pm; Sun closed");
  });

  it("parses common inputs", () => {
    expect(parseDayHours("8:00-18:00")).toEqual({ open: "08:00", close: "18:00" });
    expect(parseDayHours("8am-6pm")).toEqual({ open: "08:00", close: "18:00" });
    expect(parseDayHours("8-6")).toEqual({ open: "08:00", close: "18:00" });
    expect(parseDayHours("7:30 to 12:30pm")).toEqual({ open: "07:30", close: "12:30" });
    expect(parseDayHours("closed")).toBeNull();
    expect(parseDayHours("")).toBeNull();
    expect(parseDayHours("whenever")).toBeUndefined();
  });

  it("says today while open", () => {
    expect(teamAvailability(DEFAULT_HOURS, TZ, at(2026, 12, 14, 10)).when).toBe("today"); // Mon 10 am
  });

  it("Sunday morning points to Monday", () => {
    const t = teamAvailability(DEFAULT_HOURS, TZ, at(2026, 12, 13, 7)); // Sun 7 am
    expect(t.openNow).toBe(false);
    expect(t.when).toBe("tomorrow (Monday) from 8 am");
    expect(t.nextAt.toISOString()).toBe(at(2026, 12, 14, 8).toISOString());
  });

  it("early morning on a weekday says today from opening", () => {
    expect(teamAvailability(DEFAULT_HOURS, TZ, at(2026, 12, 15, 6, 30)).when).toBe("today from 8 am");
  });

  it("near closing rolls to the next day", () => {
    expect(teamAvailability(DEFAULT_HOURS, TZ, at(2026, 12, 15, 17, 30)).when).toBe("tomorrow (Wednesday) from 8 am");
  });

  it("Saturday afternoon skips Sunday", () => {
    expect(teamAvailability(DEFAULT_HOURS, TZ, at(2026, 12, 12, 15)).when).toBe("on Monday from 8 am");
  });

  it("fixed replies never promise today when closed", () => {
    const next = "tomorrow (Monday) from 8 am";
    expect(URGENT_REPLY("CPS Physio", next)).not.toMatch(/today/);
    expect(URGENT_REPLY("CPS Physio", next)).toContain(next);
    expect(EMERGENCY_REPLY("CPS Physio", next)).toContain("000");
    expect(EMERGENCY_REPLY("CPS Physio", next)).not.toMatch(/today/);
  });
});
