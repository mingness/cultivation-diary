ALTER TYPE "public"."sign_in_code_kind" ADD VALUE 'join' BEFORE 'issued';--> statement-breakpoint
CREATE TABLE "class_invites" (
	"id" uuid PRIMARY KEY NOT NULL,
	"class_id" uuid NOT NULL,
	"created_by" uuid,
	"places" integer NOT NULL,
	"joined" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "class_members" ADD COLUMN "invite_id" uuid;--> statement-breakpoint
ALTER TABLE "class_invites" ADD CONSTRAINT "class_invites_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_invites" ADD CONSTRAINT "class_invites_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "class_invites_open_key" ON "class_invites" USING btree ("class_id") WHERE "class_invites"."closed_at" IS NULL;--> statement-breakpoint
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_invite_id_class_invites_id_fk" FOREIGN KEY ("invite_id") REFERENCES "public"."class_invites"("id") ON DELETE set null ON UPDATE no action;