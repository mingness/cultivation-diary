CREATE TYPE "public"."origin" AS ENUM('diary', 'class', 'homework');--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "origin" "origin" DEFAULT 'diary' NOT NULL;--> statement-breakpoint
UPDATE "documents" SET "origin" = 'homework' WHERE "homework_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "documents_owner_day_diary_key" ON "documents" USING btree ("owner_id","diary_date") WHERE "documents"."origin" = 'diary';--> statement-breakpoint
CREATE UNIQUE INDEX "documents_owner_day_class_key" ON "documents" USING btree ("owner_id","diary_date") WHERE "documents"."origin" = 'class';--> statement-breakpoint
CREATE UNIQUE INDEX "documents_owner_day_shared_key" ON "documents" USING btree ("owner_id","diary_date") WHERE "documents"."origin" <> 'homework' AND ("documents"."access" = 'course' OR "documents"."unshared_by_leader_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_class_entry_shared" CHECK ("documents"."origin" <> 'class' OR "documents"."first_submitted_at" IS NULL OR "documents"."access" = 'course' OR "documents"."unshared_by_leader_at" IS NOT NULL);