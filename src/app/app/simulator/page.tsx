import Link from "next/link";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth";
import { Button, Card, StatusPill, inputCls, CHANNEL_LABEL } from "@/components/ui";
import { config } from "@/lib/config";
import { displayPhone, normalizeEmail, normalizePhone } from "@/lib/phone";
import { formatDateTime } from "@/lib/time";
import { AutoRefresh } from "../auto-refresh";
import { runCheckInsNow, simulateInbound, takeOfferedSlot } from "../actions";

export default async function Simulator({ searchParams }: { searchParams: Promise<{ contact?: string; channel?: string }> }) {
  const sp = await searchParams;
  const { clinic } = await requireStaff();
  const patients = await db.select().from(schema.patients).where(and(eq(schema.patients.clinicId, clinic.id), eq(schema.patients.provisional, false))).orderBy(asc(schema.patients.firstName));
  const channel = sp.channel ?? "sms";
  const contact = sp.contact ?? (channel === "email" ? patients[0]?.email : patients[0]?.mobile) ?? "";
  const phone = normalizePhone(contact);
  const email = normalizeEmail(contact);

  const [conv] = await db
    .select()
    .from(schema.conversations)
    .where(
      and(
        eq(schema.conversations.clinicId, clinic.id),
        channel === "email" ? eq(schema.conversations.contactEmail, email ?? "") : eq(schema.conversations.contactPhone, phone ?? ""),
      ),
    )
    .orderBy(desc(schema.conversations.lastMessageAt))
    .limit(1);
  const msgs = conv
    ? await db.select().from(schema.messages).where(eq(schema.messages.conversationId, conv.id)).orderBy(asc(schema.messages.createdAt))
    : [];
  const [openCase] = conv
    ? await db.select().from(schema.cases).where(and(eq(schema.cases.conversationId, conv.id), ne(schema.cases.status, "closed"))).orderBy(desc(schema.cases.createdAt)).limit(1)
    : [];
  const live = config.messagingMode === "live" || config.emailMode === "live";

  return (
    <div className="mx-auto max-w-6xl">
      <AutoRefresh ms={4000} />
      <h1 className="text-2xl font-medium">Simulator</h1>
      <p className="mt-1 text-sm text-muted">
        Be the patient. Send a text, WhatsApp, email or call transcript as if it came from their phone, and watch Kina and the physio screens react.
      </p>
      {live && (
        <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">
          Live messaging is on: Kina&apos;s replies here will really be sent to the number or email you pick.
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[18rem_1fr_22rem]">
        <Card className="p-3">
          <div className="mb-2 px-1 text-xs uppercase tracking-wide text-muted">Patient</div>
          {patients.map((p) => {
            const c = channel === "email" ? p.email : p.mobile;
            return (
              <Link
                key={p.id}
                href={`/app/simulator?channel=${channel}&contact=${encodeURIComponent(c ?? "")}`}
                className={`block rounded-lg px-2 py-1.5 text-sm ${c === (channel === "email" ? email : phone) ? "bg-paper font-medium" : "hover:bg-paper"}`}
              >
                {p.firstName} {p.lastName}
                <div className="text-xs text-muted">{channel === "email" ? p.email : displayPhone(p.mobile)}</div>
              </Link>
            );
          })}
          <Link href={`/app/simulator?channel=sms&contact=%2B61491579212`} className="mt-2 block rounded-lg px-2 py-1.5 text-sm hover:bg-paper">
            Unknown number
            <div className="text-xs text-muted">0491 579 212</div>
          </Link>
        </Card>

        <div className="mx-auto w-full max-w-sm">
          <div className="rounded-[2.2rem] border-8 border-ink bg-white shadow-xl">
            <div className="border-b border-line px-4 py-3 text-center text-sm font-medium" style={{ color: clinic.brandPrimary }}>
              {clinic.brandName}
              <div className="text-xs font-normal text-muted">{CHANNEL_LABEL[channel]}</div>
            </div>
            <div className="flex h-[28rem] flex-col-reverse overflow-y-auto p-3">
              <div className="space-y-2">
              {msgs.length === 0 && <p className="mt-20 text-center text-sm text-muted">No messages yet. Say something below.</p>}
              {msgs.map((m) => (
                <div key={m.id} className={`flex ${m.direction === "in" ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[85%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl px-3 py-2 text-sm ${m.direction === "in" ? "bg-sky-500 text-white" : "bg-stone-100"}`}
                  >
                    {m.body}
                    <div className={`mt-0.5 text-[10px] ${m.direction === "in" ? "text-white/70" : "text-muted"}`}>
                      {CHANNEL_LABEL[m.channel]} · {formatDateTime(m.createdAt, clinic.timezone)}
                    </div>
                  </div>
                </div>
              ))}
              </div>
            </div>
            <form action={simulateInbound} className="border-t border-line p-3">
              <input type="hidden" name="contact" value={contact} />
              <input type="hidden" name="channel" value={channel} />
              <textarea
                name="body"
                rows={channel === "voice" ? 4 : 2}
                placeholder={channel === "voice" ? "Paste what the patient said on the call…" : "Type as the patient…"}
                className={inputCls}
              />
              <Button className="mt-2 w-full">Send as patient</Button>
            </form>
          </div>
        </div>

        <div className="space-y-4">
          <Card className="p-4 text-sm">
            <div className="mb-2 text-xs uppercase tracking-wide text-muted">Channel</div>
            <div className="flex flex-wrap gap-2">
              {["sms", "whatsapp", "email", "voice"].map((ch) => {
                const p = patients.find((x) => x.mobile === phone || x.email === email);
                const c = ch === "email" ? p?.email ?? "" : p?.mobile ?? phone ?? "";
                return (
                  <Link
                    key={ch}
                    href={`/app/simulator?channel=${ch}&contact=${encodeURIComponent(c)}`}
                    className={`rounded-full px-3 py-1 ${ch === channel ? "bg-ink text-white" : "border border-line"}`}
                  >
                    {CHANNEL_LABEL[ch]}
                  </Link>
                );
              })}
            </div>
            {channel === "voice" && (
              <p className="mt-2 text-xs text-muted">In production a forwarded call is answered by the voice agent, and its transcript arrives here. Kina follows up by text.</p>
            )}
          </Card>
          {openCase && (
            <Card className="p-4 text-sm">
              <div className="mb-1 text-xs uppercase tracking-wide text-muted">Their case</div>
              <div className="flex items-center gap-2">
                <StatusPill status={openCase.status} />
                <Link className="underline" href={`/app/cases/${openCase.id}`}>
                  Open physio view
                </Link>
              </div>
              {openCase.offeredSlot && openCase.status === "plan_sent" && config.pmsMode === "mock" && (
                <form action={takeOfferedSlot.bind(null, openCase.id)} className="mt-3">
                  <Button variant="ghost" className="w-full">
                    Someone else books the offered slot
                  </Button>
                  <p className="mt-1 text-xs text-muted">Then reply YES to see Kina re-check Nookal and offer the next time.</p>
                </form>
              )}
            </Card>
          )}
          <Card className="p-4 text-sm">
            <div className="mb-1 text-xs uppercase tracking-wide text-muted">Time travel</div>
            <form action={runCheckInsNow}>
              <Button variant="ghost" className="w-full">
                Send pending check-ins now
              </Button>
            </form>
            <p className="mt-1 text-xs text-muted">Normally sent {clinic.checkInDays} days after the plan, between 9am and 7pm.</p>
          </Card>
          <Card className="p-4 text-xs text-muted">
            Try: &quot;Hi, my right knee is playing up again after a long run on the weekend&quot;. Kina mode: <b>{config.kinaMode === "live" ? "Claude" : "scripted mock"}</b>.
          </Card>
        </div>
      </div>
    </div>
  );
}
