ALTER TYPE "public"."activity_kind" ADD VALUE 'code_issued';--> statement-breakpoint
ALTER TABLE "class_members" ADD COLUMN "added_by" uuid;--> statement-breakpoint
ALTER TABLE "sign_in_codes" ADD COLUMN "issued_by" uuid;--> statement-breakpoint
ALTER TABLE "sign_in_codes" ADD COLUMN "used_device" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "reset_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sign_in_codes" ADD CONSTRAINT "sign_in_codes_issued_by_users_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sign_in_codes_issued_idx" ON "sign_in_codes" USING btree ("user_id") WHERE "sign_in_codes"."kind" = 'issued';--> statement-breakpoint
-- Until now Forgot password locked an account, just as a SYS_ADMIN does; whoever still waits shows in the list of people to help.
UPDATE "users" SET "reset_requested_at" = "updated_at" WHERE "reset_pending" AND "deleted_at" IS NULL AND NOT "is_sys_admin";
