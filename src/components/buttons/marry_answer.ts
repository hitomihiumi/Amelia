import type { Button } from "../../types/helpers";
import { type ButtonInteraction, type Client, EmbedBuilder, MessageFlagsBitField } from "discord.js";
import { Guild } from "../../helpers";
import {
  MARRY_ANSWER_ID,
  PROPOSAL_TTL_MS,
  announceMarriage,
  checkProposal,
  createMarriage,
  findMarriage,
  readMarriageSettings,
  setSpouseRole,
} from "../../helpers/marriage";
import { currencyEmoji, money } from "../../helpers/money";
import { t } from "../../i18n/helpers";

/**
 * The buttons under `/marry`: `I_marry:answer|<proposer>|<target>|<accept|decline>`.
 * Only the one who was asked can answer, for ten minutes after the question.
 */
module.exports = {
  customId: MARRY_ANSWER_ID,
  run: async (client: Client, interaction: ButtonInteraction) => {
    if (!interaction.guild) return;

    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");
    const [, proposerId, targetId, answer] = interaction.customId.split("|");

    if (interaction.user.id !== targetId) {
      return interaction.reply({
        embeds: [client.holder.embed.error(lang, t(client, lang, "marriage.messages.not_for_you"))],
        flags: MessageFlagsBitField.Flags.Ephemeral,
      });
    }

    await interaction.deferUpdate();
    const finish = (embed: EmbedBuilder) =>
      interaction.editReply({ content: "", embeds: [embed], components: [] });
    const fail = (text: string) => finish(client.holder.embed.error(lang, text));

    if (Date.now() - interaction.message.createdTimestamp > PROPOSAL_TTL_MS) {
      return finish(client.holder.embed.info(lang, t(client, lang, "marriage.messages.expired"), interaction.guildId));
    }

    if (answer === "decline") {
      return finish(
        client.holder.embed.info(
          lang,
          t(client, lang, "marriage.messages.declined", `<@${targetId}>`),
          interaction.guildId,
        ),
      );
    }

    const settings = await readMarriageSettings(interaction.guild.id);
    if (!settings.enabled) return fail(t(client, lang, "marriage.messages.disabled"));

    // The same checks as when the question was asked: a lot can happen in ten minutes.
    const [mine, theirs] = await Promise.all([
      findMarriage(interaction.guild.id, proposerId),
      findMarriage(interaction.guild.id, targetId),
    ]);
    const refusal = checkProposal({
      proposerId,
      targetId,
      targetIsBot: false,
      proposerMarried: mine !== null,
      targetMarried: theirs !== null,
    });
    if (refusal === "proposer_married") {
      return fail(t(client, lang, "marriage.messages.target_married", `<@${proposerId}>`));
    }
    if (refusal) return fail(t(client, lang, `marriage.messages.${refusal}`, `<@${targetId}>`));

    const result = await createMarriage({
      guildId: interaction.guild.id,
      proposerId,
      targetId,
      cost: settings.cost,
    });

    if (!result.ok) {
      if (result.error === "insufficient") {
        const emoji = await currencyEmoji(client, guild);
        return fail(t(client, lang, "marriage.messages.insufficient", money(emoji, settings.cost)));
      }
      const who = result.error === "proposer_married" ? proposerId : targetId;
      return fail(t(client, lang, "marriage.messages.target_married", `<@${who}>`));
    }

    const text = t(
      client,
      lang,
      "marriage.messages.accepted",
      `<@${proposerId}>`,
      `<@${targetId}>`,
    );
    await interaction.editReply({
      content: `<@${proposerId}> <@${targetId}>`,
      embeds: [new EmbedBuilder().setColor(client.holder.colors.success).setDescription(text)],
      components: [],
      allowedMentions: { users: [proposerId, targetId] },
    });

    await setSpouseRole(interaction.guild, settings, [proposerId, targetId], true);
    await announceMarriage(client, interaction.guild, settings, lang, {
      description: text,
      skipChannelId: interaction.channelId,
    });
  },
} as Button;
