import { SlashCommand } from "../../types/helpers";
import { ChatInputCommandInteraction, Client, MessageFlagsBitField } from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { t } from "../../i18n/helpers";
import { clampLimits } from "../../types/helpers";
import {
  getAiConfig,
  getMood,
  getRestriction,
  getUsage,
  hasAiAccess,
  loadAiSettings,
} from "../../helpers/ai";

module.exports = {
  name: "usage",
  description: "📊 See how much of your AI chat limits you have used.",
  cooldown: 5,
  locale: {
    ru: "📊 Посмотреть, сколько лимитов чата с ИИ ты использовал.",
    uk: "📊 Подивитися, скільки лімітів чату зі ШІ ти використав.",
  },
  options: [],
  permissions: {
    bot: [...defaultPermissions],
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild) return;

    const guild = new Guild(client, interaction.guild);
    const lang = (await guild.get("settings.language")) as string;
    const settings = await loadAiSettings(guild);

    const blocked = !(await hasAiAccess(interaction.guild.id))
      ? "ai.premium_required"
      : !settings.enabled
        ? "ai.disabled"
        : null;
    if (blocked) {
      return interaction.reply({
        content: t(client, lang, blocked),
        flags: MessageFlagsBitField.Flags.Ephemeral,
      });
    }

    // The limits that really apply, under the ceilings of the administrators.
    const limits = clampLimits(settings.limits, (await getAiConfig()).caps);
    const usage = await getUsage(interaction.guild.id, interaction.user.id, limits);

    // How she feels about the member: only said when it is not all well.
    const restriction = await getRestriction(interaction.user.id);
    const mood = settings.options.moods
      ? await getMood(interaction.guild.id, interaction.user.id)
      : null;
    const stamp = (until: number | Date) => `<t:${Math.floor(new Date(until).getTime() / 1000)}:R>`;
    const moodLine =
      restriction?.kind === "blacklist"
        ? t(client, lang, "ai.usage.mood.blacklist")
        : restriction?.kind === "global" && settings.options.moods
          ? t(client, lang, "ai.usage.mood.global", stamp(restriction.until))
          : mood?.level === "ignoring" && mood.until
            ? t(client, lang, "ai.usage.mood.ignoring", stamp(mood.until))
            : mood?.level === "hurt" && mood.until
              ? t(client, lang, "ai.usage.mood.hurt", stamp(mood.until))
              : null;

    await interaction.reply({
      embeds: [
        client.holder.utils.fastEmbed({
          title: t(client, lang, "ai.usage.title"),
          description: `${t(
            client,
            lang,
            "ai.usage.description",
            usage.user_minute.used,
            usage.user_minute.limit,
            usage.user_day.used,
            usage.user_day.limit,
            usage.guild_day.used,
            usage.guild_day.limit,
          )}${moodLine ? `\n\n${moodLine}` : ""}`,
        }),
      ],
      flags: MessageFlagsBitField.Flags.Ephemeral,
    });
  },
} as SlashCommand;
