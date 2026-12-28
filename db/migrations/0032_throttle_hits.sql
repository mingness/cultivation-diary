CREATE TABLE "throttle_hits" (
	"key_hash" "bytea" PRIMARY KEY NOT NULL,
	"hits" timestamp with time zone[] NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "throttle_hits_expires_idx" ON "throttle_hits" USING btree ("expires_at");