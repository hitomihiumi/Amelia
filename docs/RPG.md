# RPG

A small RPG on every server: a character with a level, three slots of gear, materials and upgrades. Off by
default; a server turns it on with `/setting rpg`. The raid boss ([BOSS.md](./BOSS.md)) gives out the experience, the
shards and cores and the better gear; the armory sells the common starter gear.

| Command            | What it does                                                                    |
| ------------------ | ------------------------------------------------------------------------------- |
| `/character [user]`| A card of the character: level, experience, worn gear and stats.                |
| `/inventory`       | Your gear (private): wear, take off, upgrade and sell it with buttons.          |
| `/armory`          | Starter gear for coins (private select menu).                                   |
| `/setting rpg`     | Shows and changes the settings below.                                           |

The three commands are top-level (the `rpg` category is `standalone`). The spec called the shop `/shop rpg`;
`/eco shop` is already the role shop, so the armory has a command of its own.

## Settings (per server)

Stored in `Guild.rpgSettings` (`normalizeRpgSettings`, `src/types/helpers/RpgSchema.ts`).

| Setting       | Option          | Default | Meaning                                                                 |
| ------------- | --------------- | ------- | ----------------------------------------------------------------------- |
| enabled       | `enabled`       | off     | Characters, gear and (later) bosses.                                    |
| fallback_cap  | `fallback_cap`  | 20      | The highest level when the server's level system is off (5–200).        |
| starter_price | `starter_price` | 300     | What a piece of starter gear costs in the armory (1–1 000 000).         |

## Rules

All numbers are in `RPG` (`src/helpers/rpg/rules.ts`) and the catalog is in `catalog.ts`.

- **Character.** One per member per server, created on first use. Level from 1; experience to the next level is
  `200 + 150 × level`.
- **Level cap.** `max(5, 2 × level in the chat level system)`; `fallback_cap` when the level system is off. The
  level never goes down. At the cap the experience keeps adding up and is spent when the cap rises (looking at the
  character or granting experience settles it).
- **Gear.** Three slots, four rarities, three names for each: 36 items (`weapon_epic_2`…; the names are in
  `rpg.items.*`). Gear belongs to the character: it cannot be traded.

  | Slot   | Stat        | Common | Rare | Epic | Legendary |
  | ------ | ----------- | ------ | ---- | ---- | --------- |
  | weapon | attack      | +5     | +12  | +25  | +45       |
  | amulet | crit chance | +2 %   | +4 % | +7 % | +10 %     |
  | ring   | luck        | +5 %   | +10 %| +18 %| +30 %     |

- **Upgrades.** Up to +10, never lost, +10 % of the item's base stat each. Going to level *n* costs
  `n × (2 + r)` shards, `100 × n × (1 + r)` coins (`r` = 0…3 for common…legendary) and, from +6,
  `n − 5` cores. Nothing is rolled: the same click always gives the same result.
- **Level needed.** `1 / 5 / 10 / 20` by rarity, plus 2 for every upgrade. It is checked when wearing an item and
  when upgrading it (the upgrade needs the level of the item *after* it).
- **Stats.** Base crit chance 5 %, a critical hit does ×1.5. A message will hit for `10 + attack + level`; the
  card shows the average with critical hits counted.
- **Armory.** Sells the common pieces for `starter_price`. A piece can be sold back for 40 % of the base price of
  its rarity (300 / 1500 / 6000 / 20000); upgrades are not paid back, a worn piece cannot be sold.
- **Inventory.** At most 60 items.

## Where the code is

| What                             | Where                                                         |
| -------------------------------- | ------------------------------------------------------------- |
| Rules and formulas (pure)        | `src/helpers/rpg/rules.ts`, `catalog.ts`                      |
| Database operations              | `src/helpers/rpg/service.ts`                                  |
| Screens (embeds, buttons, menus) | `src/helpers/rpg/panel.ts`, `src/components/**/rpg_*.ts`      |
| Card                             | `src/helpers/canvas/CharacterCard.tsx`, `scripts/canvas/character.ts` |

Buttons and menus carry the id of the member they belong to; somebody else pressing them is told it is not their
inventory.

## Data

Tables `RpgCharacter`, `RpgItem`, `RpgMaterial` (see [DATABASE.md](./DATABASE.md)).

- Money moves through `debitWallet` / `creditWallet`; materials through one conditional `UPDATE … qty >= n`, and
  both are guarded by `CHECK` constraints, so nothing can go below zero even if a check is missed.
- Every change of one member's gear, materials or level runs in one transaction under a per-member advisory lock
  (`pg_advisory_xact_lock`); an upgrade also updates the item conditionally on the upgrade it read, so two clicks
  at once pay for one upgrade.
- What is worn is `RpgItem.equippedSlot`, unique per (`guildId`, `userId`, `equippedSlot`): the database allows
  one item per slot.

Tests: `test/rpg.rules.test.ts`, `test/rpg.card.test.ts` and, with `AMELIA_TEST_DATABASE_URL`, `test/rpg.db.test.ts`
(concurrent purchases, upgrades, sales, experience).

The RPG settings (enable, level cap, starter price) are also on the **RPG** page of the dashboard; see
[BOSS.md](./BOSS.md#dashboard).
