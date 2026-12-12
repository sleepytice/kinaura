import { and, eq, gte, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import type { SlotRef } from "@/lib/types";
import { zonedParts, zonedTime, addDays } from "@/lib/time";
import { DEFAULT_HOURS, type OpeningHours, type Weekday } from "@/lib/hours";
import type { FindSlotsQuery, PmsAdapter, PmsHistory, PmsPatient } from "./types";

export interface PmsClinicContext {
  clinicId: string;
  timezone: string;
  openingHours?: OpeningHours;
  practitioners: { externalId: string; name: string; locationExternalId: string; locationName: string }[];
}

/** Deterministic 0..1 hash so the mock diary looks "mostly full" in a stable way. */
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

const SLOT_MINS = 30;
const BUSY_RATIO = 0.93; // a busy clinic: ~7% of slots are free (cancellations)

/**
 * Mock Nookal. Patients, notes and bookings live in mock_pms_* tables so state survives
 * across serverless invocations. The diary is synthetic: most slots are "taken".
 */
export class MockPmsAdapter implements PmsAdapter {
  readonly name = "Nookal (mock)";
  constructor(private ctx: PmsClinicContext) {}

  async listPatients(modifiedSince?: Date): Promise<PmsPatient[]> {
    const rows = await db
      .select()
      .from(schema.mockPmsPatients)
      .where(
        modifiedSince
          ? and(eq(schema.mockPmsPatients.clinicId, this.ctx.clinicId), gte(schema.mockPmsPatients.updatedAt, modifiedSince))
          : eq(schema.mockPmsPatients.clinicId, this.ctx.clinicId),
      );
    return rows.map((r) => ({ externalId: r.externalId, ...r.data }));
  }

  async addPatient(p: Omit<PmsPatient, "externalId">): Promise<string> {
    const externalId = "MOCK-" + Math.floor(100000 + Math.random() * 899999);
    await db.insert(schema.mockPmsPatients).values({
      clinicId: this.ctx.clinicId,
      externalId,
      data: { ...p },
    });
    return externalId;
  }

  async getHistory(patientExternalId: string): Promise<PmsHistory> {
    const notes = await db
      .select()
      .from(schema.mockPmsNotes)
      .where(and(eq(schema.mockPmsNotes.clinicId, this.ctx.clinicId), eq(schema.mockPmsNotes.patientExternalId, patientExternalId)));
    const appts = await db
      .select()
      .from(schema.mockPmsAppointments)
      .where(
        and(
          eq(schema.mockPmsAppointments.clinicId, this.ctx.clinicId),
          eq(schema.mockPmsAppointments.patientExternalId, patientExternalId),
        ),
      );
    const pracName = (ext: string | null) => this.ctx.practitioners.find((p) => p.externalId === ext)?.name ?? "Physio";
    return {
      appointments: appts
        .sort((a, b) => b.start.getTime() - a.start.getTime())
        .map((a) => ({
          date: a.start.toISOString(),
          practitionerName: pracName(a.practitionerExternalId),
          type: a.kind === "booked" ? "Standard consult" : a.kind,
          status: a.start < new Date() ? "attended" : "booked",
        })),
      treatmentNotes: notes
        .sort((a, b) => b.date.getTime() - a.date.getTime())
        .map((n) => ({
          date: n.date.toISOString(),
          practitionerName: pracName(n.practitionerExternalId),
          text: n.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
        })),
      cases: [],
    };
  }

  private async bookedStarts(from: Date, to: Date): Promise<Set<string>> {
    const rows = await db
      .select()
      .from(schema.mockPmsAppointments)
      .where(
        and(
          eq(schema.mockPmsAppointments.clinicId, this.ctx.clinicId),
          gte(schema.mockPmsAppointments.start, from),
          lt(schema.mockPmsAppointments.start, to),
        ),
      );
    return new Set(rows.map((r) => `${r.practitionerExternalId}|${r.start.toISOString()}`));
  }

  private syntheticBusy(practitionerExternalId: string, start: Date): boolean {
    return hash01(`${this.ctx.clinicId}|${practitionerExternalId}|${start.toISOString()}`) < BUSY_RATIO;
  }

  async findSlots(q: FindSlotsQuery): Promise<SlotRef[]> {
    const pracs = this.ctx.practitioners.filter(
      (p) => !q.practitionerExternalIds?.length || q.practitionerExternalIds.includes(p.externalId),
    );
    const booked = await this.bookedStarts(q.from, q.to);
    const earliest = new Date(Math.max(q.from.getTime(), Date.now() + 2 * 3600000)); // 2h notice
    const out: SlotRef[] = [];
    for (let day = 0; day < 31 && out.length < (q.limit ?? 5); day++) {
      const p = zonedParts(addDays(q.from, day), this.ctx.timezone);
      const hours = (this.ctx.openingHours ?? DEFAULT_HOURS)[p.weekday as Weekday];
      if (!hours) continue; // closed
      const [oh, om] = hours.open.split(":").map(Number);
      const [ch, cm] = hours.close.split(":").map(Number);
      for (let mins = oh * 60 + om; mins + SLOT_MINS <= ch * 60 + cm; mins += SLOT_MINS) {
        const start = zonedTime(p.y, p.m, p.d, Math.floor(mins / 60), mins % 60, this.ctx.timezone);
        if (start < earliest || start >= q.to) continue;
        for (const prac of pracs) {
          const key = `${prac.externalId}|${start.toISOString()}`;
          if (booked.has(key) || this.syntheticBusy(prac.externalId, start)) continue;
          out.push({
            practitionerExternalId: prac.externalId,
            practitionerName: prac.name,
            locationExternalId: prac.locationExternalId,
            locationName: prac.locationName,
            start: start.toISOString(),
            durationMins: SLOT_MINS,
          });
        }
        if (out.length >= (q.limit ?? 5)) break;
      }
    }
    return out.slice(0, q.limit ?? 5);
  }

  async isSlotFree(slot: SlotRef): Promise<boolean> {
    const start = new Date(slot.start);
    if (this.syntheticBusy(slot.practitionerExternalId, start)) return false;
    const booked = await this.bookedStarts(start, new Date(start.getTime() + 60000));
    return !booked.has(`${slot.practitionerExternalId}|${start.toISOString()}`);
  }

  async book(input: { slot: SlotRef; patientExternalId: string; note: string }) {
    const [row] = await db
      .insert(schema.mockPmsAppointments)
      .values({
        clinicId: this.ctx.clinicId,
        practitionerExternalId: input.slot.practitionerExternalId,
        locationExternalId: input.slot.locationExternalId,
        patientExternalId: input.patientExternalId,
        start: new Date(input.slot.start),
        durationMins: input.slot.durationMins,
        kind: "booked",
      })
      .returning();
    return { externalId: row.id };
  }

  /** Test/demo helper: someone else grabs the slot (simulates the race Nookal can't prevent). */
  async takeSlot(slot: SlotRef) {
    await db.insert(schema.mockPmsAppointments).values({
      clinicId: this.ctx.clinicId,
      practitionerExternalId: slot.practitionerExternalId,
      locationExternalId: slot.locationExternalId,
      patientExternalId: null,
      start: new Date(slot.start),
      durationMins: slot.durationMins,
      kind: "booked",
    });
  }

  async writeTreatmentNote(input: { patientExternalId: string; practitionerExternalId: string; html: string }) {
    await db.insert(schema.mockPmsNotes).values({
      clinicId: this.ctx.clinicId,
      patientExternalId: input.patientExternalId,
      practitionerExternalId: input.practitionerExternalId,
      html: input.html,
      source: "kinaura",
    });
  }
}
