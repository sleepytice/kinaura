import { sql } from "drizzle-orm";
import { db } from "@/db";
import { config } from "@/lib/config";

export async function GET() {
  await db.execute(sql`select 1`);
  return Response.json({ ok: true, kina: config.kinaMode, pms: config.pmsMode, messaging: config.messagingMode, email: config.emailMode });
}
