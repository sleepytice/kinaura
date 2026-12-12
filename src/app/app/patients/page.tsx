import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth";
import { Button, Card } from "@/components/ui";
import { displayPhone } from "@/lib/phone";
import { formatDateTime } from "@/lib/time";
import { config } from "@/lib/config";
import { matchPatient, syncNow } from "../actions";

export default async function PatientsPage() {
  const { clinic } = await requireStaff();
  const all = await db.select().from(schema.patients).where(eq(schema.patients.clinicId, clinic.id)).orderBy(asc(schema.patients.lastName));
  const provisional = all.filter((p) => p.provisional);
  const matched = all.filter((p) => !p.provisional);
  const lastSync = matched.reduce<Date | null>((d, p) => (p.lastSyncedAt && (!d || p.lastSyncedAt > d) ? p.lastSyncedAt : d), null);

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-medium">Patients</h1>
          <p className="mt-1 text-sm text-muted">
            A copy of your Nookal patient list{config.pmsMode === "mock" ? " (mock data)" : ""}, so Kina can recognise people by phone or email.
            {lastSync && ` Last synced ${formatDateTime(lastSync, clinic.timezone)}.`}
          </p>
        </div>
        <form action={syncNow}>
          <Button variant="ghost">Sync from Nookal now</Button>
        </form>
      </div>

      {provisional.length > 0 && (
        <Card className="mt-6 p-4">
          <h2 className="text-sm font-medium">Unmatched contacts</h2>
          <p className="text-xs text-muted">People who got in touch from a number or email that isn&apos;t in Nookal. Match them so Kina can use their history.</p>
          <div className="mt-3 divide-y divide-line">
            {provisional.map((p) => (
              <form key={p.id} action={matchPatient.bind(null, p.id)} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-48">{displayPhone(p.mobile) || p.email}</span>
                <select name="target" className="flex-1 rounded-xl border border-line px-3 py-2">
                  <option value="">Choose the Nookal patient…</option>
                  {matched.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.lastName}, {m.firstName} ({m.dob})
                    </option>
                  ))}
                </select>
                <Button variant="ghost">Match</Button>
              </form>
            ))}
          </div>
        </Card>
      )}

      <Card className="mt-6 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2">Name</th>
              <th className="px-4 py-2">Mobile</th>
              <th className="px-4 py-2">Email</th>
              <th className="px-4 py-2">DOB</th>
              <th className="px-4 py-2">Nookal ID</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {matched.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-2 font-medium">
                  {p.firstName} {p.lastName}
                </td>
                <td className="px-4 py-2">{displayPhone(p.mobile)}</td>
                <td className="px-4 py-2 text-muted">{p.email}</td>
                <td className="px-4 py-2 text-muted">{p.dob}</td>
                <td className="px-4 py-2 text-muted">{p.externalId}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
