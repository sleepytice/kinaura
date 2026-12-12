import { and, eq, isNull, lte } from "drizzle-orm";
import { db, schema } from "@/db";
import { sendToPatient } from "./outbound";
import { audit } from "@/lib/audit";

/** Send any check-ins that are due. Run by cron (hourly). Only sends during clinic-friendly hours. */
export async function sendDueCheckIns(now = new Date()) {
  const due = await db
    .select({ ci: schema.checkIns, c: schema.cases, clinic: schema.clinics, conv: schema.conversations, patient: schema.patients })
    .from(schema.checkIns)
    .innerJoin(schema.cases, eq(schema.checkIns.caseId, schema.cases.id))
    .innerJoin(schema.clinics, eq(schema.cases.clinicId, schema.clinics.id))
    .innerJoin(schema.conversations, eq(schema.cases.conversationId, schema.conversations.id))
    .innerJoin(schema.patients, eq(schema.cases.patientId, schema.patients.id))
    .where(and(isNull(schema.checkIns.sentAt), lte(schema.checkIns.dueAt, now)));

  let sent = 0;
  for (const row of due) {
    if (row.c.status === "closed" || row.c.status === "escalated" || row.c.status === "needs_attention") {
      await db.update(schema.checkIns).set({ sentAt: now, response: "unclear" }).where(eq(schema.checkIns.id, row.ci.id));
      continue;
    }
    const hour = Number(new Intl.DateTimeFormat("en-AU", { timeZone: row.clinic.timezone, hour: "numeric", hourCycle: "h23" }).format(now));
    if (hour < 9 || hour >= 19) continue; // don't text people at night
    const area = row.c.intake?.bodyArea ?? "it";
    const hi = row.patient.firstName ? `Hi ${row.patient.firstName}` : "Hi";
    await sendToPatient(row.clinic, row.conv, `${hi}, it's Kina from ${row.clinic.brandName}. How's your ${area} going since your plan: better, about the same, or worse?`, {
      sender: "kina",
    });
    await db.update(schema.checkIns).set({ sentAt: now }).where(eq(schema.checkIns.id, row.ci.id));
    if (row.c.status === "plan_sent") await db.update(schema.cases).set({ status: "monitoring" }).where(eq(schema.cases.id, row.c.id));
    await audit(row.clinic.id, "kina", "checkin.sent", { type: "case", id: row.c.id });
    sent++;
  }
  return { sent };
}
