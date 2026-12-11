import { after } from "next/server";
import { handleInbound } from "@/lib/pathway/inbound";
import { normalizeEmail } from "@/lib/phone";
import { clinicByEmail, safeEqual } from "@/lib/webhooks";

interface PostmarkInbound {
  From?: string;
  FromFull?: { Email?: string };
  ToFull?: { Email?: string }[];
  OriginalRecipient?: string;
  Subject?: string;
  TextBody?: string;
  StrippedTextReply?: string;
  MessageID?: string;
}

/**
 * Inbound email (Postmark inbound webhook format). The clinic's reception inbox forwards to Kinaura.
 * Protected by ?key=INBOUND_WEBHOOK_SECRET.
 */
export async function POST(req: Request) {
  const key = new URL(req.url).searchParams.get("key") ?? req.headers.get("x-kinaura-key");
  if (!safeEqual(key, process.env.INBOUND_WEBHOOK_SECRET)) return new Response("forbidden", { status: 403 });
  const m = (await req.json()) as PostmarkInbound;
  const from = normalizeEmail(m.FromFull?.Email ?? m.From);
  const to = [m.OriginalRecipient, ...(m.ToFull ?? []).map((t) => t.Email)].map(normalizeEmail).filter((x): x is string => !!x);
  const clinic = await clinicByEmail(to);
  if (!clinic || !from) return Response.json({ ok: false, reason: "unroutable" }, { status: 200 });
  const body = (m.StrippedTextReply || m.TextBody || "").trim().slice(0, 5000);
  if (!body) return Response.json({ ok: true, skipped: "empty" });

  after(() =>
    handleInbound({ clinicId: clinic.id, channel: "email", email: from, subject: m.Subject, body, externalId: m.MessageID }).catch((e) =>
      console.error("email inbound failed", e),
    ),
  );
  return Response.json({ ok: true });
}
