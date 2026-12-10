ALTER TYPE "public"."activity_kind" ADD VALUE 'comment_unpublished';--> statement-breakpoint
DROP INDEX "comments_doc_author_key";--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "by_owner" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "unpublished_by" uuid;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "unpublished_at" timestamp with time zone;--> statement-breakpoint
-- A leader's comment on their own entry (D19) is now one of the author's own (D44).
UPDATE "comments" SET "by_owner" = true FROM "documents" WHERE "documents"."id" = "comments"."document_id" AND "comments"."author_id" = "documents"."owner_id";--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_unpublished_by_users_id_fk" FOREIGN KEY ("unpublished_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "comments_doc_reader_key" ON "comments" USING btree ("document_id","author_id") WHERE NOT "comments"."by_owner";