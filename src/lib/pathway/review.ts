import crypto from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getPms } from "@/lib/adapters/pms";
import { getKina } from "@/lib/kina";
import { config } from "@/lib/config";
import { audit } from "@/lib/audit";
import type { PlanContent } from "@/lib/types";
import { addDays } from "@/lib/time";
import { kinaContext } from "./context";
import { sendToPatient } from "./outbound";
import { offerSlot } from "./booking";

export async function latestPlan(caseId: string) {
  const [p] = await db.select().from(schema.plans).where(eq(schema.plans.caseId, caseId)).orderBy(desc(schema.plans.version)).limit(1);
  return p ?? null;
}

async function loadCase(clinicId: string, caseId: string) {
  const [row] = await db
    .select({ c: schema.cases, clinic: schema.clinics, patient: schema.patients, conv: schema.conversations })
    .from(schema.cases)
    .innerJoin(schema.clinics, eq(schema.cases.clinicId, schema.clinics.id))
    .innerJoin(schema.patients, eq(schema.cases.patientId, schema.patients.id))
    .innerJoin(schema.conversations, eq(schema.cases.conversationId, schema.conversations.id))
    .where(and(eq(schema.cases.id, caseId), eq(schema.cases.clinicId, clinicId)));
  if (!row) throw new Error("Case not found");
  return row;
}

/** Physio asks Kina to change the draft ("swap the squats for wall sits"). Creates a new draft version. */
export async function askKinaToRevise(clinicId: string, caseId: string, staffUserId: string, instruction: string) {
  const { c, clinic, patient } = await loadCase(clinicId, caseId);
  const plan = await latestPlan(caseId);
  if (!plan) throw new Error("No plan to revise");
  if (plan.approvedAt) throw new Error("Plan already approved");
  const chat = await db.select().from(schema.reviewMessages).where(eq(schema.reviewMessages.caseId, caseId)).orderBy(asc(schema.reviewMessages.createdAt));
  await db.insert(schema.reviewMessages).values({ caseId, role: "physio", staffUserId, body: instruction });
  const ctx = await kinaContext(clinic, patient);
  const rev = await getKina().revisePlan(ctx, plan.content, c.report ?? "", instruction, chat);
  await db.insert(schema.plans).values({ caseId, version: plan.version + 1, content: rev.plan });
  await db.insert(schema.reviewMessages).values({ caseId, role: "kina", body: rev.reply });
  await audit(clinicId, staffUserId, "plan.revised_by_kina", { type: "case", id: caseId }, { instruction });
  return rev;
}

/** Physio edits the plan directly. */
export async function savePlanEdit(clinicId: string, caseId: string, staffUserId: string, content: PlanContent) {
  await loadCase(clinicId, caseId);
  const plan = await latestPlan(caseId);
  if (plan?.approvedAt) throw new Error("Plan already approved");
  await db.insert(schema.plans).values({ caseId, version: (plan?.version ?? 0) + 1, content });
  await audit(clinicId, staffUserId, "plan.edited", { type: "case", id: caseId });
}

function planToNoteHtml(content: PlanContent, approver: string, report: string | null) {
  const li = (xs: string[]) => `<ul>${xs.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>`;
  return [
    `<p><strong>Kinaura interim plan (approved by ${escapeHtml(approver)})</strong></p>`,
    report ? `<p><em>Briefing:</em> ${escapeHtml(report.replace(/[*_#]/g, ""))}</p>` : "",
    `<p><strong>${escapeHtml(content.title)}</strong><br/>${escapeHtml(content.summary)}</p>`,
    `<p>Do now:</p>${li(content.doNow)}<p>Avoid:</p>${li(content.avoid)}`,
    `<p>Exercises:</p>${li(content.exercises.map((e) => `${e.name}: ${e.dosage}. ${e.instructions}`))}`,
    `<p>Seek help if:</p>${li(content.seekHelpIf)}<p>${escapeHtml(content.followUp)}</p>`,
  ].join("");
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
}

/**
 * The physio approves. Then, in order: lock the plan, text the patient their plan link,
 * write the plan to the PMS treatment note, offer the soonest review slot, schedule the check-in.
 */
export async function approveAndSend(clinicId: string, caseId: string, staffUserId: string) {
  const { c, clinic, patient, conv } = await loadCase(clinicId, caseId);
  const plan = await latestPlan(caseId);
  if (!plan) throw new Error("No plan to approve");
  if (plan.approvedAt) throw new Error("Already approved");
  const [staff] = await db.select().from(schema.staffUsers).where(eq(schema.staffUsers.id, staffUserId));
  const token = crypto.randomBytes(18).toString("base64url");
  await db
    .update(schema.plans)
    .set({ approvedAt: new Date(), approvedByStaffId: staffUserId, publicToken: token, sentAt: new Date() })
    .where(eq(schema.plans.id, plan.id));
  await db.update(schema.cases).set({ status: "plan_sent", updatedAt: new Date() }).where(eq(schema.cases.id, caseId));
  await audit(clinicId, staffUserId, "plan.approved", { type: "case", id: caseId }, { planId: plan.id, version: plan.version });

  const first = patient.firstName ? `Hi ${patient.firstName}, ` : "Hi, ";
  const physioFirst = staff?.name.split(" ")[0] ?? "your physio";
  await sendToPatient(clinic, conv, `${first}${physioFirst} has checked your details and put together a plan for the next few days: ${config.appUrl}/p/${token}`, {
    sender: "kina",
    subject: `Your plan from ${clinic.brandName}`,
  });

  // Write back to the PMS. Failure here shouldn't stop the patient getting their plan.
  if (patient.externalId) {
    try {
      const [prac] = c.assignedPractitionerId
        ? await db.select().from(schema.practitioners).where(eq(schema.practitioners.id, c.assignedPractitionerId))
        : [];
      const pms = await getPms(clinicId);
      await pms.writeTreatmentNote({
        patientExternalId: patient.externalId,
        practitionerExternalId: prac?.externalId ?? "",
        html: planToNoteHtml(plan.content, staff?.name ?? "physio", c.report),
      });
      await audit(clinicId, "system", "pms.note_written", { type: "case", id: caseId });
    } catch (e) {
      await audit(clinicId, "system", "pms.note_failed", { type: "case", id: caseId }, { error: String(e) });
    }
  }

  const [updated] = await db.select().from(schema.cases).where(eq(schema.cases.id, caseId));
  await offerSlot(clinic, updated, conv);
  await db.insert(schema.checkIns).values({ caseId, dueAt: addDays(new Date(), clinic.checkInDays) });
}

/** Staff resolve an escalation or close a case. */
export async function setCaseStatus(clinicId: string, caseId: string, staffUserId: string, status: typeof schema.cases.$inferSelect.status) {
  await loadCase(clinicId, caseId);
  await db.update(schema.cases).set({ status, updatedAt: new Date() }).where(eq(schema.cases.id, caseId));
  await audit(clinicId, staffUserId, "case.status", { type: "case", id: caseId }, { status });
}

/** Staff send a message to the patient themselves. */
export async function staffReply(clinicId: string, caseId: string, staffUserId: string, body: string) {
  const { clinic, conv } = await loadCase(clinicId, caseId);
  return sendToPatient(clinic, conv, body, { sender: "staff", staffUserId });
}
