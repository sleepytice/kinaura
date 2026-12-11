import { and, desc, eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { getPms } from "@/lib/adapters/pms";
import type { Channel } from "@/lib/types";

/** Find the patient in the local mirror by phone or email. Unknown contacts get a provisional record. */
export async function resolvePatient(clinicId: string, contact: { phone?: string | null; email?: string | null }) {
  const conds = [];
  if (contact.phone) conds.push(eq(schema.patients.mobile, contact.phone));
  if (contact.email) conds.push(eq(schema.patients.email, contact.email));
  if (conds.length) {
    const matches = await db
      .select()
      .from(schema.patients)
      .where(and(eq(schema.patients.clinicId, clinicId), or(...conds)))
      .orderBy(schema.patients.provisional, desc(schema.patients.lastSyncedAt));
    if (matches.length) return matches[0];
  }
  const [p] = await db
    .insert(schema.patients)
    .values({ clinicId, mobile: contact.phone ?? null, email: contact.email ?? null, provisional: true })
    .returning();
  return p;
}

export async function resolveConversation(
  clinicId: string,
  patientId: string,
  contact: { phone?: string | null; email?: string | null },
  channel: Channel,
) {
  const [existing] = await db
    .select()
    .from(schema.conversations)
    .where(and(eq(schema.conversations.clinicId, clinicId), eq(schema.conversations.patientId, patientId)))
    .orderBy(desc(schema.conversations.lastMessageAt))
    .limit(1);
  const preferred = channel === "whatsapp" || channel === "email" ? channel : "sms";
  if (existing) {
    const patch: Partial<typeof schema.conversations.$inferInsert> = {};
    if (contact.phone && !existing.contactPhone) patch.contactPhone = contact.phone;
    if (contact.email && !existing.contactEmail) patch.contactEmail = contact.email;
    if (channel !== "voice" && channel !== "note" && existing.preferredChannel !== preferred) patch.preferredChannel = preferred;
    if (Object.keys(patch).length) {
      const [u] = await db.update(schema.conversations).set(patch).where(eq(schema.conversations.id, existing.id)).returning();
      return u;
    }
    return existing;
  }
  const [c] = await db
    .insert(schema.conversations)
    .values({ clinicId, patientId, contactPhone: contact.phone, contactEmail: contact.email, preferredChannel: preferred })
    .returning();
  return c;
}

/** Pull the PMS patient list into the local mirror. Nookal has no webhooks, so this runs on a schedule. */
export async function syncPatients(clinicId: string, since?: Date) {
  const pms = await getPms(clinicId);
  const list = await pms.listPatients(since);
  const pracs = await db.select().from(schema.practitioners).where(eq(schema.practitioners.clinicId, clinicId));
  let upserted = 0;
  for (const p of list) {
    const primary = pracs.find((x) => x.externalId && x.externalId === p.primaryPractitionerExternalId)?.id ?? null;
    await db
      .insert(schema.patients)
      .values({
        clinicId,
        externalId: p.externalId,
        firstName: p.firstName,
        lastName: p.lastName,
        dob: p.dob,
        mobile: p.mobile,
        email: p.email,
        primaryPractitionerId: primary,
        provisional: false,
        lastSyncedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [schema.patients.clinicId, schema.patients.externalId],
        set: { firstName: p.firstName, lastName: p.lastName, dob: p.dob, mobile: p.mobile, email: p.email, lastSyncedAt: new Date() },
      });
    upserted++;
  }
  return { upserted, adapter: pms.name };
}

/** Staff link a provisional contact to a real PMS patient; conversations and cases move across. */
export async function mergeProvisional(clinicId: string, provisionalId: string, targetId: string) {
  if (provisionalId === targetId) return;
  const [prov] = await db.select().from(schema.patients).where(and(eq(schema.patients.id, provisionalId), eq(schema.patients.clinicId, clinicId)));
  const [target] = await db.select().from(schema.patients).where(and(eq(schema.patients.id, targetId), eq(schema.patients.clinicId, clinicId)));
  if (!prov || !target) throw new Error("Patient not found");
  await db.update(schema.conversations).set({ patientId: targetId }).where(eq(schema.conversations.patientId, provisionalId));
  await db.update(schema.cases).set({ patientId: targetId }).where(eq(schema.cases.patientId, provisionalId));
  if (prov.provisional) await db.delete(schema.patients).where(eq(schema.patients.id, provisionalId));
}
