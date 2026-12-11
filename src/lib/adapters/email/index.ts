import crypto from "node:crypto";
import { config } from "@/lib/config";

export interface OutboundEmail {
  to: string;
  from: string; // e.g. "CPS Physio <reception@cps.com.au>"
  subject: string;
  text: string;
  inReplyTo?: string;
}

export interface EmailAdapter {
  readonly name: string;
  send(msg: OutboundEmail): Promise<{ externalId: string; status: string }>;
}

export class MockEmailAdapter implements EmailAdapter {
  readonly name = "Email (mock)";
  async send() {
    return { externalId: "mock-" + crypto.randomUUID(), status: "mock-delivered" };
  }
}

/** Postmark: outbound via API, inbound via the reception inbox forwarding to Postmark's inbound address. */
export class PostmarkEmailAdapter implements EmailAdapter {
  readonly name = "Postmark";
  constructor(private token = process.env.POSTMARK_SERVER_TOKEN ?? "") {
    if (!token) throw new Error("POSTMARK_SERVER_TOKEN not set");
  }
  async send(msg: OutboundEmail) {
    const res = await fetch("https://api.postmarkapp.com/email", {
      method: "POST",
      headers: {
        "X-Postmark-Server-Token": this.token,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        From: msg.from,
        To: msg.to,
        Subject: msg.subject,
        TextBody: msg.text,
        MessageStream: "outbound",
        Headers: msg.inReplyTo ? [{ Name: "In-Reply-To", Value: msg.inReplyTo }] : undefined,
      }),
    });
    const json = (await res.json()) as { MessageID?: string; Message?: string; ErrorCode?: number };
    if (!res.ok || json.ErrorCode) throw new Error(`Postmark send failed: ${json.Message ?? res.status}`);
    return { externalId: json.MessageID ?? "", status: "sent" };
  }
}

export function getEmail(): EmailAdapter {
  return config.emailMode === "live" ? new PostmarkEmailAdapter() : new MockEmailAdapter();
}
