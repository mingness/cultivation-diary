CREATE TYPE "public"."origin" AS ENUM('diary', 'class', 'homework');--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "origin" "origin" DEFAULT 'diary' NOT NULL;--> statement-breakpoint
UPDATE "documents" SET "origin" = 'homework' WHERE "homework_id" IS NOT NULL;--> statement-breakpoint
-- Entries from before one-a-day (the test server, 2026-12-10) may share a day with others by the same writer.
-- Per writer and day one stays a Diary entry (a shared one if any, so the class keeps the one it reads, else
-- the earliest); the rest take the state a response to a deleted prompt has (`homework`, no prompt): ordinary
-- entries outside the one-a-day rules, so nothing is lost, redated or unshared.
UPDATE "documents" SET "origin" = 'homework' FROM (
	SELECT "id", row_number() OVER (
		PARTITION BY "owner_id", "diary_date"
		ORDER BY ("access" = 'course' OR "unshared_by_leader_at" IS NOT NULL) DESC, "created_at", "id"
	) AS "n"
	FROM "documents" WHERE "origin" = 'diary'
) AS "ranked" WHERE "documents"."id" = "ranked"."id" AND "ranked"."n" > 1;--> statement-breakpoint
CREATE UNIQUE INDEX "documents_owner_day_diary_key" ON "documents" USING btree ("owner_id","diary_date") WHERE "documents"."origin" = 'diary';--> statement-breakpoint
CREATE UNIQUE INDEX "documents_owner_day_class_key" ON "documents" USING btree ("owner_id","diary_date") WHERE "documents"."origin" = 'class';--> statement-breakpoint
CREATE UNIQUE INDEX "documents_owner_day_shared_key" ON "documents" USING btree ("owner_id","diary_date") WHERE "documents"."origin" <> 'homework' AND ("documents"."access" = 'course' OR "documents"."unshared_by_leader_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_class_entry_shared" CHECK ("documents"."origin" <> 'class' OR "documents"."first_submitted_at" IS NULL OR "documents"."access" = 'course' OR "documents"."unshared_by_leader_at" IS NOT NULL);