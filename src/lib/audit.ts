import { db, schema } from "@/db";

export async function audit(
  clinicId: string,
  actor: string,
  action: string,
  entity?: { type: string; id: string },
  detail?: Record<string, unknown>,
) {
  await db.insert(schema.auditLog).values({
    clinicId,
    actor,
    action,
    entity: entity?.type,
    entityId: entity?.id,
    detail,
  });
}
