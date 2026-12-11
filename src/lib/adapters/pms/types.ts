import type { SlotRef } from "@/lib/types";

/** A patient as the practice management system (PMS) knows them. */
export interface PmsPatient {
  externalId: string;
  firstName: string;
  lastName: string;
  dob: string | null; // YYYY-MM-DD
  mobile: string | null;
  email: string | null;
  primaryPractitionerExternalId?: string | null;
}

export interface PmsHistory {
  appointments: { date: string; practitionerName: string; type: string; status: string }[];
  treatmentNotes: { date: string; practitionerName: string; text: string }[];
  cases: { name: string; status: string }[];
}

export interface FindSlotsQuery {
  practitionerExternalIds?: string[];
  from: Date;
  to: Date;
  limit?: number;
}

/**
 * Everything Kinaura needs from a PMS. Nookal is the first implementation.
 * Notes on Nookal's limits (see docs/integrations.md):
 *  - no phone search, so patients are mirrored locally and matched in Kinaura
 *  - no webhooks, so we poll with last_modified
 *  - no slot holds, so callers must re-check `isSlotFree` right before `book`
 */
export interface PmsAdapter {
  readonly name: string;
  listPatients(modifiedSince?: Date): Promise<PmsPatient[]>;
  addPatient(p: Omit<PmsPatient, "externalId">): Promise<string>;
  getHistory(patientExternalId: string): Promise<PmsHistory>;
  findSlots(q: FindSlotsQuery): Promise<SlotRef[]>;
  isSlotFree(slot: SlotRef): Promise<boolean>;
  book(input: { slot: SlotRef; patientExternalId: string; note: string }): Promise<{ externalId: string }>;
  writeTreatmentNote(input: {
    patientExternalId: string;
    practitionerExternalId: string;
    html: string;
  }): Promise<void>;
}
