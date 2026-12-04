-- Anti-scraper: remember which decisions the owner of an account was told about by direct message.
-- AlterTable
ALTER TABLE "ScraperAccount" ADD COLUMN     "notifiedStatus" TEXT;

-- AlterTable
ALTER TABLE "ScraperAppeal" ADD COLUMN     "notifiedAt" TIMESTAMP(3);
