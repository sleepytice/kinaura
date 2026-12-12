-- The AI assistant was renamed from Kai to Kina (12 Dec 2026).
ALTER TYPE "public"."sender" RENAME VALUE 'kai' TO 'kina';--> statement-breakpoint
UPDATE "review_messages" SET "role" = 'kina' WHERE "role" = 'kai';--> statement-breakpoint
UPDATE "audit_log" SET "actor" = 'kina' WHERE "actor" = 'kai';--> statement-breakpoint
UPDATE "audit_log" SET "action" = replace("action", 'kai', 'kina') WHERE "action" LIKE '%kai%';
