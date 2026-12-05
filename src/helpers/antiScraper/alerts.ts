import { type Client, EmbedBuilder } from "discord.js";
import { prisma, RedisService } from "../../database";
import { t } from "../../i18n/helpers";
import { type ScraperEvidenceKind, scraperLevel } from "../../types/helpers/AntiScraperSchema";
import { antiScraperSettings } from "./settings";

/** The same account is reported to the same server once a day per level. */
const ALERT_DEDUPE_SECONDS = 24 * 60 * 60;

export const LEVEL_COLORS = {
  clear: 0x57f287,
  watch: 0xfee75c,
  high: 0xe67e22,
  confirmed: 0xed4245,
  cleared: 0x5865f2,
} as const;

export interface AlertView {
  score: number;
  status: string | null;
  kinds: ScraperEvidenceKind[];
}

/**
 * Tell the moderators of a server that a suspicious account is among its members. Does nothing
 * outside `alert` mode, below the server's threshold (confirmed accounts are always reported),
 * when the account already left, or when the server heard about it today.
 */
export async function alertGuild(
  client: Client,
  guildId: string,
  userId: string,
  view: AlertView,
  options: {
    /** Alert whatever the threshold (a trap was touched). */
    force?: boolean;
    /** Dedupe key part instead of the level, so a trap alert is not swallowed by a level alert. */
    tag?: string;
  } = {},
): Promise<boolean> {
  const settings = await antiScraperSettings(guildId);
  if (!settings || settings.mode !== "alert") return false;
  if (!options.force && view.status !== "confirmed" && view.score < settings.alert_threshold) {
    return false;
  }

  const guild = client.guilds.cache.get(guildId);
  if (!guild) return false;

  const member =
    guild.members.cache.get(userId) ?? (await guild.members.fetch(userId).catch(() => null));
  if (!member) return false;

  const level = scraperLevel(view.status, view.score);
  const fresh = await RedisService.getClient().set(
    `scraper:alerted:${guildId}:${userId}:${options.tag ?? level}`,
    "1",
    "EX",
    ALERT_DEDUPE_SECONDS,
    "NX",
  );
  if (!fresh) return false;

  const row = await prisma.guild.findUnique({
    where: { id: guildId },
    select: { modLogChannel: true, language: true },
  });
  const channelId = settings.alert_channel ?? row?.modLogChannel;
  if (!channelId) return false;

  const channel = guild.channels.cache.get(channelId);
  if (!channel?.isSendable()) return false;

  const lang = row?.language ?? "ru";
  const reasons = view.kinds.length
    ? view.kinds
        .map((kind) => `• ${t(client, lang, `anti_scraper.kinds.${kind}` as any)}`)
        .join("\n")
    : t(client, lang, "anti_scraper.check.none");

  const embed = new EmbedBuilder()
    .setColor(LEVEL_COLORS[level])
    .setTitle(t(client, lang, "anti_scraper.alert.title"))
    .setDescription(
      t(
        client,
        lang,
        "anti_scraper.alert.description",
        member.toString(),
        member.user.username,
        userId,
      ),
    )
    .setThumbnail(member.user.displayAvatarURL({ size: 128 }))
    .addFields(
      {
        name: t(client, lang, "anti_scraper.check.level"),
        value: t(client, lang, `anti_scraper.levels.${level}` as any),
        inline: true,
      },
      {
        name: t(client, lang, "anti_scraper.check.score"),
        value: String(view.score),
        inline: true,
      },
      {
        name: t(client, lang, "anti_scraper.check.created"),
        value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`,
        inline: true,
      },
      { name: t(client, lang, "anti_scraper.check.reasons"), value: reasons.slice(0, 1024) },
    )
    .setFooter({ text: t(client, lang, "anti_scraper.alert.footer") })
    .setTimestamp(new Date());

  await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  return true;
}
