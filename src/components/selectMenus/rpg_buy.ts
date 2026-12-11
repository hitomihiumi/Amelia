import type { SelectMenu } from "../../types/helpers";
import { type Client, MessageFlagsBitField, type StringSelectMenuInteraction } from "discord.js";
import { money } from "../../helpers/money";
import { RPG, RPG_BUY_SELECT_ID, buyStarter, itemName, rpgContext } from "../../helpers/rpg";
import { t } from "../../i18n/helpers";

/** The menu under `/armory`: `I_rpg_buy|<member>`, the value is the item to buy. */
module.exports = {
  customId: RPG_BUY_SELECT_ID,
  run: async (client: Client, interaction: StringSelectMenuInteraction) => {
    const [, ownerId] = interaction.customId.split("|");
    const context = await rpgContext(client, interaction, ownerId);
    if (!context || !interaction.guild) return;

    const { lang, emoji, settings } = context;
    const key = interaction.values[0];
    const result = await buyStarter(
      interaction.guild.id,
      interaction.user.id,
      key,
      settings.starter_price,
    );

    const tell = (kind: "success" | "error", text: string) =>
      interaction.reply({
        embeds: [client.holder.embed[kind](lang, text)],
        flags: MessageFlagsBitField.Flags.Ephemeral,
      });

    if (result.ok) {
      return tell(
        "success",
        t(
          client,
          lang,
          "rpg.messages.bought",
          `**${itemName(client, lang, key)}**`,
          money(emoji, result.price),
        ),
      );
    }
    if (result.error === "insufficient") {
      return tell(
        "error",
        t(client, lang, "rpg.messages.insufficient_coins", money(emoji, settings.starter_price)),
      );
    }
    if (result.error === "full")
      return tell("error", t(client, lang, "rpg.messages.full", RPG.inventoryLimit));
    return tell("error", t(client, lang, "rpg.messages.unknown"));
  },
} as SelectMenu;
