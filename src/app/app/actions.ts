"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth";
import { approveAndSend, askKinaToRevise, savePlanEdit, setCaseStatus, staffReply } from "@/lib/pathway/review";
import { handleInbound } from "@/lib/pathway/inbound";
import { mergeProvisional, syncPatients } from "@/lib/pathway/patients";
import { sendDueCheckIns } from "@/lib/pathway/checkins";
import { getPms, MockPmsAdapter } from "@/lib/adapters/pms";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { PlanContentSchema, type Channel } from "@/lib/types";
import { audit } from "@/lib/audit";
import { DEFAULT_HOURS, WEEKDAYS, parseDayHours } from "@/lib/hours";

export async function reviseWithKina(caseId: string, instruction: string) {
  const { user, clinic } = await requireStaff();
  if (!instruction.trim()) return { error: "Tell Kina what to change." };
  try {
    const r = await askKinaToRevise(clinic.id, caseId, user.id, instruction.trim());
    revalidatePath(`/app/cases/${caseId}`);
    return { reply: r.reply };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Kina couldn't do that" };
  }
}

export async function savePlan(caseId: string, content: unknown) {
  const { user, clinic } = await requireStaff();
  const parsed = PlanContentSchema.safeParse(content);
  if (!parsed.success) return { error: "Plan is incomplete." };
  await savePlanEdit(clinic.id, caseId, user.id, parsed.data);
  revalidatePath(`/app/cases/${caseId}`);
  return { ok: true };
}

export async function approvePlan(caseId: string) {
  const { user, clinic } = await requireStaff();
  if (user.role === "reception") return { error: "Only a physio can approve a plan." };
  try {
    await approveAndSend(clinic.id, caseId, user.id);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't approve" };
  }
  revalidatePath(`/app/cases/${caseId}`);
  revalidatePath("/app");
  return { ok: true };
}

export async function changeStatus(caseId: string, status: "closed" | "booked" | "plan_sent" | "awaiting_review" | "intake") {
  const { user, clinic } = await requireStaff();
  await setCaseStatus(clinic.id, caseId, user.id, status);
  revalidatePath(`/app/cases/${caseId}`);
  revalidatePath("/app");
}

export async function replyToPatient(caseId: string, body: string) {
  const { user, clinic } = await requireStaff();
  if (!body.trim()) return;
  await staffReply(clinic.id, caseId, user.id, body.trim());
  revalidatePath(`/app/cases/${caseId}`);
}

export async function assignPractitioner(caseId: string, practitionerId: string) {
  const { user, clinic } = await requireStaff();
  await db
    .update(schema.cases)
    .set({ assignedPractitionerId: practitionerId || null })
    .where(and(eq(schema.cases.id, caseId), eq(schema.cases.clinicId, clinic.id)));
  await audit(clinic.id, user.id, "case.assigned", { type: "case", id: caseId }, { practitionerId });
  revalidatePath(`/app/cases/${caseId}`);
}

export async function syncNow() {
  const { user, clinic } = await requireStaff();
  const r = await syncPatients(clinic.id);
  await audit(clinic.id, user.id, "pms.sync", undefined, r);
  revalidatePath("/app/patients");
}

export async function matchPatient(provisionalId: string, form: FormData) {
  const { clinic } = await requireStaff();
  const target = String(form.get("target") ?? "");
  if (target) await mergeProvisional(clinic.id, provisionalId, target);
  revalidatePath("/app/patients");
}

/** Reception: one tap to log a call; Kina follows up by text. */
export async function logCall(_prev: { ok?: string; error?: string } | null, form: FormData) {
  const { user, clinic } = await requireStaff();
  const phone = normalizePhone(String(form.get("phone") ?? ""));
  const note = String(form.get("note") ?? "").trim();
  if (!phone) return { error: "Add the patient's mobile number." };
  if (!note) return { error: "Add a quick note of what they said." };
  const r = await handleInbound({ clinicId: clinic.id, channel: "note", phone, body: `Reception call note: ${note}`, loggedByStaffId: user.id });
  revalidatePath("/app");
  redirect(`/app/cases/${r.caseId}`);
}

/** Simulator: pretend to be a patient on any channel. */
export async function simulateInbound(form: FormData) {
  const { clinic } = await requireStaff();
  const channel = String(form.get("channel") ?? "sms") as Channel;
  const body = String(form.get("body") ?? "").trim();
  const contact = String(form.get("contact") ?? "");
  if (!body) return;
  const isEmail = channel === "email";
  await handleInbound({
    clinicId: clinic.id,
    channel,
    phone: isEmail ? null : normalizePhone(contact),
    email: isEmail ? normalizeEmail(contact) : null,
    body,
    subject: isEmail ? "Flare-up" : undefined,
    meta: { simulated: true },
  });
  revalidatePath("/app/simulator");
}

export async function runCheckInsNow() {
  const { clinic } = await requireStaff();
  // Demo shortcut: make every pending check-in due now, then send.
  const rows = await db
    .select({ id: schema.checkIns.id })
    .from(schema.checkIns)
    .innerJoin(schema.cases, eq(schema.checkIns.caseId, schema.cases.id))
    .where(eq(schema.cases.clinicId, clinic.id));
  for (const r of rows) await db.update(schema.checkIns).set({ dueAt: new Date(Date.now() - 1000) }).where(eq(schema.checkIns.id, r.id));
  const noon = new Date();
  await sendDueCheckIns(withinSendingHours(noon, clinic.timezone));
  revalidatePath("/app/simulator");
}

function withinSendingHours(d: Date, tz: string) {
  const hour = Number(new Intl.DateTimeFormat("en-AU", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(d));
  return hour >= 9 && hour < 19 ? d : new Date(d.getTime() + ((12 - hour + 24) % 24) * 3600000);
}

/** Demo: someone else books the slot Kina just offered (Nookal can't hold slots). */
export async function takeOfferedSlot(caseId: string) {
  const { clinic } = await requireStaff();
  const [c] = await db.select().from(schema.cases).where(and(eq(schema.cases.id, caseId), eq(schema.cases.clinicId, clinic.id)));
  const pms = await getPms(clinic.id);
  if (c?.offeredSlot && pms instanceof MockPmsAdapter) await pms.takeSlot(c.offeredSlot);
  revalidatePath("/app/simulator");
}

export async function updateClinic(form: FormData) {
  const { user, clinic } = await requireStaff();
  if (user.role !== "admin") return;
  const s = (k: string) => String(form.get(k) ?? "").trim();
  const openingHours = { ...(clinic.openingHours ?? DEFAULT_HOURS) };
  for (const d of WEEKDAYS) {
    const parsed = parseDayHours(s(`hours_${d}`));
    if (parsed !== undefined) openingHours[d] = parsed; // unreadable input keeps the old value
  }
  await db
    .update(schema.clinics)
    .set({
      brandName: s("brandName") || clinic.brandName,
      brandPrimary: s("brandPrimary") || clinic.brandPrimary,
      brandAccent: s("brandAccent") || clinic.brandAccent,
      logoUrl: s("logoUrl") || null,
      smsNumber: normalizePhone(s("smsNumber")),
      replyFromEmail: s("replyFromEmail") || null,
      checkInDays: Math.max(1, Math.min(14, Number(s("checkInDays")) || 3)),
      openingHours,
    })
    .where(eq(schema.clinics.id, clinic.id));
  await audit(clinic.id, user.id, "clinic.updated");
  revalidatePath("/app/settings");
}
