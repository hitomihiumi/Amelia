import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
  EmbedBuilder,
  StringSelectMenuBuilder,
} from "discord.js";
import { t } from "../../i18n/helpers";
import { money } from "../money";
import { type ItemDef, type MaterialKey, type Rarity, STARTER_ITEMS, type Slot } from "./catalog";
import { RPG, itemStat, requiredLevel, sellPrice, upgradeCost } from "./rules";
import type { Sheet } from "./service";

/** The inventory select menu, `I_rpg_inv|<member>|<page>`; the value is the item. */
export const RPG_INV_SELECT_ID = "I_rpg_inv";
/** Every button of the inventory, `I_rpg_btn|<member>|<action>|<argument>|<page>`. */
export const RPG_BUTTON_ID = "I_rpg_btn";
/** The armory select menu, `I_rpg_buy|<member>`; the value is the item to buy. */
export const RPG_BUY_SELECT_ID = "I_rpg_buy";

export const PAGE_SIZE = 25;

export const SLOT_EMOJI: Record<Slot, string> = { weapon: "⚔️", amulet: "📿", ring: "💍" };
export const RARITY_EMOJI: Record<Rarity, string> = {
  common: "⚪",
  rare: "🔵",
  epic: "🟣",
  legendary: "🟠",
};

type Item = Sheet["items"][number];
type View = { embeds: EmbedBuilder[]; components: ActionRowBuilder<any>[] };

export function itemName(client: Client, lang: string, key: string): string {
  return t(client, lang, `rpg.items.${key}` as any);
}

/** `+5 attack`, `+4.4% crit chance` for the item as it is now. */
export function statLine(
  client: Client,
  lang: string,
  slot: Slot,
  rarity: Rarity,
  upgrade: number,
): string {
  return t(client, lang, `rpg.statline.${slot}` as any, itemStat(slot, rarity, upgrade));
}

function label(client: Client, lang: string, item: Item): string {
  const plus = item.upgrade > 0 ? ` +${item.upgrade}` : "";
  return `${itemName(client, lang, item.key)}${plus}`;
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

/** The materials a price lists, `Shards ×6, Cores ×1`. */
export function costText(
  client: Client,
  lang: string,
  emoji: string,
  cost: { shards: number; cores: number; coins: number },
): string {
  const parts = [`${t(client, lang, "rpg.materials.shards")} ×${cost.shards}`];
  if (cost.cores > 0) parts.push(`${t(client, lang, "rpg.materials.cores")} ×${cost.cores}`);
  parts.push(money(emoji, cost.coins));
  return parts.join(", ");
}

export function missingText(
  client: Client,
  lang: string,
  materials: Record<MaterialKey, number>,
  cost: { shards: number; cores: number },
): string {
  const parts: string[] = [];
  if (materials.shards < cost.shards) {
    parts.push(`${t(client, lang, "rpg.materials.shards")} ×${cost.shards - materials.shards}`);
  }
  if (materials.cores < cost.cores) {
    parts.push(`${t(client, lang, "rpg.materials.cores")} ×${cost.cores - materials.cores}`);
  }
  return parts.join(", ");
}

function wealthLine(client: Client, lang: string, sheet: Sheet, emoji: string): string {
  return t(
    client,
    lang,
    "rpg.inventory.wealth",
    sheet.materials.shards,
    sheet.materials.cores,
    money(emoji, sheet.wallet),
  );
}

/** The list of the inventory, a page at a time, with the menu to pick an item. */
export function inventoryView(
  client: Client,
  lang: string,
  sheet: Sheet,
  userId: string,
  page: number,
  emoji: string,
): View {
  const pages = pageCount(sheet.items.length);
  const current = Math.min(Math.max(0, page), pages - 1);
  const slice = sheet.items.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  const embed = new EmbedBuilder()
    .setColor(client.holder.colors.info)
    .setTitle(`🎒 ${t(client, lang, "rpg.inventory.title")}`)
    .setFooter({
      text: `${t(client, lang, "rpg.inventory.page", current + 1, pages)} · ${sheet.items.length}/${RPG.inventoryLimit}`,
    });

  if (sheet.items.length === 0) {
    embed.setDescription(
      `${t(client, lang, "rpg.inventory.empty")}\n\n${wealthLine(client, lang, sheet, emoji)}`,
    );
    return { embeds: [embed], components: [] };
  }

  const lines = slice.map((item) => {
    const worn = item.equippedSlot ? ` · *${t(client, lang, "rpg.inventory.worn")}*` : "";
    return (
      `${SLOT_EMOJI[item.def.slot]}${RARITY_EMOJI[item.def.rarity]} **${label(client, lang, item)}**` +
      ` · ${statLine(client, lang, item.def.slot, item.def.rarity, item.upgrade)}${worn}`
    );
  });
  embed.setDescription(`${lines.join("\n")}\n\n${wealthLine(client, lang, sheet, emoji)}`);

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${RPG_INV_SELECT_ID}|${userId}|${current}`)
    .setPlaceholder(t(client, lang, "rpg.inventory.select"))
    .addOptions(
      slice.map((item) => ({
        label: label(client, lang, item).slice(0, 100),
        description: `${t(client, lang, `rpg.rarities.${item.def.rarity}` as any)} · ${t(client, lang, `rpg.slots.${item.def.slot}` as any)}`,
        value: item.id,
        emoji: SLOT_EMOJI[item.def.slot],
      })),
    );

  const components: ActionRowBuilder<any>[] = [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
  ];
  if (pages > 1) {
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${RPG_BUTTON_ID}|${userId}|page|${current - 1}|${current}`)
          .setLabel(t(client, lang, "rpg.inventory.buttons.prev"))
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(current === 0),
        new ButtonBuilder()
          .setCustomId(`${RPG_BUTTON_ID}|${userId}|page|${current + 1}|${current}`)
          .setLabel(t(client, lang, "rpg.inventory.buttons.next"))
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(current >= pages - 1),
      ),
    );
  }
  return { embeds: [embed], components };
}

function button(
  client: Client,
  lang: string,
  userId: string,
  action: string,
  arg: string,
  page: number,
  key: string,
  style: ButtonStyle,
  disabled = false,
): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId(`${RPG_BUTTON_ID}|${userId}|${action}|${arg}|${page}`)
    .setLabel(t(client, lang, `rpg.inventory.buttons.${key}` as any))
    .setStyle(style)
    .setDisabled(disabled);
}

/** One item with what can be done to it. */
export function itemView(
  client: Client,
  lang: string,
  sheet: Sheet,
  item: Item,
  userId: string,
  page: number,
  emoji: string,
): View {
  const { slot, rarity } = item.def;
  const now = statLine(client, lang, slot, rarity, item.upgrade);
  const atMax = item.upgrade >= RPG.maxUpgrade;
  const bonus = atMax
    ? now
    : `${now}\n-# ${t(client, lang, "rpg.inventory.detail.bonus_next", statLine(client, lang, slot, rarity, item.upgrade + 1))}`;
  const worn = Boolean(item.equippedSlot);
  const required = requiredLevel(rarity, item.upgrade);

  const embed = new EmbedBuilder()
    .setColor(client.holder.colors.info)
    .setTitle(`${SLOT_EMOJI[slot]}${RARITY_EMOJI[rarity]} ${label(client, lang, item)}`)
    .addFields(
      {
        name: t(client, lang, "rpg.inventory.detail.slot"),
        value: t(client, lang, `rpg.slots.${slot}` as any),
        inline: true,
      },
      {
        name: t(client, lang, "rpg.inventory.detail.rarity"),
        value: t(client, lang, `rpg.rarities.${rarity}` as any),
        inline: true,
      },
      {
        name: t(client, lang, "rpg.inventory.detail.upgrade"),
        value: `+${item.upgrade} / +${RPG.maxUpgrade}`,
        inline: true,
      },
      { name: t(client, lang, "rpg.inventory.detail.bonus"), value: bonus, inline: true },
      {
        name: t(client, lang, "rpg.inventory.detail.requirement"),
        value: `${required}${sheet.character.level < required ? " ⚠️" : ""}`,
        inline: true,
      },
      {
        name: t(client, lang, "rpg.inventory.detail.worn"),
        value: t(client, lang, worn ? "rpg.inventory.detail.yes" : "rpg.inventory.detail.no"),
        inline: true,
      },
      {
        name: t(client, lang, "rpg.inventory.detail.cost"),
        value: atMax
          ? t(client, lang, "rpg.inventory.detail.max")
          : costText(client, lang, emoji, upgradeCost(rarity, item.upgrade)),
      },
    )
    .setFooter({ text: wealthLine(client, lang, sheet, emoji) });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    worn
      ? button(client, lang, userId, "unequip", item.id, page, "unequip", ButtonStyle.Secondary)
      : button(client, lang, userId, "equip", item.id, page, "equip", ButtonStyle.Success),
    button(client, lang, userId, "upgrade", item.id, page, "upgrade", ButtonStyle.Primary, atMax),
    button(client, lang, userId, "sellask", item.id, page, "sell", ButtonStyle.Danger, worn),
    button(client, lang, userId, "back", "0", page, "back", ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
}

/** The question before an item is sold. */
export function sellView(
  client: Client,
  lang: string,
  item: Item,
  userId: string,
  page: number,
  emoji: string,
): View {
  const embed = client.holder.embed.info(
    lang,
    t(
      client,
      lang,
      "rpg.inventory.sell_question",
      `**${label(client, lang, item)}**`,
      money(emoji, sellPrice(item.def.rarity)),
    ),
  );
  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button(client, lang, userId, "sell", item.id, page, "sell_confirm", ButtonStyle.Danger),
        button(client, lang, userId, "item", item.id, page, "cancel", ButtonStyle.Secondary),
      ),
    ],
  };
}

/** The starter gear on sale. */
export function armoryView(
  client: Client,
  lang: string,
  userId: string,
  price: number,
  emoji: string,
): View {
  const line = (def: ItemDef) =>
    `${SLOT_EMOJI[def.slot]} **${itemName(client, lang, def.key)}** · ${statLine(client, lang, def.slot, def.rarity, 0)}`;

  const embed = new EmbedBuilder()
    .setColor(client.holder.colors.info)
    .setTitle(`🛒 ${t(client, lang, "rpg.armory.title")}`)
    .setDescription(
      `${t(client, lang, "rpg.armory.description", money(emoji, price))}\n\n${STARTER_ITEMS.map(line).join("\n")}`,
    );

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${RPG_BUY_SELECT_ID}|${userId}`)
    .setPlaceholder(t(client, lang, "rpg.armory.select"))
    .addOptions(
      STARTER_ITEMS.map((def) => ({
        label: itemName(client, lang, def.key).slice(0, 100),
        description: statLine(client, lang, def.slot, def.rarity, 0),
        value: def.key,
        emoji: SLOT_EMOJI[def.slot],
      })),
    );
  return {
    embeds: [embed],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  };
}
