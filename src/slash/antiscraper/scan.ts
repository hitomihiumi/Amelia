import { SlashCommand } from "../../types/helpers";
import {
  Client,
  ChatInputCommandInteraction,
  EmbedBuilder,
  MessageFlagsBitField,
} from "discord.js";
import { defaultPermissions } from "../../helpers";
import { prepareModeration, replyError } from "../../helpers/moderation";
import { LEVEL_COLORS } from "../../helpers/antiScraper";
import { prisma } from "../../database";
import { scraperLevel } from "../../types/helpers";
import { t } from "../../i18n/helpers";

/** Member ids per database query. */
const CHUNK = 5000;
const MAX_LINES = 20;

const LEVEL_ORDER = { confirmed: 0, high: 1, watch: 2 } as const;

module.exports = {
  name: "scan",
  description: "🛰️ Look for the members of this server in the database of self-bots.",
  cooldown: 60,
  locale: {
    ru: "🛰️ Найти участников этого сервера в базе self-bot аккаунтов.",
    uk: "🛰️ Знайти учасників цього сервера в базі self-bot акаунтів.",
  },
  options: [],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    const ctx = await prepareModeration(client, interaction);
    if (!ctx || !interaction.guild) return;

    await interaction.deferReply({ flags: MessageFlagsBitField.Flags.Ephemeral });

    const members = await interaction.guild.members.fetch().catch(() => null);
    if (!members) {
      return replyError(
        client,
        interaction,
        ctx.lang,
        t(client, ctx.lang, "anti_scraper.scan.fetch_failed"),
      );
    }

    const ids = [...members.values()]
      .filter((member) => !member.user.bot)
      .map((member) => member.id);
    const found: { userId: string; username: string | null; score: number; status: string }[] = [];

    for (let i = 0; i < ids.length; i += CHUNK) {
      const rows = await prisma.scraperAccount.findMany({
        where: { userId: { in: ids.slice(i, i + CHUNK) } },
        select: { userId: true, username: true, score: true, status: true },
      });
      found.push(...rows);
    }

    const flagged = found
      .map((row) => ({ ...row, level: scraperLevel(row.status, row.score) }))
      .filter(
        (row): row is typeof row & { level: keyof typeof LEVEL_ORDER } => row.level in LEVEL_ORDER,
      )
      .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || b.score - a.score);

    const lines = flagged
      .slice(0, MAX_LINES)
      .map((row) =>
        t(
          client,
          ctx.lang,
          "anti_scraper.scan.entry",
          `<@${row.userId}>`,
          row.username ?? row.userId,
          t(client, ctx.lang, `anti_scraper.levels.${row.level}` as any),
          String(row.score),
        ),
      );
    if (flagged.length > MAX_LINES) {
      lines.push(
        t(client, ctx.lang, "anti_scraper.check.more", String(flagged.length - MAX_LINES)),
      );
    }

    const top = flagged[0]?.level ?? "clear";
    const embed = new EmbedBuilder()
      .setColor(LEVEL_COLORS[top])
      .setTitle(t(client, ctx.lang, "anti_scraper.scan.title"))
      .setDescription(lines.join("\n") || t(client, ctx.lang, "anti_scraper.scan.empty"))
      .setFooter({
        text: t(
          client,
          ctx.lang,
          "anti_scraper.scan.footer",
          String(ids.length),
          String(flagged.length),
        ),
      });

    await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
  },
} as SlashCommand;
