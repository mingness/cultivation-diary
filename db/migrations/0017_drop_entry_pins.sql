-- Pinned entries (D36) are gone: pinned announcements (D32) do that job. Nothing is live yet, so the pins
-- are simply dropped (2026-12-01).
ALTER TABLE "documents" DROP CONSTRAINT "documents_only_shared_pinned";--> statement-breakpoint
DROP INDEX "documents_pinned_idx";--> statement-breakpoint
ALTER TABLE "documents" DROP COLUMN "pinned_at";
