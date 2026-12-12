import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth";
import { Card, StatusPill, UrgencyDot, CHANNEL_LABEL } from "@/components/ui";
import { formatDateTime } from "@/lib/time";
import { displayPhone } from "@/lib/phone";
import { AutoRefresh } from "./auto-refresh";

const GROUPS = [
  { title: "Needs you now", statuses: ["escalated", "needs_attention"] as const, empty: "Nothing urgent." },
  { title: "Ready to approve", statuses: ["awaiting_review"] as const, empty: "No plans waiting. Kina will brief you when one's ready." },
  { title: "Kina is talking to", statuses: ["intake"] as const, empty: "No conversations in progress." },
  { title: "Plans out", statuses: ["plan_sent", "booked", "monitoring"] as const, empty: "No active plans." },
];

export default async function Briefings() {
  const { user, clinic } = await requireStaff();
  const rows = await db
    .select({ c: schema.cases, p: schema.patients, conv: schema.conversations, prac: schema.practitioners })
    .from(schema.cases)
    .innerJoin(schema.patients, eq(schema.cases.patientId, schema.patients.id))
    .innerJoin(schema.conversations, eq(schema.cases.conversationId, schema.conversations.id))
    .leftJoin(schema.practitioners, eq(schema.cases.assignedPractitionerId, schema.practitioners.id))
    .where(and(eq(schema.cases.clinicId, clinic.id), inArray(schema.cases.status, GROUPS.flatMap((g) => [...g.statuses]))))
    .orderBy(desc(schema.cases.updatedAt));

  return (
    <div className="mx-auto max-w-5xl">
      <AutoRefresh ms={8000} />
      <h1 className="text-2xl font-medium">Good {greeting(clinic.timezone)}, {user.name.split(" ")[0]}</h1>
      <p className="mt-1 text-sm text-muted">Kina handles the back-and-forth. You only see what needs a physio.</p>
      <div className="mt-8 space-y-8">
        {GROUPS.map((g) => {
          const items = rows.filter((r) => (g.statuses as readonly string[]).includes(r.c.status));
          return (
            <section key={g.title}>
              <h2 className="mb-3 text-sm font-medium uppercase tracking-wide text-muted">
                {g.title} <span className="text-ink">{items.length || ""}</span>
              </h2>
              {items.length === 0 ? (
                <p className="text-sm text-muted">{g.empty}</p>
              ) : (
                <div className="grid gap-3">
                  {items.map(({ c, p, conv, prac }) => (
                    <Link key={c.id} href={`/app/cases/${c.id}`}>
                      <Card className="flex items-center gap-4 p-4 transition hover:border-ink">
                        <UrgencyDot urgency={c.urgency} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium">
                              {p.firstName ? `${p.firstName} ${p.lastName ?? ""}` : displayPhone(p.mobile) || p.email}
                            </span>
                            {p.provisional && <span className="rounded bg-stone-100 px-1.5 text-xs text-muted">not matched</span>}
                            <StatusPill status={c.status} />
                          </div>
                          <div className="truncate text-sm text-muted">
                            {c.redFlags?.length ? <span className="text-red-700">{c.redFlags.join("; ")}</span> : c.title ?? "New message"}
                          </div>
                        </div>
                        <div className="text-right text-xs text-muted">
                          <div>{formatDateTime(c.updatedAt, clinic.timezone)}</div>
                          <div>
                            {CHANNEL_LABEL[conv.preferredChannel]}
                            {prac ? ` · ${prac.name}` : ""}
                          </div>
                        </div>
                      </Card>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-AU", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}
