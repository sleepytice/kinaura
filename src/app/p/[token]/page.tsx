import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { displayPhone } from "@/lib/phone";
import { formatSlot } from "@/lib/time";
import { Bloom } from "@/components/bloom";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** The patient's plan. Clinic-branded, no login: the unguessable link is the key. Shows no clinical history. */
export default async function PatientPlan({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [row] = await db
    .select({ plan: schema.plans, c: schema.cases, clinic: schema.clinics, patient: schema.patients })
    .from(schema.plans)
    .innerJoin(schema.cases, eq(schema.plans.caseId, schema.cases.id))
    .innerJoin(schema.clinics, eq(schema.cases.clinicId, schema.clinics.id))
    .innerJoin(schema.patients, eq(schema.cases.patientId, schema.patients.id))
    .where(eq(schema.plans.publicToken, token));
  if (!row || !row.plan.approvedAt) notFound();
  const { plan, c, clinic, patient } = row;
  const content = plan.content;
  const [approver] = plan.approvedByStaffId
    ? await db.select().from(schema.staffUsers).where(eq(schema.staffUsers.id, plan.approvedByStaffId))
    : [];
  const brand = clinic.brandPrimary;
  const accent = clinic.brandAccent;

  return (
    <div className="min-h-screen bg-white font-clinic text-[#2b2b2b]">
      <header className="px-5 py-4 text-white" style={{ background: brand }}>
        {clinic.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={clinic.logoUrl} alt={clinic.brandName} className="h-8" />
        ) : (
          <div className="text-lg font-bold">{clinic.brandName}</div>
        )}
      </header>
      <main className="mx-auto max-w-xl px-5 pb-16 pt-6">
        <p className="text-sm text-stone-500">{patient.firstName ? `For ${patient.firstName}` : "Your plan"}</p>
        <h1 className="mt-1 text-2xl font-bold" style={{ color: brand }}>
          {content.title}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed">{content.summary}</p>
        {approver && <p className="mt-2 text-sm text-stone-500">Checked by {approver.name}, your physio.</p>}

        <Section title="Do now" items={content.doNow} brand={brand} accent={accent} />
        <Section title="Ease off" items={content.avoid} brand={brand} accent={accent} />

        {content.exercises.length > 0 && (
          <section className="mt-6">
            <h2 className="text-sm font-bold italic uppercase tracking-wide" style={{ color: brand }}>
              Your exercises
            </h2>
            <div className="mt-2 space-y-3">
              {content.exercises.map((e, i) => (
                <div key={i} className="rounded-2xl border p-4" style={{ borderColor: accent + "55" }}>
                  <div className="font-semibold">{e.name}</div>
                  <div className="text-sm font-medium" style={{ color: accent }}>
                    {e.dosage}
                  </div>
                  <p className="mt-1 text-sm text-stone-600">{e.instructions}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="mt-6 rounded-2xl bg-red-50 p-4">
          <h2 className="text-sm font-bold uppercase tracking-wide text-red-800">Call us if</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px]">
            {content.seekHelpIf.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
          <p className="mt-3 text-sm">
            {clinic.smsNumber && <>Text or call {displayPhone(clinic.smsNumber)}. </>}In an emergency, call <b>000</b>.
          </p>
        </section>

        <section className="mt-6">
          <h2 className="text-sm font-bold italic uppercase tracking-wide" style={{ color: brand }}>
            What happens next
          </h2>
          <p className="mt-2 text-[15px]">{content.followUp}</p>
          {c.bookingExternalId && c.offeredSlot && (
            <p className="mt-2 rounded-xl p-3 text-[15px] text-white" style={{ background: accent }}>
              Booked: {formatSlot(c.offeredSlot.start, clinic.timezone)} with {c.offeredSlot.practitionerName}, {c.offeredSlot.locationName}
            </p>
          )}
        </section>

        <footer className="mt-12 flex items-center justify-center gap-1.5 text-xs text-stone-400">
          Powered by <Bloom size={14} /> kinaura
        </footer>
      </main>
    </div>
  );
}

function Section({ title, items, brand, accent }: { title: string; items: string[]; brand: string; accent: string }) {
  if (!items.length) return null;
  return (
    <section className="mt-6">
      <h2 className="text-sm font-bold italic uppercase tracking-wide" style={{ color: brand }}>
        {title}
      </h2>
      <ul className="mt-2 space-y-2">
        {items.map((x, i) => (
          <li key={i} className="flex gap-2 text-[15px] leading-snug">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: accent }} />
            {x}
          </li>
        ))}
      </ul>
    </section>
  );
}
