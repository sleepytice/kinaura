import { beforeEach, describe, expect, it } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db, schema } from "@/db";
import { reset, seed } from "@/db/seed";
import { handleInbound } from "@/lib/pathway/inbound";
import { approveAndSend, askKinaToRevise, latestPlan } from "@/lib/pathway/review";
import { sendDueCheckIns } from "@/lib/pathway/checkins";
import { MockPmsAdapter } from "@/lib/adapters/pms";
import { pmsContext } from "@/lib/adapters/pms";
import { screenRedFlags } from "@/lib/kina";
import { normalizePhone } from "@/lib/phone";

const EMMA = "+61491570006";
let clinicId: string;

async function outbound(caseId: string) {
  const [c] = await db.select().from(schema.cases).where(eq(schema.cases.id, caseId));
  return db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.conversationId, c.conversationId), eq(schema.messages.direction, "out")))
    .orderBy(asc(schema.messages.createdAt));
}
async function getCase(id: string) {
  return (await db.select().from(schema.cases).where(eq(schema.cases.id, id)))[0];
}
async function alex() {
  return (await db.select().from(schema.staffUsers).where(eq(schema.staffUsers.email, "alex@demo.kinaura.ai")))[0];
}
const text = (body: string, phone = EMMA) => handleInbound({ clinicId, channel: "sms", phone, body });

async function runIntakeToBriefing() {
  await text("Hi, my right knee is playing up again after a long run on the weekend");
  await text("Started 2 days ago, about 6/10");
  await text("Can't do stairs without it hurting");
  return text("No, none of that");
}

beforeEach(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await reset();
  await seed();
  clinicId = (await db.select().from(schema.clinics))[0].id;
});

describe("phone + red flags", () => {
  it("normalises AU numbers", () => {
    expect(normalizePhone("0491 570 006")).toBe(EMMA);
    expect(normalizePhone("whatsapp:+61491570006")).toBe(EMMA);
  });
  it("flags cauda equina signs as emergency", () => {
    const r = screenRedFlags("my back is bad and I can't control my bladder");
    expect(r.emergency).toBe(true);
    expect(screenRedFlags("my knee hurts on stairs").flags).toHaveLength(0);
  });
});

describe("flare-up pathway (mock Kina, mock Nookal)", () => {
  it("matches a known patient, asks only what's missing, then briefs the physio", async () => {
    const first = await text("Hi, my right knee is playing up again after a long run on the weekend");
    const c1 = await getCase(first.caseId);
    const [patient] = await db.select().from(schema.patients).where(eq(schema.patients.id, c1.patientId));
    expect(patient.firstName).toBe("Emma");
    expect(c1.intake?.bodyArea).toBe("right knee");
    const msgs = await outbound(first.caseId);
    expect(msgs[0].body).toMatch(/AI assistant/);
    expect(msgs[0].body).toMatch(/out of 10/);

    await text("Started 2 days ago, about 6/10");
    await text("Can't do stairs without it hurting");
    const last = await text("No, none of that");
    expect(last.action).toBe("briefed");
    const c = await getCase(last.caseId);
    expect(c.status).toBe("awaiting_review");
    expect(c.report).toMatch(/Last note/);
    const plan = await latestPlan(c.id);
    expect(plan?.content.exercises.length).toBeGreaterThan(0);
  });

  it("physio revises, approves; plan link sent, note written to PMS, slot offered, YES books it", async () => {
    const r = await runIntakeToBriefing();
    const staff = await alex();
    await askKinaToRevise(clinicId, r.caseId, staff.id, "add wall sits");
    expect((await latestPlan(r.caseId))?.version).toBe(2);

    await approveAndSend(clinicId, r.caseId, staff.id);
    const c = await getCase(r.caseId);
    expect(c.status).toBe("plan_sent");
    expect(c.offeredSlot).toBeTruthy();
    const out = await outbound(r.caseId);
    expect(out.some((m) => m.body.includes("http://test.local/p/"))).toBe(true);
    expect(out.at(-1)!.body).toMatch(/Reply YES/);
    const notes = await db.select().from(schema.mockPmsNotes).where(eq(schema.mockPmsNotes.source, "kinaura"));
    expect(notes).toHaveLength(1);
    expect(notes[0].html).toMatch(/Wall sits/i);

    const booked = await text("Yes please");
    expect(booked.action).toBe("booking");
    const after = await getCase(r.caseId);
    expect(after.status).toBe("booked");
    expect(after.bookingExternalId).toBeTruthy();
    expect((await outbound(r.caseId)).at(-1)!.body).toMatch(/You're booked/);
  });

  it("re-checks the slot on YES and offers another if it was taken", async () => {
    const r = await runIntakeToBriefing();
    await approveAndSend(clinicId, r.caseId, (await alex()).id);
    const c = await getCase(r.caseId);
    const pms = new MockPmsAdapter(await pmsContext(clinicId));
    await pms.takeSlot(c.offeredSlot!);
    await text("YES");
    const after = await getCase(r.caseId);
    expect(after.status).toBe("plan_sent");
    expect(after.offeredSlot!.start).not.toBe(c.offeredSlot!.start);
    const out = await outbound(r.caseId);
    expect(out.map((m) => m.body).join("\n")).toMatch(/someone just took that time/);
  });

  it("escalates red flags without calling Kina", async () => {
    const r = await text("My back is killing me and I've got numbness between my legs and can't pee properly");
    expect(r.action).toBe("escalated");
    const c = await getCase(r.caseId);
    expect(c.status).toBe("escalated");
    expect(c.urgency).toBe("emergency");
    expect((await outbound(r.caseId))[0].body).toMatch(/000/);
  });

  it("sends the day-3 check-in and routes 'worse' to the physio", async () => {
    const r = await runIntakeToBriefing();
    await approveAndSend(clinicId, r.caseId, (await alex()).id);
    await db.update(schema.checkIns).set({ dueAt: new Date(Date.now() - 1000) });
    // 11am Sydney time
    const res = await sendDueCheckIns(new Date("2026-12-15T00:00:00Z"));
    expect(res.sent).toBe(1);
    expect((await getCase(r.caseId)).status).toBe("monitoring");
    const reply = await text("Honestly a bit worse");
    expect(reply).toMatchObject({ action: "checkin", response: "worse" });
    expect((await getCase(r.caseId)).status).toBe("needs_attention");
  });

  it("creates a provisional patient for unknown numbers and asks who they are", async () => {
    const r = await text("hi my shoulder is sore", "+61491579212");
    const c = await getCase(r.caseId);
    const [p] = await db.select().from(schema.patients).where(eq(schema.patients.id, c.patientId));
    expect(p.provisional).toBe(true);
    expect((await outbound(r.caseId))[0].body).toMatch(/full name and date of birth/);
  });
});
