-- AlterTable
ALTER TABLE "Guild" ADD COLUMN     "bossLastSlot" TEXT,
ADD COLUMN     "bossSettings" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "BossDef" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "baseHp" INTEGER NOT NULL,
    "pool" INTEGER NOT NULL,
    "image" BYTEA,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BossDef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BossFight" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "bossKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "maxHp" INTEGER NOT NULL,
    "hp" INTEGER NOT NULL,
    "pool" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "endsAt" TIMESTAMP(3) NOT NULL,
    "channelId" TEXT,
    "messageId" TEXT,
    "lastHitUserId" TEXT,
    "rewardedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "BossFight_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BossDamage" (
    "id" TEXT NOT NULL,
    "fightId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "damage" INTEGER NOT NULL DEFAULT 0,
    "hits" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BossDamage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BossReward" (
    "id" TEXT NOT NULL,
    "fightId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "coins" INTEGER NOT NULL DEFAULT 0,
    "shards" INTEGER NOT NULL DEFAULT 0,
    "cores" INTEGER NOT NULL DEFAULT 0,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "itemKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BossReward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BossRoleGrant" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BossRoleGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BossDef_guildId_idx" ON "BossDef"("guildId");

-- CreateIndex
CREATE INDEX "BossFight_guildId_status_idx" ON "BossFight"("guildId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BossDamage_fightId_userId_key" ON "BossDamage"("fightId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "BossReward_fightId_userId_key" ON "BossReward"("fightId", "userId");

-- CreateIndex
CREATE INDEX "BossRoleGrant_expiresAt_idx" ON "BossRoleGrant"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "BossRoleGrant_guildId_userId_roleId_key" ON "BossRoleGrant"("guildId", "userId", "roleId");

-- AddForeignKey
ALTER TABLE "BossDef" ADD CONSTRAINT "BossDef_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BossFight" ADD CONSTRAINT "BossFight_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BossDamage" ADD CONSTRAINT "BossDamage_fightId_fkey" FOREIGN KEY ("fightId") REFERENCES "BossFight"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BossReward" ADD CONSTRAINT "BossReward_fightId_fkey" FOREIGN KEY ("fightId") REFERENCES "BossFight"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BossRoleGrant" ADD CONSTRAINT "BossRoleGrant_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- At most one running fight per server, whatever requests arrive together.
CREATE UNIQUE INDEX "BossFight_one_active_per_guild" ON "BossFight"("guildId") WHERE "status" = 'active';

-- The state of a fight stays inside what the code knows, and the HP inside its range.
ALTER TABLE "BossFight" ADD CONSTRAINT "BossFight_status_valid" CHECK ("status" IN ('active', 'won', 'escaped', 'stopped'));
ALTER TABLE "BossFight" ADD CONSTRAINT "BossFight_hp_range" CHECK ("hp" >= 0 AND "hp" <= "maxHp" AND "maxHp" > 0);
ALTER TABLE "BossDamage" ADD CONSTRAINT "BossDamage_nonneg" CHECK ("damage" >= 0 AND "hits" >= 0);
ALTER TABLE "BossReward" ADD CONSTRAINT "BossReward_nonneg" CHECK ("coins" >= 0 AND "shards" >= 0 AND "cores" >= 0 AND "xp" >= 0);
