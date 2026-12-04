-- Anti-scraper: global database of suspected self-bot accounts, their evidence and appeals,
-- first activity of members who joined while it was on, per-server settings and shared tuning.
-- AlterTable
ALTER TABLE "Guild" ADD COLUMN     "antiScraper" JSONB NOT NULL DEFAULT '{"enabled":false,"mode":"shadow","alert_channel":null,"alert_threshold":80,"share_to_global":false,"inactive_after_days":7,"enabled_at":null}';

-- AlterTable
ALTER TABLE "GlobalConfig" ADD COLUMN     "scraperConfig" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "ScraperAccount" (
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'suspected',
    "score" INTEGER NOT NULL DEFAULT 0,
    "username" TEXT,
    "avatarHash" TEXT,
    "accountCreatedAt" TIMESTAMP(3) NOT NULL,
    "guildsSeen" INTEGER NOT NULL DEFAULT 0,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "clearedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScraperAccount_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "ScraperEvidence" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "guildId" TEXT,
    "kind" TEXT NOT NULL,
    "weight" INTEGER NOT NULL,
    "automatic" BOOLEAN NOT NULL DEFAULT true,
    "data" JSONB NOT NULL DEFAULT '{}',
    "reporterId" TEXT,
    "dedupeKey" TEXT NOT NULL,
    "disputed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "ScraperEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScraperAppeal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "evidenceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'pending',
    "response" TEXT,
    "handledBy" TEXT,
    "handledAt" TIMESTAMP(3),
    "cooldownUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScraperAppeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberActivity" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "firstMessageAt" TIMESTAMP(3),
    "firstVoiceAt" TIMESTAMP(3),
    "inactiveAt" TIMESTAMP(3),
    "noOnboardingAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),

    CONSTRAINT "MemberActivity_pkey" PRIMARY KEY ("guildId","userId")
);

-- CreateIndex
CREATE INDEX "ScraperAccount_status_score_idx" ON "ScraperAccount"("status", "score");

-- CreateIndex
CREATE INDEX "ScraperAccount_avatarHash_idx" ON "ScraperAccount"("avatarHash");

-- CreateIndex
CREATE INDEX "ScraperAccount_lastSeenAt_idx" ON "ScraperAccount"("lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "ScraperEvidence_dedupeKey_key" ON "ScraperEvidence"("dedupeKey");

-- CreateIndex
CREATE INDEX "ScraperEvidence_userId_kind_idx" ON "ScraperEvidence"("userId", "kind");

-- CreateIndex
CREATE INDEX "ScraperEvidence_guildId_idx" ON "ScraperEvidence"("guildId");

-- CreateIndex
CREATE INDEX "ScraperEvidence_expiresAt_idx" ON "ScraperEvidence"("expiresAt");

-- CreateIndex
CREATE INDEX "ScraperAppeal_userId_status_idx" ON "ScraperAppeal"("userId", "status");

-- CreateIndex
CREATE INDEX "ScraperAppeal_status_idx" ON "ScraperAppeal"("status");

-- CreateIndex
CREATE INDEX "MemberActivity_userId_idx" ON "MemberActivity"("userId");

-- CreateIndex
CREATE INDEX "MemberActivity_joinedAt_idx" ON "MemberActivity"("joinedAt");

-- AddForeignKey
ALTER TABLE "ScraperEvidence" ADD CONSTRAINT "ScraperEvidence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "ScraperAccount"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScraperAppeal" ADD CONSTRAINT "ScraperAppeal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "ScraperAccount"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
