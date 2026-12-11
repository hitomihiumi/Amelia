import type { Button } from "../../types/helpers";
import { type ButtonInteraction, type Client, MessageFlagsBitField } from "discord.js";
import { money } from "../../helpers/money";
import {
  RPG_BUTTON_ID,
  equipItem,
  getSheet,
  inventoryView,
  itemName,
  itemView,
  missingText,
  rpgContext,
  sellItem,
  sellView,
  unequipItem,
  upgradeItem,
} from "../../helpers/rpg";
import { t } from "../../i18n/helpers";

/**
 * Every button of `/inventory`: `I_rpg_btn|<member>|<action>|<argument>|<page>`.
 * Actions: `page`, `back`, `item`, `equip`, `unequip`, `upgrade`, `sellask`, `sell`.
 */
module.exports = {
  customId: RPG_BUTTON_ID,
  run: async (client: Client, interaction: ButtonInteraction) => {
    const [, ownerId, action, arg, pageText] = interaction.customId.split("|");
    const context = await rpgContext(client, interaction, ownerId);
    if (!context || !interaction.guild) return;

    const { lang, emoji, guildId } = context;
    const userId = interaction.user.id;
    const page = Number(pageText) || 0;

    await interaction.deferUpdate();

    const notify = (kind: "success" | "error", text: string) =>
      interaction.followUp({
        embeds: [client.holder.embed[kind](lang, text)],
        flags: MessageFlagsBitField.Flags.Ephemeral,
      });

    let notice: Promise<unknown> | null = null;
    let backToList = action === "page" || action === "back";
    let target = Number(arg);

    if (action === "equip") {
      const before = await getSheet(guildId, userId);
      const item = before.items.find((candidate) => candidate.id === arg);
      const result = await equipItem(guildId, userId, arg);
      const name = item ? `**${itemName(client, lang, item.key)}**` : "";
      notice = result.ok
        ? notify("success", t(client, lang, "rpg.messages.equipped", name))
        : notify(
            "error",
            result.error === "level_too_low"
              ? t(
                  client,
                  lang,
                  "rpg.messages.level_too_low",
                  result.required ?? 0,
                  before.character.level,
                )
              : t(client, lang, `rpg.messages.${result.error}` as any),
          );
    } else if (action === "unequip") {
      const before = await getSheet(guildId, userId);
      const item = before.items.find((candidate) => candidate.id === arg);
      const done = await unequipItem(guildId, userId, arg);
      notice = done
        ? notify(
            "success",
            t(
              client,
              lang,
              "rpg.messages.unequipped",
              `**${item ? itemName(client, lang, item.key) : ""}**`,
            ),
          )
        : notify("error", t(client, lang, "rpg.messages.not_found"));
    } else if (action === "upgrade") {
      const before = await getSheet(guildId, userId);
      const item = before.items.find((candidate) => candidate.id === arg);
      const result = await upgradeItem(guildId, userId, arg);
      const name = item ? `**${itemName(client, lang, item.key)}**` : "";
      if (result.ok) {
        notice = notify("success", t(client, lang, "rpg.messages.upgraded", name, result.upgrade));
      } else if (result.error === "level_too_low") {
        notice = notify(
          "error",
          t(
            client,
            lang,
            "rpg.messages.level_too_low",
            result.cost?.level ?? 0,
            before.character.level,
          ),
        );
      } else if (result.error === "insufficient_coins") {
        notice = notify(
          "error",
          t(client, lang, "rpg.messages.insufficient_coins", money(emoji, result.cost?.coins ?? 0)),
        );
      } else if (result.error === "insufficient_materials" && result.cost) {
        notice = notify(
          "error",
          t(
            client,
            lang,
            "rpg.messages.insufficient_materials",
            missingText(client, lang, before.materials, result.cost),
          ),
        );
      } else if (result.error === "max") {
        notice = notify("error", t(client, lang, "rpg.messages.max", name));
      } else {
        notice = notify(
          "error",
          t(
            client,
            lang,
            `rpg.messages.${result.error === "not_found" ? "not_found" : "busy"}` as any,
          ),
        );
      }
    } else if (action === "sell") {
      const before = await getSheet(guildId, userId);
      const item = before.items.find((candidate) => candidate.id === arg);
      const result = await sellItem(guildId, userId, arg);
      backToList = true;
      if (result.ok) {
        notice = notify(
          "success",
          t(
            client,
            lang,
            "rpg.messages.sold",
            `**${item ? itemName(client, lang, item.key) : ""}**`,
            money(emoji, result.price),
          ),
        );
      } else {
        const key = result.error === "equipped" ? "sell_equipped" : result.error;
        notice = notify("error", t(client, lang, `rpg.messages.${key}` as any));
      }
    }

    const sheet = await getSheet(guildId, userId);
    const item = sheet.items.find((candidate) => candidate.id === arg);

    let view: ReturnType<typeof inventoryView>;
    if (action === "page") {
      view = inventoryView(
        client,
        lang,
        sheet,
        userId,
        Number.isFinite(target) ? target : 0,
        emoji,
      );
    } else if (action === "sellask" && item) {
      view = sellView(client, lang, item, userId, page, emoji);
    } else if (!backToList && item) {
      view = itemView(client, lang, sheet, item, userId, page, emoji);
    } else {
      view = inventoryView(client, lang, sheet, userId, page, emoji);
    }

    await interaction.editReply(view);
    if (notice) await notice;
  },
} as Button;
