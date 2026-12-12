import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth";
import { latestPlan } from "@/lib/pathway/review";
import { Card, StatusPill, UrgencyDot, CHANNEL_LABEL } from "@/components/ui";
import { Markdown } from "@/components/markdown";
import { formatDateTime, formatSlot } from "@/lib/time";
import { displayPhone } from "@/lib/phone";
import { config } from "@/lib/config";
import { AutoRefresh } from "../../auto-refresh";
import { PlanPanel } from "./plan-panel";
import { ReplyBox, StatusActions, AssignSelect } from "./controls";

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, clinic } = await requireStaff();
  const [row] = await db
    .select({ c: schema.cases, p: schema.patients })
    .from(schema.cases)
    .innerJoin(schema.patients, eq(schema.cases.patientId, schema.patients.id))
    .where(and(eq(schema.cases.id, id), eq(schema.cases.clinicId, clinic.id)));
  if (!row) notFound();
  const { c, p } = row;
  const [msgs, plan, chat, pracs, checkIns] = await Promise.all([
    db.select().from(schema.messages).where(eq(schema.messages.conversationId, c.conversationId)).orderBy(asc(schema.messages.createdAt)),
    latestPlan(c.id),
    db.select().from(schema.reviewMessages).where(eq(schema.reviewMessages.caseId, c.id)).orderBy(asc(schema.reviewMessages.createdAt)),
    db.select().from(schema.practitioners).where(eq(schema.practitioners.clinicId, clinic.id)),
    db.select().from(schema.checkIns).where(eq(schema.checkIns.caseId, c.id)),
  ]);
  const name = p.firstName ? `${p.firstName} ${p.lastName ?? ""}` : displayPhone(p.mobile) || p.email || "Unknown";
  const f = c.intake;

  return (
    <div className="mx-auto max-w-7xl">
      <AutoRefresh ms={6000} />
      <Link href="/app" className="text-sm text-muted hover:text-ink">
        ← Briefings
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <UrgencyDot urgency={c.urgency} />
        <h1 className="text-2xl font-medium">{name}</h1>
        <StatusPill status={c.status} />
        <span className="text-muted">{c.title}</span>
        <div className="ml-auto flex items-center gap-2">
          <AssignSelect caseId={c.id} value={c.assignedPractitionerId ?? ""} options={pracs.map((x) => ({ id: x.id, name: x.name }))} />
          <StatusActions caseId={c.id} status={c.status} />
        </div>
      </div>
      <div className="mt-1 text-sm text-muted">
        {displayPhone(p.mobile)} {p.email && `· ${p.email}`} {p.dob && `· DOB ${p.dob}`}{" "}
        {p.externalId ? `· Nookal #${p.externalId}` : <span className="text-amber-800">· Not matched to Nookal yet (Patients page)</span>}
      </div>

      {c.redFlags?.length ? (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <b>Red flag:</b> {c.redFlags.join("; ")}. Kina has told the patient to call 000 if it&apos;s an emergency and that the clinic will contact them.
          Call them, then close or reopen the case.
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-medium text-muted">Conversation</h2>
            <div className="space-y-2">
              {msgs.map((m) => (
                <div key={m.id} className={`flex ${m.direction === "out" ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                      m.direction === "out" ? (m.sender === "staff" ? "bg-sage/25" : "bg-ink text-white") : "bg-stone-100"
                    }`}
                  >
                    <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}</div>
                    <div className={`mt-1 text-[11px] ${m.direction === "out" && m.sender !== "staff" ? "text-white/50" : "text-muted"}`}>
                      {m.sender === "kina" ? "Kina" : m.sender === "staff" ? "Staff" : "Patient"} · {CHANNEL_LABEL[m.channel]} ·{" "}
                      {formatDateTime(m.createdAt, clinic.timezone)}
                      {m.deliveryStatus?.startsWith("failed") && <span className="text-red-400"> · {m.deliveryStatus}</span>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <ReplyBox caseId={c.id} />
          </Card>

          {f && (
            <Card className="p-4 text-sm">
              <h2 className="mb-2 text-sm font-medium text-muted">What Kina found out</h2>
              <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1">
                {(
                  [
                    ["Area", f.bodyArea],
                    ["Started", f.onset],
                    ["Trigger", f.mechanism],
                    ["Pain", f.painScore != null ? `${f.painScore}/10` : null],
                    ["Limits", f.functionalImpact],
                    ["Aggravating", f.aggravating],
                    ["Easing", f.easing],
                    ["Safety screen", f.safetyScreenDone ? f.safetyScreenAnswer ?? "answered" : "not yet"],
                  ] as const
                )
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted">{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
              </dl>
            </Card>
          )}

          {(c.offeredSlot || c.bookingExternalId || checkIns.length > 0) && (
            <Card className="p-4 text-sm">
              <h2 className="mb-2 text-sm font-medium text-muted">Booking and follow-up</h2>
              {c.offeredSlot && (
                <p>
                  {c.bookingExternalId ? "Booked" : "Offered"}: {formatSlot(c.offeredSlot.start, clinic.timezone)} with {c.offeredSlot.practitionerName} at{" "}
                  {c.offeredSlot.locationName}
                  {c.bookingExternalId && ` (Nookal appt ${c.bookingExternalId.slice(0, 8)})`}
                </p>
              )}
              {checkIns.map((ci) => (
                <p key={ci.id}>
                  Check-in {ci.sentAt ? `sent ${formatDateTime(ci.sentAt, clinic.timezone)}` : `due ${formatDateTime(ci.dueAt, clinic.timezone)}`}
                  {ci.response && ` · patient says: ${ci.response}`}
                </p>
              ))}
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {c.report && (
            <Card className="p-4">
              <h2 className="mb-1 text-sm font-medium text-muted">Kina&apos;s briefing</h2>
              <Markdown text={c.report} />
            </Card>
          )}
          {plan ? (
            <PlanPanel
              caseId={c.id}
              plan={plan.content}
              version={plan.version}
              approved={!!plan.approvedAt}
              approvedAt={plan.approvedAt ? formatDateTime(plan.approvedAt, clinic.timezone) : null}
              publicUrl={plan.publicToken ? `${config.appUrl}/p/${plan.publicToken}` : null}
              canApprove={user.role !== "reception"}
              chat={chat.map((m) => ({ id: m.id, role: m.role, body: m.body }))}
            />
          ) : (
            <Card className="p-6 text-sm text-muted">
              {c.status === "intake"
                ? "Kina is still talking with the patient. You'll get a briefing and a draft plan as soon as there's enough to go on."
                : "No plan for this case."}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
