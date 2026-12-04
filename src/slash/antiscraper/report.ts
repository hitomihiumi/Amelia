import { SlashCommand } from "../../types/helpers";
import { Client, ChatInputCommandInteraction, MessageFlagsBitField } from "discord.js";
import { defaultPermissions } from "../../helpers";
import { prepareModeration, replyError, replySuccess } from "../../helpers/moderation";
import { fileReport, readAntiScraperSettings } from "../../helpers/antiScraper";
import { scraperLevel } from "../../types/helpers";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "report",
  description: "🚩 Report an account you believe is a self-bot to the shared database.",
  cooldown: 10,
  locale: {
    ru: "🚩 Сообщить в общую базу об аккаунте, который похож на self-bot.",
    uk: "🚩 Повідомити до спільної бази про акаунт, схожий на self-bot.",
  },
  options: [
    {
      name: "user",
      description: "Account to report",
      required: true,
      type: "USER",
      local: { ru: "Аккаунт, о котором сообщить", uk: "Акаунт, про який повідомити" },
    },
    {
      name: "reason",
      description: "What makes you think it is a self-bot",
      required: true,
      type: "STRING",
      local: { ru: "Почему вы считаете, что это self-bot", uk: "Чому ви вважаєте, що це self-bot" },
    },
  ],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    const ctx = await prepareModeration(client, interaction);
    if (!ctx || !interaction.guildId) return;

    const settings = await readAntiScraperSettings(interaction.guildId);
    if (!settings.enabled || !settings.share_to_global) {
      return replyError(
        client,
        interaction,
        ctx.lang,
        t(client, ctx.lang, "anti_scraper.report.not_sharing"),
      );
    }

    const user = interaction.options.getUser("user", true);
    if (user.bot) {
      return replyError(
        client,
        interaction,
        ctx.lang,
        t(client, ctx.lang, "anti_scraper.report.bot"),
      );
    }
    if (user.id === interaction.user.id) {
      return replyError(
        client,
        interaction,
        ctx.lang,
        t(client, ctx.lang, "anti_scraper.report.self"),
      );
    }

    await interaction.deferReply({ flags: MessageFlagsBitField.Flags.Ephemeral });

    const reason = interaction.options.getString("reason", true).trim();
    const account = await fileReport(interaction.guildId, interaction.user.id, user, reason);
    const score = account?.score ?? 0;
    const level = scraperLevel(account?.status ?? null, score);

    await replySuccess(
      client,
      interaction,
      ctx.lang,
      t(
        client,
        ctx.lang,
        "anti_scraper.report.success",
        user.toString(),
        t(client, ctx.lang, `anti_scraper.levels.${level}` as any),
        String(score),
      ),
    );
  },
} as SlashCommand;
