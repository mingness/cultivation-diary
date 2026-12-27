CREATE TYPE "public"."class_role" AS ENUM('student', 'ta', 'leader');--> statement-breakpoint
CREATE TABLE "class_members" (
	"class_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "class_role" NOT NULL,
	"joined_at" timestamp with time zone NOT NULL,
	CONSTRAINT "class_members_class_id_user_id_pk" PRIMARY KEY("class_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "classes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "documents_owner_day_class_key";--> statement-breakpoint
DROP INDEX "documents_owner_day_shared_key";--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "class_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "class_id" uuid;--> statement-breakpoint
-- D53: the Everyone group (EVERYONE_CLASS_ID), and one class holding everybody and everything from before there
-- were several. A SYS_ADMIN can rename it.
INSERT INTO "classes" ("id", "name") VALUES
	('00000000-0000-4000-8000-000000000001', 'Everyone'),
	(gen_random_uuid(), 'Class');--> statement-breakpoint
-- Deleted accounts (D47) are members too, so leaders keep reading what they sent; so is a SYS_ADMIN who wrote
-- entries before becoming one.
INSERT INTO "class_members" ("class_id", "user_id", "role", "joined_at")
	SELECT c."id", u."id",
		-- As text: TA may have been added to the enum in this same transaction, which can't use it yet.
		(CASE u."role"::text WHEN 'COURSE_LEADER' THEN 'leader' WHEN 'TA' THEN 'ta' ELSE 'student' END)::"class_role",
		u."created_at"
	FROM "users" u CROSS JOIN "classes" c
	WHERE c."name" = 'Class'
		AND (u."role"::text <> 'SYS_ADMIN' OR EXISTS (SELECT 1 FROM "documents" d WHERE d."owner_id" = u."id"));--> statement-breakpoint
UPDATE "announcements" SET "class_id" = (SELECT "id" FROM "classes" WHERE "name" = 'Class');--> statement-breakpoint
UPDATE "documents" SET "class_id" = (SELECT "id" FROM "classes" WHERE "name" = 'Class')
	WHERE "origin" <> 'diary' OR "access" <> 'private' OR "unshared_by_leader_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "announcements" ALTER COLUMN "class_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "class_members_user_idx" ON "class_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "classes_name_lower_key" ON "classes" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "announcements_class_idx" ON "announcements" USING btree ("class_id","published_at");--> statement-breakpoint
CREATE INDEX "documents_class_idx" ON "documents" USING btree ("class_id","first_submitted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "documents_owner_day_class_key" ON "documents" USING btree ("owner_id","class_id","diary_date") WHERE "documents"."origin" = 'class';--> statement-breakpoint
CREATE UNIQUE INDEX "documents_owner_day_shared_key" ON "documents" USING btree ("owner_id","class_id","diary_date") WHERE "documents"."origin" <> 'homework' AND ("documents"."access" = 'course' OR "documents"."unshared_by_leader_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_class_known" CHECK ("documents"."class_id" IS NOT NULL OR ("documents"."origin" <> 'class' AND "documents"."access" = 'private' AND "documents"."unshared_by_leader_at" IS NULL));