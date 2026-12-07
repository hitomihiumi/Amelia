-- AI chat moves from Gemma to a single OpenAI model, the server personality goes away,
-- servers get role lists, and members who are rude to the bot can be ignored or blacklisted.

-- One model and a personality of the bot's own: the choices of a server are gone.
ALTER TABLE "Guild" DROP COLUMN "aiModel";
ALTER TABLE "Guild" DROP COLUMN "aiPersona";

-- Who may talk to the AI: empty "allow" means everyone, "deny" wins over "allow".
ALTER TABLE "Guild" ADD COLUMN "aiRolesAllow" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Guild" ADD COLUMN "aiRolesDeny" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- New switch: the bot may take offence. On unless a server turns it off.
ALTER TABLE "Guild" ALTER COLUMN "aiOptions" SET DEFAULT '{"short_term":true,"long_term":true,"images":true,"code":true,"actions":true,"moods":true}';

-- The quota saved for the Gemma models says nothing about the new key: back to the defaults.
UPDATE "AiConfig" SET "quota" = '{}';

CREATE TABLE "AiGrudge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "guildId" TEXT,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "until" TIMESTAMP(3),

    CONSTRAINT "AiGrudge_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiGrudge_userId_createdAt_idx" ON "AiGrudge"("userId", "createdAt");

CREATE TABLE "AiBlacklist" (
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "auto" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "addedBy" TEXT,

    CONSTRAINT "AiBlacklist_pkey" PRIMARY KEY ("userId")
);
