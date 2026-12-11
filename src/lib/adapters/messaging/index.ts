import crypto from "node:crypto";
import { config } from "@/lib/config";

export interface OutboundText {
  to: string; // E.164
  from: string; // clinic's number
  body: string;
  channel: "sms" | "whatsapp";
}

export interface MessagingAdapter {
  readonly name: string;
  send(msg: OutboundText): Promise<{ externalId: string; status: string }>;
}

/** Mock: nothing leaves the building. Messages show up in the Simulator's phone view. */
export class MockMessagingAdapter implements MessagingAdapter {
  readonly name = "SMS (mock)";
  async send() {
    return { externalId: "mock-" + crypto.randomUUID(), status: "mock-delivered" };
  }
}

/** Twilio Programmable Messaging (SMS + WhatsApp). */
export class TwilioMessagingAdapter implements MessagingAdapter {
  readonly name = "Twilio";
  constructor(
    private sid = process.env.TWILIO_ACCOUNT_SID ?? "",
    private token = process.env.TWILIO_AUTH_TOKEN ?? "",
  ) {
    if (!sid || !token) throw new Error("TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN not set");
  }
  async send(msg: OutboundText) {
    const prefix = msg.channel === "whatsapp" ? "whatsapp:" : "";
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${this.sid}/Messages.json`, {
      method: "POST",
      headers: {
        authorization: "Basic " + Buffer.from(`${this.sid}:${this.token}`).toString("base64"),
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: prefix + msg.to, From: prefix + msg.from, Body: msg.body }),
    });
    const json = (await res.json()) as { sid?: string; status?: string; message?: string };
    if (!res.ok) throw new Error(`Twilio send failed: ${json.message ?? res.status}`);
    return { externalId: json.sid ?? "", status: json.status ?? "queued" };
  }
}

/** Validate X-Twilio-Signature (HMAC-SHA1 over URL + sorted POST params). */
export function validTwilioSignature(url: string, params: Record<string, string>, signature: string | null, token = process.env.TWILIO_AUTH_TOKEN ?? "") {
  if (!signature || !token) return false;
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  const expected = crypto.createHmac("sha1", token).update(data).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function getMessaging(): MessagingAdapter {
  return config.messagingMode === "live" ? new TwilioMessagingAdapter() : new MockMessagingAdapter();
}
