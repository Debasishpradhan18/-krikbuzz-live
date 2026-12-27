CREATE TABLE IF NOT EXISTS "CricketQuotaState" (
    "provider" TEXT NOT NULL,
    "dateUtc" TEXT NOT NULL,
    "hitsUsedToday" INTEGER NOT NULL DEFAULT 0,
    "providerHitsToday" INTEGER,
    "providerHitsLimit" INTEGER,
    "lastSyncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CricketQuotaState_pkey" PRIMARY KEY ("provider")
);
