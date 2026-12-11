import type { SlashCommand } from "../../types/helpers";
import { type ChatInputCommandInteraction, type Client, MessageFlagsBitField } from "discord.js";
import { defaultPermissions } from "../../helpers";
import { armoryView, rpgContext } from "../../helpers/rpg";

module.exports = {
  name: "armory",
  description: "🛒 Buy starter gear.",
  cooldown: 3,
  locale: {
    ru: "🛒 Купить стартовую экипировку.",
    uk: "🛒 Купити стартове екіпірування.",
  },
  options: [],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    const context = await rpgContext(client, interaction);
    if (!context) return;

    await interaction.reply({
      ...armoryView(
        client,
        context.lang,
        interaction.user.id,
        context.settings.starter_price,
        context.emoji,
      ),
      flags: MessageFlagsBitField.Flags.Ephemeral,
    });
  },
} as SlashCommand;
