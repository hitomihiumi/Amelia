# Raid boss

A boss appears on the server; everybody hits it with messages in chat, and it either falls or flees. It feeds
the [RPG](./RPG.md): it is the source of experience, shards, cores and the better gear. Off by default; it needs
both its own switch and the RPG's (`/setting boss`, `/setting rpg`). The decisions behind it are in
[RPG_BOSS.md](./RPG_BOSS.md).

| Command                  | Who            | What it does                                                          |
| ------------------------ | -------------- | --------------------------------------------------------------------- |
| `/boss status`           | everyone       | The boss that is here: HP, time, best fighters, your damage.          |
| `/boss spawn [boss] [custom]` | Manage Server | Calls a boss now: a built-in one, a custom one by name, or a random one. |
| `/boss stop`             | Manage Server  | Ends the fight with no rewards.                                       |
| `/setting boss`          | Manage Server  | Switch, channel, pinged role, reward role and its days. The rest is on the website. |

## Life of a fight

`active → won | escaped | stopped`. One fight per server, enforced by a partial unique index on `BossFight`
(`WHERE status = 'active'`). The message of the boss (an embed and a card) is posted in the announcement channel
(or, for `/boss spawn`, in the channel the command was used in when none is set).

- **Won.** The hit that brings the HP to zero ends the fight in the same transaction (`applyDamage`).
- **Escaped.** When `endsAt` passes (24 h by default) the scheduler's `expireDueFights` turns it into `escaped` with
  one conditional `UPDATE`. A kill and the deadline at the same moment end it one way only: `applyDamage` locks the
  fight row and refuses damage after the deadline.
- **Stopped.** `/boss stop`; nothing is paid.
- **Paid.** `payoutFight` first sets `rewardedAt` with a conditional `UPDATE … WHERE rewardedAt IS NULL`, then pays
  everybody in the same transaction. However many callers there are (the pump, the minute tick, a restart that
  finds an unpaid fight), one pays.

## Damage

A message counts when all of these hold (`trackBossMessage`, `messageAllowed`):

- the author is not a bot, and the message is not a command;
- its channel (a thread counts as its parent) is not on the blacklist and, if there is a whitelist, is on it;
- the author has no role from the role blacklist;
- it is at least `min_length` (8) characters long, **not counting spaces, links, mentions and custom emoji**;
- `cooldown_s` (15) seconds passed since this member's last counted message;
- it is not the same text (ignoring case and spaces) as their previous counted message;
- the member did not already deal `contribution_cap_percent` (25 %) of the boss's HP.

A hit is `10 + attack + RPG level`; with the chance of the amulet (5 % + bonus) it is a critical hit, ×1.5. **The
length of the text does not change the damage.** Deleting a message does not take the damage back.

Hits go into a memory buffer and `flushBossDamage` writes them every 5 seconds, one transaction per fighter, which
cuts the damage to the HP that is left and to the cap. A restart loses a few seconds of damage.

## HP scaling

`HP = base × clamp(active / 20, 0.5 … 5)` where *active* is the number of different members with a counted message
in the last 7 days (`activity.ts`). It is kept in Redis, one HyperLogLog per server and day with an 8-day TTL
(approximate, within about 1 %; the spec said sets, a HyperLogLog costs a few kilobytes however big the server is).
With nothing counted a server counts as 20 active members.

| Tier   | HP at 20 active | Pool  | RPG experience |
| ------ | --------------- | ----- | -------------- |
| light  | 5 000           | 2 000 | 100            |
| medium | 12 000          | 5 000 | 250            |
| heavy  | 30 000          | 12 000| 600            |

There are three built-in bosses, one per tier (King Slime, Iron Golem, Ancient Dragon), and a server can make
its own (`BossDef`, 3 of them, 10 with Premium; made on the website).

## Rewards

Only members who dealt at least `participation_permille` (0.5 %) of the HP are paid. Numbers: `BOSS` in
`src/helpers/boss/rules.ts`.

**Coins** (pool *P*), when the boss is won:

- 70 % in proportion to the damage;
- 15 % to the top three (10 : 3 : 2);
- 5 % to the member who struck the last hit (if they took part enough);
- 10 % equally to all participants;
- nobody gets more than 30 % of *P*; what the cap cuts off, or rounding leaves, is not paid.

The four shares are settings; if they do not add up to 100 the defaults are used.

**When the boss flees:** `escape_percent` (40 %) of *P*, in proportion to the damage; half the shards and the
experience; no cores, no items, no top three, no last hit, no role.

**Besides coins**, for a participant with damage share *s*:

- shards: `3 + s × (20 | 40 | 80)` by tier;
- cores: a heavy boss, won: chance `min(0.9, 0.2 + s)` for one;
- an item: chance `0.2 × (1 + luck %) × (0.5 + 5 s) × 1.5`, at most 95 %, rarity by tier
  (light 70/25/5/0, medium 50/35/13/2, heavy 30/40/22/8 for common/rare/epic/legendary). A full inventory turns
  the item into the coins the armory would pay for it;
- RPG experience: `tier XP × (0.25 + 0.75 × min(1, 10 s))`, ×1.5 when won, ×0.5 when fled. It is RPG experience,
  not chat-level experience;
- the best fighter of a won fight gets the reward role for `role_days` (7): a `BossRoleGrant` row is written in the
  payout transaction, the role is given afterwards, and the minute tick takes it back when it expires.

A wallet that cannot hold the coins stays as it was and the record (`BossReward`) says 0 coins were paid.

## The message

An embed (HP bar, time left as a live timestamp, top 5, the last hits, the pool) and a card (`BossCard`, picture or
emblem, HP bar, top 3). It is redrawn at most every `update_interval_s` (15) seconds and only when there was
damage, and at once when the fight ends. A message that was deleted is forgotten and the fight goes on; the result
goes to the channel of the fight, else to the announcement channel. A role may be pinged on appearing and winning.

## Schedule

`schedule_days` (0 = Sunday) at `schedule_hour`, in the time of `utc_offset`. Checked every minute; the slot of the
hour is taken with a conditional `UPDATE` of `Guild.bossLastSlot`, so two checks (or a restart) send one boss. A boss
still alive makes the slot pass. A random enabled boss is sent. It needs the announcement channel.

## Settings

`Guild.bossSettings` (`normalizeBossSettings`, `src/types/helpers/BossSchema.ts`); every number is clamped.

| Setting | Default | |
| --- | --- | --- |
| `enabled`, `announce_channel`, `ping_role` | off, none, none | |
| `channels_whitelist`, `channels_blacklist`, `roles_blacklist` | empty | up to 25 each |
| `schedule_days`, `schedule_hour`, `utc_offset` | none, 18, 0 | |
| `duration_hours` | 24 | 1–168 |
| `cooldown_s`, `min_length` | 15, 8 | |
| `contribution_cap_percent`, `participation_permille` | 25, 5 | |
| `share_proportional/top3/last_hit/equal`, `escape_percent` | 70/15/5/10, 40 | |
| `role_id`, `role_days` | none, 7 | |
| `update_interval_s` | 15 | 5–120 |
| `builtin` | all three | the built-in bosses that may appear |

`/setting boss` changes the switch, channel, pinged role, reward role and its days; the website changes the rest
(stage 3).

## Data

`BossDef`, `BossFight`, `BossDamage`, `BossReward`, `BossRoleGrant` and the columns `Guild.bossSettings`,
`Guild.bossLastSlot` (see [DATABASE.md](./DATABASE.md)). `CHECK` constraints keep `status`, `hp` and the amounts in
range.

Differences from the spec: the picture of a custom boss is stored in `BossDef.image` (bytes) instead of an
`imageId`; the last schedule slot is a column of `Guild`, so saving the settings cannot overwrite it.

## Where the code is

| What | Where |
| --- | --- |
| Pure rules (HP, damage, shares, loot, schedule) | `src/helpers/boss/rules.ts` |
| Database (damage, ending, payout) | `src/helpers/boss/service.ts` |
| Counting messages | `src/helpers/boss/tracker.ts`, `activity.ts`; hook in `events/guild/messageCreate.ts` |
| Messages, spawning, concluding, schedule | `src/helpers/boss/runtime.ts`, `panel.ts`; started by `handlers/bossRuntime.ts` |
| Card | `src/helpers/canvas/BossCard.tsx`, `scripts/canvas/boss.ts` |
| Commands | `src/slash/boss/*`, `src/slash/setting/boss.ts` |

Tests: `test/boss.rules.test.ts`, `test/boss.card.test.ts`, and with `AMELIA_TEST_DATABASE_URL` `test/boss.db.test.ts`
(one fight per server, many members hitting at once, a kill against the deadline, one payout among many, a full
inventory and a full wallet).

## Dashboard

Three pages in the **Engagement** section of the dashboard (repository `Amelia-dashboard`):

- **RPG** (`/rpg`): enable, the level cap without the level system, the price of starter gear.
- **Raid boss** (`/boss`): every setting from `Guild.bossSettings` — channel, ping role, duration, schedule (days, hour,
  UTC offset), what counts as a hit (channel allow/deny lists, role deny list, cooldown, minimum length, per-member cap),
  reward shares (must add up to 100), escape share, participation threshold, reward role, update interval.
- **Bosses** (`/bosses`): switch the built-in bosses on and off and manage custom bosses (name, tier, HP, pool, picture,
  on/off). The limit is 3 custom bosses, 10 with Premium; it is checked again in a transaction on the server.
  Pictures are cut to 440×440 and stored as WebP in `BossDef.image`.

The dashboard keeps its own copy of the settings validation (`src/lib/db/types/Boss.ts`); both sides clamp values to the
same ranges, so a hand-edited row cannot break a fight.
