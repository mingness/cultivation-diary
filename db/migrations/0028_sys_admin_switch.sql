ALTER TYPE "public"."activity_kind" ADD VALUE 'role_changed';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "password_outdated" boolean DEFAULT false NOT NULL;