import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getPms } from "@/lib/adapters/pms";
import type { SlotRef } from "@/lib/types";
import { addDays, formatSlot } from "@/lib/time";
import { audit } from "@/lib/audit";
import { sendToPatient } from "./outbound";

type Clinic = typeof schema.clinics.$inferSelect;
type Case = typeof schema.cases.$inferSelect;

/** Soonest slot with the treating physio within the review window, else anyone at the clinic. */
export async function findOffer(clinic: Clinic, c: Case, exclude: string[] = []): Promise<SlotRef | null> {
  const pms = await getPms(clinic.id);
  const from = new Date();
  const window = Math.max(2, c.reviewWithinDays ?? 7);
  let prac: string | undefined;
  if (c.assignedPractitionerId) {
    const [p] = await db.select().from(schema.practitioners).where(eq(schema.practitioners.id, c.assignedPractitionerId));
    prac = p?.externalId ?? undefined;
  }
  const notExcluded = (s: SlotRef) => !exclude.includes(`${s.practitionerExternalId}|${s.start}`);
  if (prac) {
    const own = (await pms.findSlots({ practitionerExternalIds: [prac], from, to: addDays(from, window), limit: 10 })).filter(notExcluded);
    if (own.length) return own[0];
  }
  const any = (await pms.findSlots({ from, to: addDays(from, window + 7), limit: 10 })).filter(notExcluded);
  return any[0] ?? null;
}

export function offerText(clinic: Clinic, slot: SlotRef) {
  return `Your soonest review is ${formatSlot(slot.start, clinic.timezone)} with ${slot.practitionerName} at ${slot.locationName}. Reply YES to book it, or NO for another time.`;
}

export async function offerSlot(clinic: Clinic, c: Case, conv: typeof schema.conversations.$inferSelect, exclude: string[] = []) {
  const slot = await findOffer(clinic, c, exclude);
  if (!slot) {
    await db.update(schema.cases).set({ offeredSlot: null, updatedAt: new Date() }).where(eq(schema.cases.id, c.id));
    await sendToPatient(clinic, conv, `We couldn't find a free review time in the next couple of weeks. Reception will text you to sort one out.`, { sender: "kina" });
    await db.update(schema.cases).set({ status: "needs_attention" }).where(eq(schema.cases.id, c.id));
    return null;
  }
  await db.update(schema.cases).set({ offeredSlot: slot, updatedAt: new Date() }).where(eq(schema.cases.id, c.id));
  await sendToPatient(clinic, conv, offerText(clinic, slot), { sender: "kina", meta: { offeredSlot: slot } });
  return slot;
}

/**
 * Patient said YES. Nookal can't hold a slot, so re-check it's still free right now,
 * book it if so, otherwise apologise and offer the next one.
 */
export async function acceptOffer(clinic: Clinic, c: Case, conv: typeof schema.conversations.$inferSelect) {
  const slot = c.offeredSlot;
  if (!slot) return offerSlot(clinic, c, conv);
  const [patient] = await db.select().from(schema.patients).where(eq(schema.patients.id, c.patientId));
  if (!patient?.externalId) {
    await db.update(schema.cases).set({ status: "needs_attention", updatedAt: new Date() }).where(eq(schema.cases.id, c.id));
    await sendToPatient(clinic, conv, `Thanks! Reception just needs to confirm your details, then they'll lock that in and text you.`, { sender: "kina" });
    return null;
  }
  const pms = await getPms(clinic.id);
  if (!(await pms.isSlotFree(slot))) {
    await audit(clinic.id, "kina", "booking.slot_taken", { type: "case", id: c.id }, { slot });
    await sendToPatient(clinic, conv, `Sorry, someone just took that time.`, { sender: "kina" });
    return offerSlot(clinic, c, conv, [`${slot.practitionerExternalId}|${slot.start}`]);
  }
  const booking = await pms.book({ slot, patientExternalId: patient.externalId, note: `Flare-up review (booked by Kina). ${c.title ?? ""}` });
  await db
    .update(schema.cases)
    .set({ status: "booked", bookingExternalId: booking.externalId, bookedAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.cases.id, c.id));
  await audit(clinic.id, "kina", "booking.created", { type: "case", id: c.id }, { slot, externalId: booking.externalId });
  await sendToPatient(clinic, conv, `You're booked: ${formatSlot(slot.start, clinic.timezone)} with ${slot.practitionerName} at ${slot.locationName}. See you then.`, {
    sender: "kina",
  });
  return slot;
}
