import type { SlotRef } from "@/lib/types";
import { normalizePhone, normalizeEmail } from "@/lib/phone";
import type { FindSlotsQuery, PmsAdapter, PmsHistory, PmsPatient } from "./types";
import type { PmsClinicContext } from "./mock";

/**
 * Nookal API v2 adapter (https://api.nookal.com/dev/reference).
 *
 * STATUS: written against the public v2 reference but NOT yet run against a real clinic key.
 * Field names in responses are mapped defensively. Before go-live, run `npm run nookal:check`
 * with CPS's key and fix any mapping that comes back empty. Nookal may move us to API v3 (GraphQL).
 */
export class NookalAdapter implements PmsAdapter {
  readonly name = "Nookal";
  private base: string;
  private apiKey: string;

  constructor(private ctx: PmsClinicContext, opts?: { apiKey?: string; base?: string }) {
    this.apiKey = opts?.apiKey ?? process.env.NOOKAL_API_KEY ?? "";
    this.base = (opts?.base ?? process.env.NOOKAL_API_BASE ?? "https://api.nookal.com/production/v2").replace(/\/$/, "");
    if (!this.apiKey) throw new Error("NOOKAL_API_KEY is not set");
  }

  private async call<T = Record<string, unknown>>(fn: string, params: Record<string, string | number | undefined> = {}) {
    const body = new URLSearchParams({ api_key: this.apiKey });
    for (const [k, v] of Object.entries(params)) if (v !== undefined) body.set(k, String(v));
    const res = await fetch(`${this.base}/${fn}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Nookal ${fn} HTTP ${res.status}`);
    const json = (await res.json()) as { status?: string; message?: string; data?: { results?: T }; details?: { totalPages?: number } };
    if (json.status && json.status !== "success") throw new Error(`Nookal ${fn}: ${json.message ?? json.status}`);
    return { results: (json.data?.results ?? {}) as T, totalPages: Number(json.details?.totalPages ?? 1) };
  }

  async listPatients(modifiedSince?: Date): Promise<PmsPatient[]> {
    const out: PmsPatient[] = [];
    for (let page = 1; page < 500; page++) {
      const { results, totalPages } = await this.call<{ patients?: Record<string, string>[] }>("getPatients", {
        page,
        page_length: 200,
        last_modified: modifiedSince ? modifiedSince.toISOString().slice(0, 19).replace("T", " ") : undefined,
      });
      for (const p of results.patients ?? []) {
        out.push({
          externalId: String(p.ID ?? p.id ?? p.patientID),
          firstName: p.FirstName ?? p.first_name ?? "",
          lastName: p.LastName ?? p.last_name ?? "",
          dob: p.DOB ?? p.dob ?? null,
          mobile: normalizePhone(p.Mobile ?? p.mobile ?? null),
          email: normalizeEmail(p.Email ?? p.email ?? null),
        });
      }
      if (page >= totalPages) break;
    }
    return out;
  }

  async addPatient(p: Omit<PmsPatient, "externalId">): Promise<string> {
    const { results } = await this.call<{ patient_id?: string | number; patientID?: string | number }>("addPatient", {
      first_name: p.firstName,
      last_name: p.lastName,
      date_of_birth: p.dob ?? undefined,
      mobile: p.mobile ?? undefined,
      email: p.email ?? undefined,
    });
    return String(results.patient_id ?? results.patientID);
  }

  async getHistory(patientExternalId: string): Promise<PmsHistory> {
    const [appts, notes, cases] = await Promise.all([
      this.call<{ appointments?: Record<string, string>[] }>("getAppointments", { patient_id: patientExternalId }),
      this.call<{ notes?: Record<string, string>[] }>("getTreatmentNotes", { patient_id: patientExternalId }),
      this.call<{ cases?: Record<string, string>[] }>("getCases", { patient_id: patientExternalId }),
    ]);
    const strip = (h: string) => (h ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return {
      appointments: (appts.results.appointments ?? []).map((a) => ({
        date: a.appointmentDate ?? a.date,
        practitionerName: a.practitionerName ?? "",
        type: a.appointmentType ?? "",
        status: a.status ?? "",
      })),
      treatmentNotes: (notes.results.notes ?? []).map((n) => ({
        date: n.date ?? n.Date,
        practitionerName: n.practitionerName ?? "",
        text: strip(n.notes ?? n.answers ?? ""),
      })),
      cases: (cases.results.cases ?? []).map((c) => ({ name: c.caseTitle ?? c.title ?? "", status: c.status ?? "" })),
    };
  }

  async findSlots(q: FindSlotsQuery): Promise<SlotRef[]> {
    const pracs = this.ctx.practitioners.filter(
      (p) => !q.practitionerExternalIds?.length || q.practitionerExternalIds.includes(p.externalId),
    );
    const out: SlotRef[] = [];
    for (const prac of pracs) {
      const { results } = await this.call<{ availabilities?: Record<string, string>[] }>("getAppointmentAvailabilities", {
        location_id: prac.locationExternalId,
        practitioner_id: prac.externalId,
        date_from: q.from.toISOString().slice(0, 10),
        date_to: q.to.toISOString().slice(0, 10),
      });
      for (const a of results.availabilities ?? []) {
        out.push({
          practitionerExternalId: prac.externalId,
          practitionerName: prac.name,
          locationExternalId: prac.locationExternalId,
          locationName: prac.locationName,
          start: new Date(a.startTime ?? a.start ?? `${a.date}T${a.time}`).toISOString(),
          durationMins: Number(a.duration ?? 30),
        });
      }
    }
    return out.sort((a, b) => a.start.localeCompare(b.start)).slice(0, q.limit ?? 5);
  }

  async isSlotFree(slot: SlotRef): Promise<boolean> {
    // Nookal has no holds, so this re-check happens the moment the patient says YES.
    const start = new Date(slot.start);
    const slots = await this.findSlots({
      practitionerExternalIds: [slot.practitionerExternalId],
      from: start,
      to: new Date(start.getTime() + 86400000),
      limit: 100,
    });
    return slots.some((s) => s.start === slot.start);
  }

  async book(input: { slot: SlotRef; patientExternalId: string; note: string }) {
    const start = new Date(input.slot.start);
    const { results } = await this.call<{ appointmentID?: string | number; appointment_id?: string | number }>(
      "addAppointmentBooking",
      {
        patient_id: input.patientExternalId,
        practitioner_id: input.slot.practitionerExternalId,
        location_id: input.slot.locationExternalId,
        appointment_date: start.toISOString().slice(0, 10),
        start_time: start.toISOString().slice(11, 16),
        notes: input.note,
      },
    );
    return { externalId: String(results.appointmentID ?? results.appointment_id) };
  }

  async writeTreatmentNote(input: { patientExternalId: string; practitionerExternalId: string; html: string }) {
    // addTreatmentNote needs a case. Use the patient's latest case; create one if none.
    const { results } = await this.call<{ cases?: Record<string, string>[] }>("getCases", { patient_id: input.patientExternalId });
    let caseId = results.cases?.[0]?.ID ?? results.cases?.[0]?.caseID;
    if (!caseId) {
      const created = await this.call<{ caseID?: string }>("addCase", {
        patient_id: input.patientExternalId,
        case_title: "Flare-up (Kinaura)",
      });
      caseId = created.results.caseID;
    }
    await this.call("addTreatmentNote", {
      patient_id: input.patientExternalId,
      case_id: caseId,
      practitioner_id: input.practitionerExternalId,
      notes: input.html,
    });
  }
}
