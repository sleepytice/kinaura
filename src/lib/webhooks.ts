import crypto from "node:crypto";
import { eq, or } from "drizzle-orm";
import { db, schema } from "@/db";

export async function clinicByNumber(number: string | null) {
  if (number) {
    const [c] = await db
      .select()
      .from(schema.clinics)
      .where(or(eq(schema.clinics.smsNumber, number), eq(schema.clinics.whatsappNumber, number)));
    if (c) return c;
  }
  return singleClinicFallback();
}

export async function clinicByEmail(addresses: string[]) {
  for (const a of addresses) {
    const [c] = await db.select().from(schema.clinics).where(eq(schema.clinics.inboundEmail, a));
    if (c) return c;
  }
  return singleClinicFallback();
}

/** While there's one clinic (CPS pilot), route anything unmatched to it. */
async function singleClinicFallback() {
  const all = await db.select().from(schema.clinics).limit(2);
  return all.length === 1 ? all[0] : null;
}

export function safeEqual(a: string | null | undefined, b: string | null | undefined) {
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
