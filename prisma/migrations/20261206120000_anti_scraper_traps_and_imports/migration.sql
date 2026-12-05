-- Anti-scraper: groups of accounts made together, imported lists, trap channel beacons and their hits.
-- AlterTable
ALTER TABLE "ScraperAccount" ADD COLUMN     "clusterId" TEXT;

-- CreateTable
CREATE TABLE "ScraperImport" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "note" TEXT,
    "weight" INTEGER NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScraperImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScraperBeacon" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScraperBeacon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScraperBeaconHit" (
    "id" TEXT NOT NULL,
    "beaconId" TEXT NOT NULL,
    "userAgent" TEXT,
    "ipHash" TEXT NOT NULL,
    "referer" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScraperBeaconHit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScraperImport_sourceKey_idx" ON "ScraperImport"("sourceKey");

-- CreateIndex
CREATE INDEX "ScraperBeacon_guildId_idx" ON "ScraperBeacon"("guildId");

-- CreateIndex
CREATE INDEX "ScraperBeaconHit_beaconId_createdAt_idx" ON "ScraperBeaconHit"("beaconId", "createdAt");

-- CreateIndex
CREATE INDEX "ScraperAccount_clusterId_idx" ON "ScraperAccount"("clusterId");

-- AddForeignKey
ALTER TABLE "ScraperBeaconHit" ADD CONSTRAINT "ScraperBeaconHit_beaconId_fkey" FOREIGN KEY ("beaconId") REFERENCES "ScraperBeacon"("id") ON DELETE CASCADE ON UPDATE CASCADE;
