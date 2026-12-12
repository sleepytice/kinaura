import { requireStaff } from "@/lib/auth";
import { config } from "@/lib/config";
import { getPms } from "@/lib/adapters/pms";
import { getMessaging } from "@/lib/adapters/messaging";
import { getEmail } from "@/lib/adapters/email";
import { Button, Card, inputCls } from "@/components/ui";
import { displayPhone } from "@/lib/phone";
import { updateClinic } from "../actions";
import { DEFAULT_HOURS, WEEKDAYS, clockLabel } from "@/lib/hours";

export default async function SettingsPage() {
  const { user, clinic } = await requireStaff();
  const pms = await getPms(clinic.id).catch((e) => ({ name: `Nookal (error: ${e.message})` }));
  const integrations = [
    ["Kina (AI)", config.kinaMode === "live" ? `Claude · ${config.kinaModel}` : "Scripted mock (set ANTHROPIC_API_KEY)"],
    ["Practice system", pms.name],
    ["SMS / WhatsApp", safeName(() => getMessaging().name)],
    ["Email", safeName(() => getEmail().name)],
    ["Voice", process.env.VAPI_WEBHOOK_SECRET ? "Vapi (webhook secured)" : "Not connected (calls via simulator)"],
  ];
  const hooks = [
    ["SMS & WhatsApp (Twilio)", `${config.appUrl}/api/webhooks/twilio`],
    ["Email (Postmark inbound)", `${config.appUrl}/api/webhooks/email?key=…`],
    ["Voice (Vapi server URL)", `${config.appUrl}/api/webhooks/voice`],
  ];
  const admin = user.role === "admin";
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-medium">Settings</h1>
      <Card className="p-5">
        <h2 className="font-medium">What patients see</h2>
        <p className="text-sm text-muted">Patients only ever see your clinic brand. Kinaura appears as a small &quot;Powered by&quot; line on plan pages.</p>
        <form action={updateClinic} className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <label className="col-span-2">
            Brand name
            <input name="brandName" defaultValue={clinic.brandName} className={inputCls} disabled={!admin} />
          </label>
          <label>
            Primary colour
            <input name="brandPrimary" defaultValue={clinic.brandPrimary} className={inputCls} disabled={!admin} />
          </label>
          <label>
            Accent colour
            <input name="brandAccent" defaultValue={clinic.brandAccent} className={inputCls} disabled={!admin} />
          </label>
          <label className="col-span-2">
            Logo URL
            <input name="logoUrl" defaultValue={clinic.logoUrl ?? ""} className={inputCls} disabled={!admin} />
          </label>
          <label>
            Clinic text number
            <input name="smsNumber" defaultValue={displayPhone(clinic.smsNumber)} className={inputCls} disabled={!admin} />
          </label>
          <label>
            Reply-from email
            <input name="replyFromEmail" defaultValue={clinic.replyFromEmail ?? ""} className={inputCls} disabled={!admin} />
          </label>
          <label>
            Check-in after (days)
            <input name="checkInDays" type="number" defaultValue={clinic.checkInDays} className={inputCls} disabled={!admin} />
          </label>
          <fieldset className="col-span-2 mt-2">
            <legend className="font-medium">Opening hours</legend>
            <p className="text-xs text-muted">
              When your team can pick things up. Kina only promises follow-ups inside these hours, and offers appointments inside them. Use e.g. &quot;8:00-18:00&quot; or &quot;closed&quot;.
            </p>
            <div className="mt-2 grid grid-cols-[4rem_1fr] items-center gap-x-3 gap-y-1.5">
              {WEEKDAYS.map((d) => {
                const h = (clinic.openingHours ?? DEFAULT_HOURS)[d];
                return (
                  <label key={d} className="contents">
                    <span className="text-muted">{d}</span>
                    <input
                      name={`hours_${d}`}
                      defaultValue={h ? `${h.open}-${h.close}` : "closed"}
                      placeholder="closed"
                      title={h ? `${clockLabel(h.open)} to ${clockLabel(h.close)}` : "Closed"}
                      className={inputCls}
                      disabled={!admin}
                    />
                  </label>
                );
              })}
            </div>
          </fieldset>
          {admin ? <Button className="col-span-2 justify-self-start">Save</Button> : <p className="col-span-2 text-xs text-muted">Only an admin can change these.</p>}
        </form>
      </Card>
      <Card className="p-5">
        <h2 className="font-medium">Connections</h2>
        <dl className="mt-3 grid grid-cols-[10rem_1fr] gap-y-2 text-sm">
          {integrations.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <h3 className="mt-5 text-sm font-medium">Webhook addresses</h3>
        <dl className="mt-2 grid grid-cols-[12rem_1fr] gap-y-1 text-xs">
          {hooks.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="font-mono">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}

function safeName(f: () => string) {
  try {
    return f();
  } catch (e) {
    return `Misconfigured: ${e instanceof Error ? e.message : e}`;
  }
}
