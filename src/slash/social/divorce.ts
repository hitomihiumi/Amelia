import type { SlashCommand } from "../../types/helpers";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ChatInputCommandInteraction,
  type Client,
  EmbedBuilder,
  MessageFlagsBitField,
} from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import {
  MARRY_DIVORCE_ID,
  findMarriage,
  partnerOf,
  readMarriageSettings,
} from "../../helpers/marriage";
import { currencyEmoji, money } from "../../helpers/money";
import { t } from "../../i18n/helpers";
import { panelColor } from "../../helpers/panelColor";

module.exports = {
  name: "divorce",
  description: "💔 End your marriage.",
  cooldown: 5,
  locale: {
    ru: "💔 Расторгнуть брак.",
    uk: "💔 Розірвати шлюб.",
  },
  options: [],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild) return;

    await interaction.deferReply({ flags: MessageFlagsBitField.Flags.Ephemeral });

    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");

    const marriage = await findMarriage(interaction.guild.id, interaction.user.id);
    const partnerId = marriage ? partnerOf(marriage, interaction.user.id) : null;
    if (!marriage || !partnerId) {
      return interaction.editReply({
        embeds: [client.holder.embed.error(lang, t(client, lang, "marriage.divorce.not_married"))],
      });
    }

    const settings = await readMarriageSettings(interaction.guild.id);
    const lines = [t(client, lang, "marriage.divorce.confirm", `<@${partnerId}>`)];
    if (settings.divorce_cost > 0) {
      const emoji = await currencyEmoji(client, guild);
      lines.push(
        t(client, lang, "marriage.divorce.confirm_cost", money(emoji, settings.divorce_cost)),
      );
    }

    const id = (answer: string) => `${MARRY_DIVORCE_ID}|${interaction.user.id}|${answer}`;
    await interaction.editReply({
      embeds: [
        new EmbedBuilder()
          .setColor(panelColor(client, interaction.guildId))
          .setDescription(`💔 ${lines.join("\n")}`),
      ],
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(id("confirm"))
            .setLabel(t(client, lang, "marriage.buttons.divorce"))
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId(id("keep"))
            .setLabel(t(client, lang, "marriage.buttons.keep"))
            .setEmoji("💞")
            .setStyle(ButtonStyle.Secondary),
        ),
      ],
    });
  },
} as SlashCommand;
