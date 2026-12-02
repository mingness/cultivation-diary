-- Homework reviews (D41): a class admin opened a sent response. Reviewed = read since the last submission.
CREATE TABLE "homework_reviews" (
	"document_id" uuid NOT NULL,
	"reviewer_id" uuid NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	CONSTRAINT "homework_reviews_document_id_reviewer_id_pk" PRIMARY KEY("document_id","reviewer_id")
);
--> statement-breakpoint
ALTER TABLE "homework_reviews" ADD CONSTRAINT "homework_reviews_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homework_reviews" ADD CONSTRAINT "homework_reviews_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
