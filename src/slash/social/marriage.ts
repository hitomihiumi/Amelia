import type { SlashCommand } from "../../types/helpers";
import {
  AttachmentBuilder,
  type ChatInputCommandInteraction,
  type Client,
  EmbedBuilder,
} from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import {
  findMarriage,
  formatTogether,
  milestoneProgress,
  nextMilestone,
  partnerOf,
  readMarriageSettings,
  togetherFor,
} from "../../helpers/marriage";
import { loadCardBackground } from "../../helpers/canvas/cardBackground";
import { MarriageCard } from "../../helpers/canvas/MarriageCard";
import { defaultDisplayOptions, type ProfileCardDisplayOptions } from "../../types/helpers";
import { t } from "../../i18n/helpers";
import { panelColor } from "../../helpers/panelColor";

const DAY_MS = 86_400_000;

/** The colours of the profile of a member; the default ones for someone who has left the server. */
async function profileColors(
  client: Client,
  interaction: ChatInputCommandInteraction,
  userId: string,
): Promise<ProfileCardDisplayOptions> {
  try {
    await interaction.guild?.members.fetch(userId); // puts the member in the cache the lookup needs
    return (await new Guild(client, interaction.guild!)
      .getUser(userId)
      .get("custom.profile")) as ProfileCardDisplayOptions;
  } catch {
    return { ...defaultDisplayOptions.profile, color: null, bio: null, icons: [] };
  }
}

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
      return interaction.editReply({
        embeds: [client.holder.embed.info(lang, text, interaction.guildId)],
      });
    }

    const together = togetherFor(marriage.marriedAt, new Date());
    const next = nextMilestone(together.totalDays);
    const nextAt = Math.floor((marriage.marriedAt.getTime() + next * DAY_MS) / 1000);

    // The card is drawn in the profile colours of the member who was asked about.
    try {
      const partner = await client.users.fetch(partnerId).catch(() => null);
      const displayOptions = await profileColors(client, interaction, subject.id);
      const date = new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" });

      const buffer = await new MarriageCard({
        left: {
          avatar: subject.displayAvatarURL({ size: 256, extension: "png" }),
          name: subject.globalName || subject.username,
          username: subject.username,
        },
        right: {
          avatar: (partner ?? subject).displayAvatarURL({ size: 256, extension: "png" }),
          name: partner ? partner.globalName || partner.username : partnerId,
          username: partner ? partner.username : partnerId,
        },
        labels: {
          title: t(client, lang, "marriage.info.title"),
          since: t(client, lang, "marriage.info.since"),
          sinceValue: date.format(marriage.marriedAt),
          togetherValue: formatTogether(client, lang, together),
          next: `${t(client, lang, "marriage.info.next")}: ${t(client, lang, "marriage.info.next_value", next)}`,
          nextValue: `${together.totalDays} / ${next}`,
        },
        progress: milestoneProgress(together.totalDays),
        displayOptions,
        background: await loadCardBackground(displayOptions, subject.id, "profile"),
      }).render();

      return await interaction.editReply({
        files: [new AttachmentBuilder(buffer, { name: "marriage.png" })],
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      // A card that cannot be drawn must not leave the member without an answer.
      console.error("[Marriage] Could not draw the card:", error);
    }

    const embed = new EmbedBuilder()
      .setColor(panelColor(client, interaction.guildId))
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
