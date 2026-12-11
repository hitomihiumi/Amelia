import { type Rarity, RARITIES, type Slot } from "./catalog";

/** Every number of the RPG in one place, so the balance can be changed without touching the logic. */
export const RPG = {
  maxUpgrade: 10,
  inventoryLimit: 60,
  /** The share of the stat every upgrade adds. */
  upgradeBonus: 0.1,
  baseCritChance: 5,
  critMultiplier: 1.5,
  /** Damage of a message before gear and level. */
  baseDamage: 10,
  /** Level of the character a member needs: the first number is for the item as found. */
  requiredLevel: { common: 1, rare: 5, epic: 10, legendary: 20 } satisfies Record<Rarity, number>,
  levelsPerUpgrade: 2,
  /** What the stat of an item of this slot is at +0. */
  stat: {
    weapon: { common: 5, rare: 12, epic: 25, legendary: 45 },
    amulet: { common: 2, rare: 4, epic: 7, legendary: 10 },
    ring: { common: 5, rare: 10, epic: 18, legendary: 30 },
  } satisfies Record<Slot, Record<Rarity, number>>,
  /** The price of an item in the armory's terms; selling pays `sellShare` of it. */
  basePrice: { common: 300, rare: 1500, epic: 6000, legendary: 20000 } satisfies Record<
    Rarity,
    number
  >,
  sellShare: 0.4,
  coreFrom: 6,
  /** The lowest level cap there is (a member of level 1 still has 5). */
  minCap: 5,
};

export function rarityIndex(rarity: Rarity): number {
  return RARITIES.indexOf(rarity);
}

/** The level a character needs to wear an item of this rarity upgraded to `upgrade`. */
export function requiredLevel(rarity: Rarity, upgrade: number): number {
  return RPG.requiredLevel[rarity] + RPG.levelsPerUpgrade * upgrade;
}

/** The stat of an item: its base value for the slot and rarity, +10 % for every upgrade. */
export function itemStat(slot: Slot, rarity: Rarity, upgrade: number): number {
  const value = RPG.stat[slot][rarity] * (1 + RPG.upgradeBonus * upgrade);
  // Rounded to a tenth so a +7 amulet reads 6.8 and not 6.800000000000001.
  return Math.round(value * 10) / 10;
}

/** What upgrading from `upgrade` to `upgrade + 1` costs. */
export function upgradeCost(
  rarity: Rarity,
  upgrade: number,
): {
  shards: number;
  cores: number;
  coins: number;
  level: number;
} {
  const n = upgrade + 1;
  const r = rarityIndex(rarity);
  return {
    shards: n * (2 + r),
    cores: n >= RPG.coreFrom ? n - (RPG.coreFrom - 1) : 0,
    coins: 100 * n * (1 + r),
    level: requiredLevel(rarity, n),
  };
}

export function sellPrice(rarity: Rarity): number {
  return Math.floor(RPG.basePrice[rarity] * RPG.sellShare);
}

/** Experience a character needs to go from `level` to the next. */
export function xpToNext(level: number): number {
  return 200 + 150 * level;
}

/**
 * The highest level a member can reach: twice their level in the level system. A server without
 * the level system uses the fixed cap of its settings.
 */
export function levelCap(chatLevel: number, levelsEnabled: boolean, fallbackCap: number): number {
  if (!levelsEnabled) return fallbackCap;
  return Math.max(RPG.minCap, 2 * Math.max(0, Math.floor(chatLevel)));
}

/**
 * Add experience and level up as far as the cap allows. At the cap the experience keeps adding up
 * (it counts when the cap rises); a level is never lost.
 */
export function applyXp(
  level: number,
  xp: number,
  gained: number,
  cap: number,
): { level: number; xp: number; levelsGained: number } {
  let nextLevel = level;
  let nextXp = Math.max(0, xp) + Math.max(0, gained);
  while (nextLevel < cap && nextXp >= xpToNext(nextLevel)) {
    nextXp -= xpToNext(nextLevel);
    nextLevel++;
  }
  // The column is a 32-bit integer.
  nextXp = Math.min(nextXp, 2_000_000_000);
  return { level: nextLevel, xp: nextXp, levelsGained: nextLevel - level };
}

export interface GearPiece {
  slot: Slot;
  rarity: Rarity;
  upgrade: number;
}

export interface CharacterStats {
  /** Added to the damage of a message. */
  attack: number;
  /** Chance of a critical hit, in percent. */
  critChance: number;
  critMultiplier: number;
  /** Raises the chance of an item dropping, in percent. */
  luck: number;
}

/** What the worn gear adds up to. */
export function characterStats(worn: GearPiece[]): CharacterStats {
  const stats: CharacterStats = {
    attack: 0,
    critChance: RPG.baseCritChance,
    critMultiplier: RPG.critMultiplier,
    luck: 0,
  };
  for (const piece of worn) {
    const value = itemStat(piece.slot, piece.rarity, piece.upgrade);
    if (piece.slot === "weapon") stats.attack += value;
    if (piece.slot === "amulet") stats.critChance += value;
    if (piece.slot === "ring") stats.luck += value;
  }
  stats.attack = Math.round(stats.attack * 10) / 10;
  stats.critChance = Math.min(100, Math.round(stats.critChance * 10) / 10);
  stats.luck = Math.round(stats.luck * 10) / 10;
  return stats;
}

/** The damage of one hit before a critical roll: `10 + attack + level`. */
export function baseHitDamage(level: number, attack: number): number {
  return Math.floor(RPG.baseDamage + attack + level);
}

/** The average damage of a hit, counting the critical ones; shown on the card. */
export function averageHitDamage(level: number, stats: CharacterStats): number {
  const base = baseHitDamage(level, stats.attack);
  const chance = stats.critChance / 100;
  return Math.round(base * (1 + chance * (stats.critMultiplier - 1)));
}
