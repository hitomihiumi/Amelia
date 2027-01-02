import type { Button } from "../../types/helpers";
import { type ButtonInteraction, type Client, EmbedBuilder, MessageFlagsBitField } from "discord.js";
import { Guild } from "../../helpers";
import {
  MARRY_DIVORCE_ID,
  PROPOSAL_TTL_MS,
  announceMarriage,
  divorce,
  partnerOf,
  readMarriageSettings,
  setSpouseRole,
} from "../../helpers/marriage";
import { currencyEmoji, money } from "../../helpers/money";
import { t } from "../../i18n/helpers";
import { panelColor } from "../../helpers/panelColor";

/**
 * The buttons under `/divorce`: `I_marry:divorce|<member>|<confirm|keep>`.
 * Only the member who asked can press them, for ten minutes after the question.
 */
module.exports = {
  customId: MARRY_DIVORCE_ID,
  run: async (client: Client, interaction: ButtonInteraction) => {
    if (!interaction.guild) return;

    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");
    const [, userId, answer] = interaction.customId.split("|");

    if (interaction.user.id !== userId) {
      return interaction.reply({
        embeds: [client.holder.embed.error(lang, t(client, lang, "marriage.divorce.not_yours"))],
        flags: MessageFlagsBitField.Flags.Ephemeral,
      });
    }

    await interaction.deferUpdate();
    const finish = (embed: EmbedBuilder) =>
      interaction.editReply({ embeds: [embed], components: [] });

    if (Date.now() - interaction.message.createdTimestamp > PROPOSAL_TTL_MS) {
      return finish(client.holder.embed.info(lang, t(client, lang, "marriage.divorce.expired"), interaction.guildId));
    }
    if (answer === "keep") {
      return finish(client.holder.embed.info(lang, t(client, lang, "marriage.divorce.kept"), interaction.guildId));
    }

    const settings = await readMarriageSettings(interaction.guild.id);
    const result = await divorce({
      guildId: interaction.guild.id,
      userId,
      cost: settings.divorce_cost,
    });

    if (!result.ok) {
      if (result.error === "insufficient") {
        const emoji = await currencyEmoji(client, guild);
        return finish(
          client.holder.embed.error(
            lang,
            t(client, lang, "marriage.divorce.insufficient", money(emoji, settings.divorce_cost)),
          ),
        );
      }
      return finish(
        client.holder.embed.error(lang, t(client, lang, "marriage.divorce.not_married")),
      );
    }

    const partnerId = partnerOf(result.marriage, userId) ?? userId;
    const text = t(client, lang, "marriage.divorce.done", `<@${userId}>`, `<@${partnerId}>`);

    await finish(client.holder.embed.success(lang, text));
    await setSpouseRole(interaction.guild, settings, [userId, partnerId], false);

    // The ex-spouse hears about it where everybody can see: the channel, and the announcements.
    const channel = interaction.channel;
    if (channel && "send" in channel) {
      await channel
        .send({
          content: `<@${partnerId}>`,
          embeds: [new EmbedBuilder().setColor(panelColor(client, interaction.guildId)).setDescription(text)],
          allowedMentions: { users: [partnerId] },
        })
        .catch(() => {});
    }
    await announceMarriage(client, interaction.guild, settings, lang, {
      description: text,
      skipChannelId: interaction.channelId,
    });
  },
} as Button;
