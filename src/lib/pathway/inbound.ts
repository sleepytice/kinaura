import { and, desc, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { getKina, screenRedFlags, EMERGENCY_REPLY, URGENT_REPLY, EMPTY_FACTS } from "@/lib/kina";
import { KinaRefusalError } from "@/lib/kina/claude";
import { audit } from "@/lib/audit";
import type { Channel } from "@/lib/types";

type Clinic = typeof schema.clinics.$inferSelect;
import { resolveConversation, resolvePatient } from "./patients";
import { hoursContext, kinaContext, transcript } from "./context";
import { sendToPatient } from "./outbound";
import { acceptOffer, offerSlot } from "./booking";
import { latestPlan } from "./review";

export interface InboundMessage {
  clinicId: string;
  channel: Channel;
  phone?: string | null; // E.164
  email?: string | null;
  body: string;
  subject?: string;
  externalId?: string;
  meta?: Record<string, unknown>;
  /** Reception logged this on the patient's behalf (one-tap call log) */
  loggedByStaffId?: string;
}

const YES = /^\s*(y|yes|yep|yeah|yup|ok(ay)?|sure|book( it)?|please|sounds good)\b/i;
const NO = /^\s*(n|no|nope|nah|another|different|other)\b/i;

/**
 * The heart of Kinaura. Every patient message, from any channel, comes through here.
 * Order: store it -> red-flag screen (deterministic) -> route by case state -> Kina.
 */
export async function handleInbound(msg: InboundMessage) {
  const [clinic] = await db.select().from(schema.clinics).where(eq(schema.clinics.id, msg.clinicId));
  if (!clinic) throw new Error("Unknown clinic");
  const patient = await resolvePatient(clinic.id, { phone: msg.phone, email: msg.email });
  const conv = await resolveConversation(clinic.id, patient.id, { phone: msg.phone, email: msg.email }, msg.channel);

  const body = msg.subject && msg.channel === "email" ? `${msg.subject}\n\n${msg.body}` : msg.body;
  await db.insert(schema.messages).values({
    conversationId: conv.id,
    direction: "in",
    channel: msg.channel,
    sender: msg.loggedByStaffId ? "staff" : "patient",
    staffUserId: msg.loggedByStaffId,
    body,
    externalId: msg.externalId,
    meta: msg.meta,
  });
  await db.update(schema.conversations).set({ lastMessageAt: new Date() }).where(eq(schema.conversations.id, conv.id));

  const [open] = await db
    .select()
    .from(schema.cases)
    .where(and(eq(schema.cases.conversationId, conv.id), ne(schema.cases.status, "closed")))
    .orderBy(desc(schema.cases.createdAt))
    .limit(1);

  // 1. Safety floor: never depends on a model call.
  const rf = screenRedFlags(body);
  if (rf.flags.length) {
    const c =
      open ??
      (
        await db
          .insert(schema.cases)
          .values({ clinicId: clinic.id, patientId: patient.id, conversationId: conv.id, title: "Red flag: needs a call" })
          .returning()
      )[0];
    await db
      .update(schema.cases)
      .set({ status: "escalated", urgency: rf.emergency ? "emergency" : "urgent", redFlags: rf.flags, updatedAt: new Date() })
      .where(eq(schema.cases.id, c.id));
    await audit(clinic.id, "kina", "case.escalated", { type: "case", id: c.id }, { flags: rf.flags });
    await sendToPatient(clinic, conv, rf.emergency ? EMERGENCY_REPLY(clinic.brandName, teamNextFor(clinic)) : URGENT_REPLY(clinic.brandName, teamNextFor(clinic)), { sender: "kina" });
    return { caseId: c.id, action: "escalated" as const };
  }

  // 2. Route by where the case is.
  if (open) {
    switch (open.status) {
      case "escalated":
        await sendToPatient(clinic, conv, `Thanks, the ${clinic.brandName} team has your message and will be in touch ${teamNextFor(clinic)}.`, { sender: "kina" });
        return { caseId: open.id, action: "noted" as const };
      case "awaiting_review":
        await sendToPatient(clinic, conv, `Thanks, I've added that for your physio.`, { sender: "kina" });
        return { caseId: open.id, action: "noted" as const };
      case "plan_sent":
        if (open.offeredSlot && YES.test(body)) {
          await acceptOffer(clinic, open, conv);
          return { caseId: open.id, action: "booking" as const };
        }
        if (open.offeredSlot && NO.test(body)) {
          await offerSlot(clinic, open, conv, [`${open.offeredSlot.practitionerExternalId}|${open.offeredSlot.start}`]);
          return { caseId: open.id, action: "reoffered" as const };
        }
        break;
      case "monitoring":
      case "booked": {
        const [pending] = await db
          .select()
          .from(schema.checkIns)
          .where(and(eq(schema.checkIns.caseId, open.id), isNotNull(schema.checkIns.sentAt), isNull(schema.checkIns.respondedAt)))
          .limit(1);
        if (pending) {
          const plan = await latestPlan(open.id);
          const ctx = await kinaContext(clinic, patient);
          const r = await getKina().checkIn(ctx, plan?.content.title ?? open.title ?? "", body);
          await db.update(schema.checkIns).set({ response: r.response, respondedAt: new Date() }).where(eq(schema.checkIns.id, pending.id));
          const next = r.response === "same" || r.response === "worse" ? "needs_attention" : open.bookingExternalId ? "booked" : "closed";
          if (r.response !== "unclear") await db.update(schema.cases).set({ status: next, updatedAt: new Date() }).where(eq(schema.cases.id, open.id));
          await sendToPatient(clinic, conv, r.reply, { sender: "kina" });
          return { caseId: open.id, action: "checkin" as const, response: r.response };
        }
        break;
      }
      case "intake":
        return runIntake(clinic, patient, conv, open);
    }
    // Anything else on an active case goes to a person.
    await db.update(schema.cases).set({ status: "needs_attention", updatedAt: new Date() }).where(eq(schema.cases.id, open.id));
    await sendToPatient(clinic, conv, `Thanks, I've passed that on to the team and someone will get back to you.`, { sender: "kina" });
    return { caseId: open.id, action: "handed_to_staff" as const };
  }

  // 3. New flare-up.
  const [c] = await db
    .insert(schema.cases)
    .values({
      clinicId: clinic.id,
      patientId: patient.id,
      conversationId: conv.id,
      assignedPractitionerId: patient.primaryPractitionerId,
    })
    .returning();
  await audit(clinic.id, "kina", "case.opened", { type: "case", id: c.id }, { channel: msg.channel });
  return runIntake(clinic, patient, conv, c);
}

async function runIntake(
  clinic: typeof schema.clinics.$inferSelect,
  patient: typeof schema.patients.$inferSelect,
  conv: typeof schema.conversations.$inferSelect,
  c: typeof schema.cases.$inferSelect,
) {
  const kina = getKina();
  const ctx = await kinaContext(clinic, patient);
  const lines = await transcript(conv.id, new Date(c.createdAt.getTime() - 15 * 60000));
  let turn;
  try {
    turn = await kina.intakeTurn(ctx, lines, c.intake ?? EMPTY_FACTS);
  } catch (e) {
    // Kina unavailable or declined: a person picks it up. The patient is never left hanging.
    await db.update(schema.cases).set({ status: "needs_attention", updatedAt: new Date() }).where(eq(schema.cases.id, c.id));
    await audit(clinic.id, "kina", e instanceof KinaRefusalError ? "kina.refused" : "kina.error", { type: "case", id: c.id }, { error: String(e) });
    await sendToPatient(clinic, conv, (teamNextFor(clinic) === "today" ? `Thanks for your message. A member of the ${clinic.brandName} team will get back to you shortly.` : `Thanks for your message. A member of the ${clinic.brandName} team will get back to you ${teamNextFor(clinic)}.`), { sender: "kina" });
    return { caseId: c.id, action: "handed_to_staff" as const };
  }

  if (turn.redFlagConcern && (turn.urgency === "urgent" || turn.urgency === "emergency")) {
    await db
      .update(schema.cases)
      .set({ status: "escalated", urgency: turn.urgency, redFlags: [turn.redFlagConcern], intake: turn.facts, title: turn.title, updatedAt: new Date() })
      .where(eq(schema.cases.id, c.id));
    await audit(clinic.id, "kina", "case.escalated", { type: "case", id: c.id }, { concern: turn.redFlagConcern });
    await sendToPatient(clinic, conv, turn.urgency === "emergency" ? EMERGENCY_REPLY(clinic.brandName, ctx.teamNext) : URGENT_REPLY(clinic.brandName, ctx.teamNext), { sender: "kina" });
    return { caseId: c.id, action: "escalated" as const };
  }

  await db
    .update(schema.cases)
    .set({ intake: turn.facts, urgency: turn.urgency, title: turn.title, updatedAt: new Date() })
    .where(eq(schema.cases.id, c.id));
  await sendToPatient(clinic, conv, turn.reply, { sender: "kina" });

  if (!turn.intakeComplete) return { caseId: c.id, action: "asked" as const };

  // Enough to brief the physio.
  const all = await transcript(conv.id, new Date(c.createdAt.getTime() - 15 * 60000));
  try {
    const draft = await kina.draftPlan(ctx, all, turn.facts);
    let assigned = c.assignedPractitionerId;
    if (!assigned) {
      const [first] = await db.select().from(schema.practitioners).where(eq(schema.practitioners.clinicId, clinic.id)).limit(1);
      assigned = first?.id ?? null;
    }
    await db.insert(schema.plans).values({ caseId: c.id, version: 1, content: draft.plan });
    await db
      .update(schema.cases)
      .set({ status: "awaiting_review", report: draft.report, reviewWithinDays: draft.reviewWithinDays, assignedPractitionerId: assigned, updatedAt: new Date() })
      .where(eq(schema.cases.id, c.id));
    await audit(clinic.id, "kina", "plan.drafted", { type: "case", id: c.id });
    return { caseId: c.id, action: "briefed" as const };
  } catch (e) {
    await db.update(schema.cases).set({ status: "needs_attention", updatedAt: new Date() }).where(eq(schema.cases.id, c.id));
    await audit(clinic.id, "kina", "kina.error", { type: "case", id: c.id }, { error: String(e) });
    return { caseId: c.id, action: "handed_to_staff" as const };
  }
}

function teamNextFor(clinic: Clinic): string {
  return hoursContext(clinic).teamNext;
}
