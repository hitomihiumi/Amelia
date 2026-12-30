-- DropIndex
DROP INDEX "User_guildId_totalXp_idx";
-- DropIndex
DROP INDEX "User_guildId_voiceTime_idx";
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "leftAt" TIMESTAMP(3);
-- CreateIndex
CREATE INDEX "User_guildId_leftAt_totalXp_idx" ON "User"("guildId", "leftAt", "totalXp");
-- CreateIndex
CREATE INDEX "User_guildId_leftAt_voiceTime_idx" ON "User"("guildId", "leftAt", "voiceTime");
