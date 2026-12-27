-- CreateEnum
CREATE TYPE "MatchSource" AS ENUM ('DEMO', 'LIVE_API');

-- AlterTable
ALTER TABLE "Match"
ADD COLUMN "source" "MatchSource" NOT NULL DEFAULT 'DEMO',
ADD COLUMN "isSimulated" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "provider" TEXT,
ADD COLUMN "externalMatchId" TEXT,
ADD COLUMN "matchType" TEXT NOT NULL DEFAULT 'T20',
ADD COLUMN "seriesName" TEXT,
ADD COLUMN "venue" TEXT,
ADD COLUMN "lastSyncedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Ball"
ADD COLUMN "externalBallKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Match_externalMatchId_key" ON "Match"("externalMatchId");

-- CreateIndex
CREATE INDEX "Match_source_status_idx" ON "Match"("source", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Ball_externalBallKey_key" ON "Ball"("externalBallKey");
