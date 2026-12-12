import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getPms } from "@/lib/adapters/pms";
import type { KinaContext, TranscriptLine } from "@/lib/kina";
import { formatDateTime } from "@/lib/time";

type Clinic = typeof schema.clinics.$inferSelect;
type Patient = typeof schema.patients.$inferSelect;

export async function kinaContext(clinic: Clinic, patient: Patient): Promise<KinaContext> {
  let history = null;
  if (patient.externalId) {
    try {
      history = await (await getPms(clinic.id)).getHistory(patient.externalId);
    } catch (e) {
      console.error("PMS history failed", e);
    }
  }
  return {
    brandName: clinic.brandName,
    patientFirstName: patient.firstName,
    knownPatient: !patient.provisional,
    history,
    now: formatDateTime(new Date(), clinic.timezone),
  };
}

export async function transcript(conversationId: string, since?: Date): Promise<TranscriptLine[]> {
  const rows = await db
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.conversationId, conversationId))
    .orderBy(asc(schema.messages.createdAt));
  return rows
    .filter((m) => !since || m.createdAt >= since)
    .map((m) => ({
      from: m.sender === "patient" ? "patient" : m.sender === "kina" ? "kina" : m.channel === "note" ? "patient" : "staff",
      channel: m.channel === "note" ? "reception call note" : m.channel,
      text: m.body,
    }));
}
