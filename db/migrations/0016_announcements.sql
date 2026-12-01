-- Course announcements (D32, docs/ARCHITECTURE.md §8.12): class admins post to the class; diary members read
-- and reply in one thread. Bodies and replies are sealed with a per-announcement DEK. Built on the class-page
-- branch as 0011 and regenerated here on top of 0015.
CREATE TYPE "public"."announcement_state" AS ENUM('draft', 'published');--> statement-breakpoint
ALTER TYPE "public"."activity_kind" ADD VALUE 'announcement_published';--> statement-breakpoint
ALTER TYPE "public"."activity_kind" ADD VALUE 'announcement_reply';--> statement-breakpoint
ALTER TYPE "public"."usage_kind" ADD VALUE 'announce';--> statement-breakpoint
ALTER TYPE "public"."usage_kind" ADD VALUE 'reply';--> statement-breakpoint
CREATE TABLE "announcement_reads" (
	"announcement_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"last_read_at" timestamp with time zone NOT NULL,
	CONSTRAINT "announcement_reads_announcement_id_user_id_pk" PRIMARY KEY("announcement_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "announcement_replies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"announcement_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"body_ct" "bytea" NOT NULL,
	"body_nonce" "bytea" NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"edited_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "announcements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"author_id" uuid,
	"title" text NOT NULL,
	"body_ct" "bytea" NOT NULL,
	"body_nonce" "bytea" NOT NULL,
	"state" "announcement_state" NOT NULL,
	"published_at" timestamp with time zone,
	"edited_at" timestamp with time zone,
	"pinned" boolean DEFAULT false NOT NULL,
	"dek_wrapped" "bytea" NOT NULL,
	"key_version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "announcements_published_has_time" CHECK (("announcements"."state" = 'published') = ("announcements"."published_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "announcement_reads" ADD CONSTRAINT "announcement_reads_announcement_id_announcements_id_fk" FOREIGN KEY ("announcement_id") REFERENCES "public"."announcements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcement_reads" ADD CONSTRAINT "announcement_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcement_replies" ADD CONSTRAINT "announcement_replies_announcement_id_announcements_id_fk" FOREIGN KEY ("announcement_id") REFERENCES "public"."announcements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcement_replies" ADD CONSTRAINT "announcement_replies_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "announcement_reads_user_idx" ON "announcement_reads" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "announcement_replies_announcement_idx" ON "announcement_replies" USING btree ("announcement_id","created_at");--> statement-breakpoint
CREATE INDEX "announcements_state_pinned_published_idx" ON "announcements" USING btree ("state","pinned","published_at");--> statement-breakpoint
CREATE INDEX "announcements_author_idx" ON "announcements" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "announcements_key_version_idx" ON "announcements" USING btree ("key_version");
