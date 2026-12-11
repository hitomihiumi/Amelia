import type { SelectMenu } from "../../types/helpers";
import type { Client, StringSelectMenuInteraction } from "discord.js";
import {
  RPG_INV_SELECT_ID,
  getSheet,
  inventoryView,
  itemView,
  rpgContext,
} from "../../helpers/rpg";

/** The menu of `/inventory`: `I_rpg_inv|<member>|<page>`, the value is the item to look at. */
module.exports = {
  customId: RPG_INV_SELECT_ID,
  run: async (client: Client, interaction: StringSelectMenuInteraction) => {
    const [, ownerId, pageText] = interaction.customId.split("|");
    const context = await rpgContext(client, interaction, ownerId);
    if (!context) return;

    await interaction.deferUpdate();
    const sheet = await getSheet(context.guildId, interaction.user.id);
    const page = Number(pageText) || 0;
    const item = sheet.items.find((candidate) => candidate.id === interaction.values[0]);

    await interaction.editReply(
      item
        ? itemView(client, context.lang, sheet, item, interaction.user.id, page, context.emoji)
        : inventoryView(client, context.lang, sheet, interaction.user.id, page, context.emoji),
    );
  },
} as SelectMenu;
