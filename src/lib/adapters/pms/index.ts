import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { config } from "@/lib/config";
import { MockPmsAdapter, type PmsClinicContext } from "./mock";
import { NookalAdapter } from "./nookal";
import type { PmsAdapter } from "./types";

export type { PmsAdapter, PmsPatient, PmsHistory } from "./types";
export { MockPmsAdapter } from "./mock";

export async function pmsContext(clinicId: string): Promise<PmsClinicContext> {
  const [clinic] = await db.select().from(schema.clinics).where(eq(schema.clinics.id, clinicId));
  const pracs = await db
    .select({ p: schema.practitioners, l: schema.locations })
    .from(schema.practitioners)
    .leftJoin(schema.locations, eq(schema.practitioners.defaultLocationId, schema.locations.id))
    .where(eq(schema.practitioners.clinicId, clinicId));
  return {
    clinicId,
    timezone: clinic.timezone,
    openingHours: clinic.openingHours,
    practitioners: pracs
      .filter((r) => r.p.externalId)
      .map((r) => ({
        externalId: r.p.externalId!,
        name: r.p.name,
        locationExternalId: r.l?.externalId ?? "",
        locationName: r.l?.name ?? "",
      })),
  };
}

export async function getPms(clinicId: string): Promise<PmsAdapter> {
  const ctx = await pmsContext(clinicId);
  return config.pmsMode === "live" ? new NookalAdapter(ctx) : new MockPmsAdapter(ctx);
}
