/**
 * Seed a demo workspace: CPS (Clinical Physio Solutions) with made-up staff and patients.
 * Phone numbers are from ACMA's reserved fictitious ranges (0491 57x xxx, 02 5550 xxxx).
 * NO real patient data. Run: npm run db:seed  (add --reset to wipe first)
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db, schema } from "./index";
import { syncPatients } from "@/lib/pathway/patients";
import { addDays, zonedParts, zonedTime } from "@/lib/time";

const PASSWORD = process.env.SEED_PASSWORD ?? "kinaura-demo";

async function reset() {
  await db.execute(sql`TRUNCATE clinics, locations, practitioners, staff_users, patients, conversations, messages, cases, plans,
    review_messages, check_ins, audit_log, mock_pms_appointments, mock_pms_notes, mock_pms_patients RESTART IDENTITY CASCADE`);
}

export async function seed() {
  const existing = await db.select().from(schema.clinics);
  if (existing.length) {
    console.log("Already seeded. Use --reset to wipe and reseed.");
    return;
  }
  const tz = "Australia/Sydney";
  const [clinic] = await db
    .insert(schema.clinics)
    .values({
      slug: "cps",
      name: "Clinical Physio Solutions",
      brandName: "CPS Physio",
      brandPrimary: "#481e60",
      brandAccent: "#4aa49b",
      timezone: tz,
      smsNumber: "+61255501234",
      inboundEmail: "cps@in.kinaura.ai",
      replyFromEmail: "reception@example.com",
      checkInDays: 3,
    })
    .returning();

  const locs = await db
    .insert(schema.locations)
    .values(
      [
        ["Burwood", "L1"],
        ["Eastgardens", "L2"],
        ["Top Ryde", "L3"],
        ["Newington", "L4"],
      ].map(([name, externalId]) => ({ clinicId: clinic.id, name, externalId })),
    )
    .returning();

  const pracs = await db
    .insert(schema.practitioners)
    .values(
      [
        ["Alex Morgan", "P1", 0],
        ["Sophie Tran", "P2", 1],
        ["Ben Okafor", "P3", 2],
        ["Mia Russo", "P4", 3],
      ].map(([name, externalId, li]) => ({
        clinicId: clinic.id,
        name: name as string,
        externalId: externalId as string,
        defaultLocationId: locs[li as number].id,
      })),
    )
    .returning();

  const hash = await bcrypt.hash(PASSWORD, 10);
  await db.insert(schema.staffUsers).values([
    { clinicId: clinic.id, name: "Alex Morgan", email: "alex@demo.kinaura.ai", passwordHash: hash, role: "physio", practitionerId: pracs[0].id },
    { clinicId: clinic.id, name: "Sophie Tran", email: "sophie@demo.kinaura.ai", passwordHash: hash, role: "physio", practitionerId: pracs[1].id },
    { clinicId: clinic.id, name: "Jess Parker", email: "jess@demo.kinaura.ai", passwordHash: hash, role: "reception" },
    { clinicId: clinic.id, name: "Clinic Admin", email: "admin@demo.kinaura.ai", passwordHash: hash, role: "admin" },
  ]);

  // ---- Mock Nookal: patients, past visits, treatment notes ----
  const people: [string, string, string, string, string, string][] = [
    // first, last, dob, mobile, email, practitioner
    ["Emma", "Wilson", "1988-04-12", "+61491570006", "emma.wilson@example.com", "P1"],
    ["Liam", "Chen", "1979-09-30", "+61491570156", "liam.chen@example.com", "P1"],
    ["Priya", "Sharma", "1993-01-22", "+61491570157", "priya.sharma@example.com", "P2"],
    ["Noah", "Kelly", "1965-06-03", "+61491570158", "noah.kelly@example.com", "P3"],
    ["Olivia", "Nguyen", "2001-11-17", "+61491570159", "olivia.nguyen@example.com", "P4"],
    ["Jack", "Robinson", "1990-02-08", "+61491570110", "jack.robinson@example.com", "P1"],
    ["Ava", "Papadopoulos", "1972-12-25", "+61491570313", "ava.p@example.com", "P2"],
    ["William", "Singh", "1984-07-14", "+61491570737", "will.singh@example.com", "P3"],
  ];
  await db.insert(schema.mockPmsPatients).values(
    people.map(([firstName, lastName, dob, mobile, email, prac], i) => ({
      clinicId: clinic.id,
      externalId: String(10401 + i),
      data: { firstName, lastName, dob, mobile, email, primaryPractitionerExternalId: prac },
    })),
  );

  const today = zonedParts(new Date(), tz);
  const past = (daysAgo: number, hour: number) => {
    const d = addDays(zonedTime(today.y, today.m, today.d, hour, 0, tz), -daysAgo);
    return d;
  };
  const notes: [string, string, number, string][] = [
    ["10401", "P1", 42, "<p>R knee patellofemoral pain, runner (training for City2Surf). Pain 5/10 on stairs and after 5 km. Plan: load management, quads strengthening.</p><p>Exercises: wall sits 3x30s, step-downs 3x10, glute bridges 3x12. Reduce running to 3 km easy.</p>"],
    ["10401", "P1", 21, "<p>R knee much improved, 2/10 on stairs. Back to 6 km runs. Progressed step-downs to 15 cm box. Review in 4 weeks if needed.</p>"],
    ["10402", "P1", 30, "<p>Recurrent L lower back pain, desk worker. Flexion-sensitive. No neuro signs. Plan: walking program, cat-camel, McKenzie extensions, bird dogs.</p>"],
    ["10403", "P2", 14, "<p>L shoulder subacromial pain after starting reformer pilates. Painful arc 70-110. Plan: isometric ER/abduction, avoid overhead loading 2 weeks.</p>"],
  ];
  await db.insert(schema.mockPmsNotes).values(
    notes.map(([pid, prac, ago, html]) => ({ clinicId: clinic.id, patientExternalId: pid, practitionerExternalId: prac, date: past(ago, 10), html })),
  );
  await db.insert(schema.mockPmsAppointments).values(
    notes.map(([pid, prac, ago]) => ({
      clinicId: clinic.id,
      patientExternalId: pid,
      practitionerExternalId: prac,
      locationExternalId: locs[Number(prac.slice(1)) - 1].externalId!,
      start: past(ago, 10),
    })),
  );

  const r = await syncPatients(clinic.id);
  console.log(`Seeded CPS demo clinic. ${r.upserted} patients synced from ${r.adapter}.`);
  console.log(`Staff logins (password "${PASSWORD}"): alex@demo.kinaura.ai (physio), jess@demo.kinaura.ai (reception), admin@demo.kinaura.ai`);
}

if (process.argv[1]?.endsWith("seed.ts")) {
  (async () => {
    if (process.argv.includes("--reset")) await reset();
    await seed();
    process.exit(0);
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

export { reset };
