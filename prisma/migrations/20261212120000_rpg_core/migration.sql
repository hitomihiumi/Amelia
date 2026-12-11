
-- AlterTable
ALTER TABLE "Guild" ADD COLUMN     "rpgSettings" JSONB NOT NULL DEFAULT '{"enabled":false,"fallback_cap":20,"starter_price":300}';

-- CreateTable
CREATE TABLE "RpgCharacter" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RpgCharacter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RpgItem" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "upgrade" INTEGER NOT NULL DEFAULT 0,
    "equippedSlot" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RpgItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RpgMaterial" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "qty" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RpgMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RpgCharacter_guildId_userId_key" ON "RpgCharacter"("guildId", "userId");

-- CreateIndex
CREATE INDEX "RpgItem_guildId_userId_idx" ON "RpgItem"("guildId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "RpgItem_guildId_userId_equippedSlot_key" ON "RpgItem"("guildId", "userId", "equippedSlot");

-- CreateIndex
CREATE UNIQUE INDEX "RpgMaterial_guildId_userId_key_key" ON "RpgMaterial"("guildId", "userId", "key");

-- AddForeignKey
ALTER TABLE "RpgCharacter" ADD CONSTRAINT "RpgCharacter_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RpgItem" ADD CONSTRAINT "RpgItem_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RpgMaterial" ADD CONSTRAINT "RpgMaterial_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A material stack can never go below zero (the code spends with a conditional UPDATE as well).
ALTER TABLE "RpgMaterial" ADD CONSTRAINT "RpgMaterial_qty_nonneg" CHECK ("qty" >= 0);

-- The level of a character is at least 1 and an upgrade stays within 0..10.
ALTER TABLE "RpgCharacter" ADD CONSTRAINT "RpgCharacter_level_min" CHECK ("level" >= 1);
ALTER TABLE "RpgItem" ADD CONSTRAINT "RpgItem_upgrade_range" CHECK ("upgrade" BETWEEN 0 AND 10);
