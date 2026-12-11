# Transfers

Members send money to each other with `/eco pay user amount`. It is off by default; every server turns it
on itself with `/setting transfers`.

> The money is the virtual currency of the server (the wallet, the same as `/eco work` pays into). It has
> nothing to do with real money.

## Settings (per server)

Stored in `Guild.transferSettings` (one JSON column, read through `normalizeTransferSettings`).
`/setting transfers` shows them and changes the ones you pass.

| Setting       | Option        | Default | Bounds                 |
| ------------- | ------------- | ------- | ---------------------- |
| enabled       | `enabled`     | off     |                        |
| min_amount    | `min`         | 1       | 1 – 1 000 000 000      |
| max_amount    | `max`         | 0       | 0 (no limit) – 1e9     |
| fee_percent   | `fee`         | 0       | 0 – 50                 |
| daily_limit   | `daily_limit` | 0       | 0 (no limit) – 1e9     |

A maximum below the minimum is stored as "no limit" instead of forbidding every transfer.

## What a transfer does

- The sender pays `amount`. The receiver gets `amount - fee`, where `fee = floor(amount × fee_percent / 100)`.
  The fee is not given to anybody: it is a sink that takes money out of the economy.
- You cannot pay yourself or a bot, and the receiver must be on the server.
- The **daily limit** is the sum of what the member sent in the **last 24 hours** (a rolling window, not
  "since midnight"), counted from the `Transfer` log.
- `/eco pay` also counts toward the `pay` daily quest ([QUESTS.md](./QUESTS.md)).

## How the money moves

`transferMoney` (`src/helpers/transfers/service.ts`) does everything in one transaction:

1. An advisory lock on `transfer:<server>:<sender>`, so two transfers of one member are handled one after
   the other and the daily limit cannot be passed by sending several at once.
2. The checks that need no wallet (`checkTransfer`, `src/helpers/transfers/rules.ts`): switch, who it goes
   to, min/max, daily limit.
3. The sender is debited with a conditional `UPDATE ... WHERE wallet >= amount` (`debitWallet`): two
   payments sent together cannot spend the same coins and the wallet never goes below zero.
4. The receiver is credited with `UPDATE ... WHERE wallet <= max - amount` (`creditWallet`): a wallet is a
   32-bit integer, and a receiver who cannot hold the amount makes the whole transfer roll back.
5. A `Transfer` row is written.

Any refusal leaves both wallets untouched.

## Tables

`Transfer` — `guildId`, `fromId`, `toId` (Discord ids), `amount` (taken from the sender), `fee`,
`createdAt`. Indexed by (`guildId`, `fromId`, `createdAt`) for the daily limit and by
(`guildId`, `toId`, `createdAt`). It is removed with the server. Apply `20261211120000_transfers_quests_marriage`
(`npm run db:migrate`) before starting the bot.

## Tests

`test/transfers.rules.test.ts` covers the rules. `test/economy.db.test.ts` runs the money against a real
PostgreSQL, including transfers sent at the same moment (see the header of that file for how to run it).

## Dashboard

The website has a page for these settings (Engagement → `/dashboard/<server>/transfers`, repository Amelia-dashboard). It writes the same JSON column; the types are mirrored in `src/lib/db/types/Community.ts` there, so keep both copies in sync when a setting is added.
