import type { SlashCommand } from "../../types/helpers";
import { type ChatInputCommandInteraction, type Client, MessageFlagsBitField } from "discord.js";
import { defaultPermissions } from "../../helpers";
import { getSheet, inventoryView, rpgContext } from "../../helpers/rpg";

module.exports = {
  name: "inventory",
  description: "🎒 Your gear: wear, upgrade and sell it.",
  cooldown: 3,
  locale: {
    ru: "🎒 Ваша экипировка: надеть, улучшить, продать.",
    uk: "🎒 Ваше екіпірування: вдягнути, вдосконалити, продати.",
  },
  options: [],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    const context = await rpgContext(client, interaction);
    if (!context) return;

    // Private: the buttons belong to the one who opened it.
    await interaction.deferReply({ flags: MessageFlagsBitField.Flags.Ephemeral });
    const sheet = await getSheet(context.guildId, interaction.user.id);
    await interaction.editReply(
      inventoryView(client, context.lang, sheet, interaction.user.id, 0, context.emoji),
    );
  },
} as SlashCommand;
