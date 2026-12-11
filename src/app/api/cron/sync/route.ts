import { db, schema } from "@/db";
import { cronAuthorized } from "@/lib/cron";
import { syncPatients } from "@/lib/pathway/patients";

/** Nookal has no webhooks: poll for patients modified in the last day. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return new Response("unauthorized", { status: 401 });
  const clinics = await db.select().from(schema.clinics);
  const since = new Date(Date.now() - 26 * 3600000);
  const results = [];
  for (const c of clinics) {
    try {
      results.push({ clinic: c.slug, ...(await syncPatients(c.id, since)) });
    } catch (e) {
      results.push({ clinic: c.slug, error: String(e) });
    }
  }
  return Response.json({ results });
}
