import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getMessaging } from "@/lib/adapters/messaging";
import { getEmail } from "@/lib/adapters/email";
import type { Channel } from "@/lib/types";

type Clinic = typeof schema.clinics.$inferSelect;
type Conversation = typeof schema.conversations.$inferSelect;

/**
 * Send a message to the patient on the best channel and record it in the conversation.
 * Voice and staff notes are answered by SMS: "every route lands in one SMS conversation".
 */
export async function sendToPatient(
  clinic: Clinic,
  conv: Conversation,
  body: string,
  opts: { sender: "kina" | "staff" | "system"; staffUserId?: string; channel?: Channel; subject?: string; meta?: Record<string, unknown> },
) {
  let ch: Channel = opts.channel ?? conv.preferredChannel;
  if (ch === "voice" || ch === "note") ch = conv.contactPhone ? "sms" : "email";
  if (ch === "email" && !conv.contactEmail) ch = "sms";
  if ((ch === "sms" || ch === "whatsapp") && !conv.contactPhone) ch = "email";

  let externalId: string | null = null;
  let deliveryStatus = "pending";
  try {
    if (ch === "email") {
      const r = await getEmail().send({
        to: conv.contactEmail!,
        from: `${clinic.brandName} <${clinic.replyFromEmail ?? clinic.inboundEmail ?? "noreply@kinaura.ai"}>`,
        subject: opts.subject ?? `Message from ${clinic.brandName}`,
        text: body,
      });
      externalId = r.externalId;
      deliveryStatus = r.status;
    } else {
      const from = ch === "whatsapp" ? clinic.whatsappNumber ?? clinic.smsNumber : clinic.smsNumber;
      const r = await getMessaging().send({ to: conv.contactPhone!, from: from ?? "", body, channel: ch as "sms" | "whatsapp" });
      externalId = r.externalId;
      deliveryStatus = r.status;
    }
  } catch (e) {
    deliveryStatus = "failed: " + (e instanceof Error ? e.message : String(e));
  }

  const [msg] = await db
    .insert(schema.messages)
    .values({
      conversationId: conv.id,
      direction: "out",
      channel: ch,
      sender: opts.sender,
      staffUserId: opts.staffUserId,
      body,
      externalId,
      deliveryStatus,
      meta: opts.meta,
    })
    .returning();
  await db.update(schema.conversations).set({ lastMessageAt: new Date() }).where(eq(schema.conversations.id, conv.id));
  return msg;
}
