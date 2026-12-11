import type { SlashCommand } from "../../types/helpers";
import { type ChatInputCommandInteraction, type Client, EmbedBuilder } from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import {
  findMarriage,
  formatTogether,
  nextMilestone,
  partnerOf,
  readMarriageSettings,
  togetherFor,
} from "../../helpers/marriage";
import { t } from "../../i18n/helpers";

const DAY_MS = 86_400_000;

module.exports = {
  name: "marriage",
  description: "💞 Show who a member is married to.",
  cooldown: 3,
  locale: {
    ru: "💞 Показать, с кем в браке участник.",
    uk: "💞 Показати, з ким у шлюбі учасник.",
  },
  options: [
    {
      name: "user",
      description: "The member (you by default)",
      type: "USER",
      required: false,
      local: { ru: "Участник (по умолчанию вы)", uk: "Учасник (за замовчуванням ви)" },
    },
  ],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild) return;

    await interaction.deferReply();

    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");

    const settings = await readMarriageSettings(interaction.guild.id);
    if (!settings.enabled) {
      return interaction.editReply({
        embeds: [client.holder.embed.error(lang, t(client, lang, "marriage.messages.disabled"))],
      });
    }

    const asked = interaction.options.getUser("user");
    const subject = asked ?? interaction.user;
    const marriage = await findMarriage(interaction.guild.id, subject.id);
    const partnerId = marriage ? partnerOf(marriage, subject.id) : null;

    if (!marriage || !partnerId) {
      const text = asked
        ? t(client, lang, "marriage.info.single", subject.toString())
        : t(client, lang, "marriage.info.single_self");
      return interaction.editReply({ embeds: [client.holder.embed.info(lang, text)] });
    }

    const together = togetherFor(marriage.marriedAt, new Date());
    const next = nextMilestone(together.totalDays);
    const nextAt = Math.floor((marriage.marriedAt.getTime() + next * DAY_MS) / 1000);

    const embed = new EmbedBuilder()
      .setColor(client.holder.colors.default)
      .setTitle(t(client, lang, "marriage.info.title"))
      .setDescription(t(client, lang, "marriage.info.pair", `<@${subject.id}>`, `<@${partnerId}>`))
      .addFields(
        {
          name: t(client, lang, "marriage.info.since"),
          value: `<t:${Math.floor(marriage.marriedAt.getTime() / 1000)}:D>`,
          inline: true,
        },
        {
          name: t(client, lang, "marriage.info.together"),
          value: `${formatTogether(client, lang, together)}\n-# ${t(client, lang, "marriage.info.days", together.totalDays)}`,
          inline: true,
        },
        {
          name: t(client, lang, "marriage.info.next"),
          value: `${t(client, lang, "marriage.info.next_value", next)} · <t:${nextAt}:R>`,
          inline: true,
        },
      );

    await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
  },
} as SlashCommand;
