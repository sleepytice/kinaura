/**
 * Smoke-test the live Nookal adapter with a real clinic key, read-only.
 * Usage: NOOKAL_API_KEY=... npm run nookal:check
 * Prints how many patients come back and whether key fields mapped. Never prints patient details.
 */
import "dotenv/config";
import { NookalAdapter } from "@/lib/adapters/pms/nookal";

async function main() {
  const pms = new NookalAdapter({ clinicId: "check", timezone: "Australia/Sydney", practitioners: [] });
  const patients = await pms.listPatients(new Date(Date.now() - 30 * 86400000));
  const pct = (f: (p: (typeof patients)[number]) => unknown) =>
    patients.length ? Math.round((100 * patients.filter((p) => !!f(p)).length) / patients.length) + "%" : "n/a";
  console.log(`getPatients (modified last 30 days): ${patients.length}`);
  console.log(`  mapped: id ${pct((p) => p.externalId && p.externalId !== "undefined")}, first name ${pct((p) => p.firstName)}, mobile ${pct((p) => p.mobile)}, email ${pct((p) => p.email)}, dob ${pct((p) => p.dob)}`);
  if (patients[0]) {
    const h = await pms.getHistory(patients[0].externalId);
    console.log(`getHistory(first patient): ${h.appointments.length} appointments, ${h.treatmentNotes.length} notes, ${h.cases.length} cases`);
  }
  console.log("If any mapping shows 0%, check the raw field names in src/lib/adapters/pms/nookal.ts.");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
