ALTER TABLE "documents" ADD COLUMN "practices" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "draft_practices" text[];