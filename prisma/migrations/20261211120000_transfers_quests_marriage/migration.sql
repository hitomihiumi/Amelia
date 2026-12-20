-- Transfers between members, daily quests and marriages. Every feature is off until a server turns it on.

-- AlterTable
ALTER TABLE "Guild" ADD COLUMN     "marriageSettings" JSONB NOT NULL DEFAULT '{"enabled":false,"cost":0,"divorce_cost":0,"role_id":null,"announce_channel":null}',
ADD COLUMN     "questSettings" JSONB NOT NULL DEFAULT '{"enabled":false,"per_day":3,"reward":200,"bonus":500,"utc_offset":0,"types":["messages","voice_minutes","work","claim","pay","reactions"]}',
ADD COLUMN     "transferSettings" JSONB NOT NULL DEFAULT '{"enabled":false,"min_amount":1,"max_amount":0,"fee_percent":0,"daily_limit":0}';

-- CreateTable
CREATE TABLE "Transfer" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "fee" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quest" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "target" INTEGER NOT NULL,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "reward" INTEGER NOT NULL,
    "claimedAt" TIMESTAMP(3),
    CONSTRAINT "Quest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestDay" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "bonus" INTEGER NOT NULL,
    "bonusClaimedAt" TIMESTAMP(3),
    CONSTRAINT "QuestDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Marriage" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "marriedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastMilestone" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Marriage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarriageMember" (
    "id" TEXT NOT NULL,
    "marriageId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "MarriageMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Transfer_guildId_fromId_createdAt_idx" ON "Transfer"("guildId", "fromId", "createdAt");

-- CreateIndex
CREATE INDEX "Transfer_guildId_toId_createdAt_idx" ON "Transfer"("guildId", "toId", "createdAt");

-- CreateIndex
CREATE INDEX "Quest_guildId_userId_day_idx" ON "Quest"("guildId", "userId", "day");

-- CreateIndex
CREATE INDEX "Quest_day_idx" ON "Quest"("day");

-- CreateIndex
CREATE UNIQUE INDEX "Quest_guildId_userId_day_slot_key" ON "Quest"("guildId", "userId", "day", "slot");

-- CreateIndex
CREATE INDEX "QuestDay_day_idx" ON "QuestDay"("day");

-- CreateIndex
CREATE UNIQUE INDEX "QuestDay_guildId_userId_day_key" ON "QuestDay"("guildId", "userId", "day");

-- CreateIndex
CREATE INDEX "Marriage_guildId_idx" ON "Marriage"("guildId");

-- CreateIndex
CREATE INDEX "MarriageMember_marriageId_idx" ON "MarriageMember"("marriageId");

-- CreateIndex
CREATE UNIQUE INDEX "MarriageMember_guildId_userId_key" ON "MarriageMember"("guildId", "userId");

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quest" ADD CONSTRAINT "Quest_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestDay" ADD CONSTRAINT "QuestDay_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Marriage" ADD CONSTRAINT "Marriage_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarriageMember" ADD CONSTRAINT "MarriageMember_marriageId_fkey" FOREIGN KEY ("marriageId") REFERENCES "Marriage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
