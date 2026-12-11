/**
 * The gear that exists, defined in code (see `docs/RPG.md`). A piece of gear is one of three kinds
 * (slots) in one of four rarities; the strength comes from the slot, the rarity and the upgrade,
 * so the entries below differ in name only. The names are in the locales (`rpg.items.<key>`).
 */

export const SLOTS = ["weapon", "amulet", "ring"] as const;
export type Slot = (typeof SLOTS)[number];

export const RARITIES = ["common", "rare", "epic", "legendary"] as const;
export type Rarity = (typeof RARITIES)[number];

/** How many differently named pieces there are for every slot and rarity. */
export const VARIANTS = 3;

export interface ItemDef {
  key: string;
  slot: Slot;
  rarity: Rarity;
}

export const CATALOG: ItemDef[] = SLOTS.flatMap((slot) =>
  RARITIES.flatMap((rarity) =>
    Array.from({ length: VARIANTS }, (_, i) => ({
      key: `${slot}_${rarity}_${i + 1}`,
      slot,
      rarity,
    })),
  ),
);

const BY_KEY = new Map(CATALOG.map((item) => [item.key, item]));

export function itemDef(key: string): ItemDef | undefined {
  return BY_KEY.get(key);
}

export function isSlot(value: unknown): value is Slot {
  return typeof value === "string" && (SLOTS as readonly string[]).includes(value);
}

/** The pieces sold in the armory: the common ones. */
export const STARTER_ITEMS: ItemDef[] = CATALOG.filter((item) => item.rarity === "common");

/** Materials: shards pay for every upgrade, cores are needed from +6. */
export const MATERIALS = ["shards", "cores"] as const;
export type MaterialKey = (typeof MATERIALS)[number];
