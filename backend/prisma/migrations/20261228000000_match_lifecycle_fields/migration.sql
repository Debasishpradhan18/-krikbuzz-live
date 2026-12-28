-- Additive match lifecycle statuses & UTC schedule fields
ALTER TYPE "MatchStatus" ADD VALUE IF NOT EXISTS 'ABANDONED';
ALTER TYPE "MatchStatus" ADD VALUE IF NOT EXISTS 'POSTPONED';
ALTER TYPE "MatchStatus" ADD VALUE IF NOT EXISTS 'DELAYED';

ALTER TABLE "Match"
  ADD COLUMN IF NOT EXISTS "matchNumberLabel" TEXT,
  ADD COLUMN IF NOT EXISTS "rawProviderState" TEXT,
  ADD COLUMN IF NOT EXISTS "scheduledStartAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "scheduledEndAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "staleStatusWarning" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "Match_source_status_scheduledStartAt_idx"
  ON "Match"("source", "status", "scheduledStartAt");
