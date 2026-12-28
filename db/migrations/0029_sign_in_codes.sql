CREATE TYPE "public"."sign_in_code_kind" AS ENUM('email', 'confirm_email', 'issued', 'device');--> statement-breakpoint
ALTER TYPE "public"."activity_kind" ADD VALUE 'email_confirmed';--> statement-breakpoint
ALTER TYPE "public"."alert_rule" ADD VALUE 'sys_admin_recovered';--> statement-breakpoint
CREATE TABLE "sign_in_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" "sign_in_code_kind" NOT NULL,
	"user_id" uuid,
	"address_hash" "bytea" NOT NULL,
	"code_hash" "bytea" NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sign_in_codes" ADD CONSTRAINT "sign_in_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sign_in_codes_expires_idx" ON "sign_in_codes" USING btree ("expires_at");