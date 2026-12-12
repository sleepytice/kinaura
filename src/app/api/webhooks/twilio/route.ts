import { after } from "next/server";
import { config } from "@/lib/config";
import { validTwilioSignature } from "@/lib/adapters/messaging";
import { handleInbound } from "@/lib/pathway/inbound";
import { normalizePhone } from "@/lib/phone";
import { clinicByNumber } from "@/lib/webhooks";

const TWIML_OK = new Response("<Response/>", { headers: { "content-type": "text/xml" } });

/** Inbound SMS and WhatsApp from Twilio. Reply fast; Kina works after the response. */
export async function POST(req: Request) {
  const form = await req.formData();
  const params: Record<string, string> = {};
  form.forEach((v, k) => (params[k] = String(v)));

  if (config.messagingMode === "live") {
    const url = config.appUrl + "/api/webhooks/twilio";
    if (!validTwilioSignature(url, params, req.headers.get("x-twilio-signature"))) {
      return new Response("invalid signature", { status: 403 });
    }
  }

  const whatsapp = (params.From ?? "").startsWith("whatsapp:");
  const clinic = await clinicByNumber(normalizePhone(params.To));
  if (!clinic) return new Response("unknown clinic", { status: 404 });
  const body = params.Body?.trim();
  if (!body && !params.NumMedia) return TWIML_OK.clone();

  after(() =>
    handleInbound({
      clinicId: clinic.id,
      channel: whatsapp ? "whatsapp" : "sms",
      phone: normalizePhone(params.From),
      body: body || "(sent a photo or voice note)",
      externalId: params.MessageSid,
      meta: Number(params.NumMedia) > 0 ? { mediaUrl: params.MediaUrl0, mediaType: params.MediaContentType0 } : undefined,
    }).catch((e) => console.error("twilio inbound failed", e)),
  );
  return TWIML_OK.clone();
}
