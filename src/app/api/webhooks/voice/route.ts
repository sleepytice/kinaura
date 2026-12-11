import { after } from "next/server";
import { handleInbound } from "@/lib/pathway/inbound";
import { normalizePhone } from "@/lib/phone";
import { clinicByNumber, safeEqual } from "@/lib/webhooks";

interface VapiMessage {
  message?: {
    type?: string;
    call?: { id?: string; customer?: { number?: string } };
    customer?: { number?: string };
    phoneNumber?: { number?: string };
    transcript?: string;
    summary?: string;
    recordingUrl?: string;
    artifact?: { transcript?: string; recordingUrl?: string };
    analysis?: { summary?: string };
    endedReason?: string;
  };
}

/**
 * Vapi server URL. Calls forwarded from the clinic (busy / no answer / after hours) are answered
 * by the voice agent (see docs/voice.md for its prompt: AI + recording disclosure, urgent -> transfer or 000).
 * When the call ends, the transcript lands here and becomes part of the patient's conversation.
 */
export async function POST(req: Request) {
  if (!safeEqual(req.headers.get("x-vapi-secret"), process.env.VAPI_WEBHOOK_SECRET)) {
    return new Response("forbidden", { status: 403 });
  }
  const { message: m } = (await req.json()) as VapiMessage;
  if (m?.type !== "end-of-call-report") return Response.json({ ok: true });
  const caller = normalizePhone(m.call?.customer?.number ?? m.customer?.number);
  const clinic = await clinicByNumber(normalizePhone(m.phoneNumber?.number));
  const transcript = (m.artifact?.transcript ?? m.transcript ?? "").trim();
  if (!clinic || !caller || !transcript) return Response.json({ ok: false, reason: "missing caller, clinic or transcript" });

  after(() =>
    handleInbound({
      clinicId: clinic.id,
      channel: "voice",
      phone: caller,
      body: `Phone call transcript:\n${transcript.slice(0, 8000)}`,
      externalId: m.call?.id,
      meta: { recordingUrl: m.artifact?.recordingUrl ?? m.recordingUrl, summary: m.analysis?.summary ?? m.summary, endedReason: m.endedReason },
    }).catch((e) => console.error("voice inbound failed", e)),
  );
  return Response.json({ ok: true });
}
