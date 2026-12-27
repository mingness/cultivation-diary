ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pending_email" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone_lookup" "bytea";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "is_sys_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "users_phone_lookup_key" ON "users" USING btree ("phone_lookup");--> statement-breakpoint
-- D50: being a SYS_ADMIN is stored apart from the class roles; "role" becomes the highest role in any class.
UPDATE "users" u SET
	"is_sys_admin" = true,
	"role" = (CASE (SELECT max(m."role") FROM "class_members" m WHERE m."user_id" = u."id")
		WHEN 'leader' THEN 'COURSE_LEADER' WHEN 'ta' THEN 'TA' ELSE 'NORMAL_USER' END)::"role"
	WHERE u."role" = 'SYS_ADMIN';--> statement-breakpoint
-- Deleted accounts (D47) held a value no password matches; now they hold none.
UPDATE "users" SET "password_hash" = NULL WHERE "password_hash" = '!deleted';--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_is_class_role" CHECK ("users"."role" <> 'SYS_ADMIN');