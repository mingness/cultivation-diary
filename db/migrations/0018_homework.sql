-- Homework (D41, docs/ARCHITECTURE.md §8.16): a prompt is an announcement of kind homework, with an optional
-- due date; a response is an entry linked to its prompt for good, one per person; students may unpin an
-- unanswered prompt from their own list.
CREATE TYPE "public"."announcement_kind" AS ENUM('notice', 'homework');--> statement-breakpoint
CREATE TABLE "homework_unpins" (
	"announcement_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "homework_unpins_announcement_id_user_id_pk" PRIMARY KEY("announcement_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "kind" "announcement_kind" DEFAULT 'notice' NOT NULL;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "due_on" date;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "homework_id" uuid;--> statement-breakpoint
ALTER TABLE "homework_unpins" ADD CONSTRAINT "homework_unpins_announcement_id_announcements_id_fk" FOREIGN KEY ("announcement_id") REFERENCES "public"."announcements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homework_unpins" ADD CONSTRAINT "homework_unpins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_homework_id_announcements_id_fk" FOREIGN KEY ("homework_id") REFERENCES "public"."announcements"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "documents_owner_homework_key" ON "documents" USING btree ("owner_id","homework_id") WHERE "documents"."homework_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_due_only_homework" CHECK ("announcements"."due_on" IS NULL OR "announcements"."kind" = 'homework');
