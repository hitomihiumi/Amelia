import { type Client, EmbedBuilder } from "discord.js";
import { prisma } from "../../database";
import { t } from "../../i18n/helpers";
import { LEVEL_COLORS } from "./alerts";

/** Direct messages sent per pass, to stay far from Discord's limits. */
const BATCH = 25;

const FALLBACK_LANGUAGE = "ru";

/** Where the owner reads the details and appeals, when the website address is known. */
export function standingUrl(): string | null {
  const base = process.env.DASHBOARD_URL;
  return base ? `${base.replace(/\/$/, "")}/profile/standing` : null;
}

/**
 * The bot does not know the language of a person outside an interaction: use the language of the
 * last server it saw the account on.
 */
async function languageFor(client: Client, userId: string): Promise<string> {
  const evidence = await prisma.scraperEvidence.findMany({
    where: { userId, guildId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { guildId: true },
    take: 5,
  });
  const guildId = evidence
    .map((item) => item.guildId)
    .find((id) => id && client.guilds.cache.has(id));
  if (!guildId) return FALLBACK_LANGUAGE;

  const guild = await prisma.guild.findUnique({
    where: { id: guildId },
    select: { language: true },
  });
  return guild?.language ?? FALLBACK_LANGUAGE;
}

type Notice = "confirmed" | "cleared" | "appeal_approved" | "appeal_rejected";

const NOTICE_COLORS: Record<Notice, number> = {
  confirmed: LEVEL_COLORS.confirmed,
  cleared: LEVEL_COLORS.cleared,
  appeal_approved: LEVEL_COLORS.clear,
  appeal_rejected: LEVEL_COLORS.high,
};

/** Send one notice. A closed inbox is not an error: the website shows the same. */
async function send(client: Client, userId: string, notice: Notice, response?: string | null) {
  const lang = await languageFor(client, userId);
  const embed = new EmbedBuilder()
    .setColor(NOTICE_COLORS[notice])
    .setTitle(t(client, lang, `anti_scraper.dm.${notice}.title` as any))
    .setDescription(t(client, lang, `anti_scraper.dm.${notice}.text` as any));

  if (response) {
    embed.addFields({
      name: t(client, lang, "anti_scraper.dm.response"),
      value: response.slice(0, 1024),
    });
  }

  const url = standingUrl();
  if (url) embed.addFields({ name: t(client, lang, "anti_scraper.dm.details"), value: url });

  try {
    const user = await client.users.fetch(userId);
    await user.send({ embeds: [embed] });
  } catch {
    // Direct messages closed, or the account is gone.
  }
}

/**
 * Tell owners about decisions taken on the website: answers to their appeals, then a confirmation,
 * and a clearing for those who had been told about a confirmation.
 */
export async function notifyOwners(client: Client): Promise<void> {
  const appeals = await prisma.scraperAppeal.findMany({
    where: { status: { in: ["approved", "rejected"] }, notifiedAt: null },
    orderBy: { handledAt: "asc" },
    take: BATCH,
  });

  for (const appeal of appeals) {
    await send(
      client,
      appeal.userId,
      appeal.status === "approved" ? "appeal_approved" : "appeal_rejected",
      appeal.response,
    );
    await prisma.scraperAppeal.update({
      where: { id: appeal.id },
      data: { notifiedAt: new Date() },
    });
    // The answer to the appeal already says it: no second message about the clearing.
    if (appeal.status === "approved") {
      await prisma.scraperAccount.updateMany({
        where: { userId: appeal.userId, status: "cleared" },
        data: { notifiedStatus: "cleared" },
      });
    }
  }

  const accounts = await prisma.scraperAccount.findMany({
    where: {
      OR: [
        {
          status: "confirmed",
          OR: [{ notifiedStatus: null }, { notifiedStatus: { not: "confirmed" } }],
        },
        { status: "cleared", notifiedStatus: "confirmed" },
      ],
    },
    orderBy: { reviewedAt: "asc" },
    take: BATCH,
    select: { userId: true, status: true },
  });

  for (const account of accounts) {
    await send(client, account.userId, account.status === "confirmed" ? "confirmed" : "cleared");
    await prisma.scraperAccount.update({
      where: { userId: account.userId },
      data: { notifiedStatus: account.status },
    });
  }
}
