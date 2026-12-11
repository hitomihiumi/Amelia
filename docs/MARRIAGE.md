# Marriage

Members marry each other on a server. Off by default; a server turns it on with `/setting marriage`.

| Command           | What it does                                                                          |
| ----------------- | ------------------------------------------------------------------------------------- |
| `/marry user`     | Asks a member to marry you. They answer with buttons within 10 minutes.               |
| `/divorce`        | Asks you to confirm, then ends your marriage.                                         |
| `/marriage [user]`| Shows a card of the couple: since when, for how long and how far the next milestone is. |
| `/setting marriage` | Shows and changes the settings below.                                               |

The three are top-level commands (the `social` category is `standalone`, like `mod`).

## Settings (per server)

Stored in `Guild.marriageSettings` (`normalizeMarriageSettings`).

| Setting          | Option                      | Default | Meaning                                                      |
| ---------------- | --------------------------- | ------- | ------------------------------------------------------------ |
| enabled          | `enabled`                   | off     |                                                              |
| cost             | `cost`                      | 0       | Paid by the one who proposes, when the answer is yes. The money disappears. |
| divorce_cost     | `divorce_cost`              | 0       | Paid by the one who files.                                   |
| role_id          | `role` / `remove_role`      | none    | A role both spouses get while married (the bot must be able to give it). |
| announce_channel | `channel` / `remove_channel`| none    | Where weddings, divorces and milestones are announced.       |

## Rules

- A member can be in **one** marriage per server. This is enforced by the database, not by a check that two
  requests could pass together: `MarriageMember` is unique on (`guildId`, `userId`) and the marriage and its
  two members are written in one transaction. Two proposals to the same member at the same time give one
  wedding.
- The price is charged to the proposer **when the answer is yes**, in the same transaction that writes the
  marriage, so a wedding that fails (somebody got married meanwhile, no money) charges nothing. `/marry`
  also checks the wallet when it asks, to say so early.
- You cannot marry yourself or a bot, and both must be on the server.
- A member who **leaves** the server takes the marriage with them (no fee); the one who stays loses the
  spouse role.
- Only the member who was asked can answer a proposal, and only the one who ran `/divorce` can confirm it.
  Buttons expire after 10 minutes and carry the ids (`I_marry:answer|proposer|target|accept`), so they
  survive a restart.

## The card

`/marriage` answers with a picture (`helpers/canvas/MarriageCard.tsx`) made like the profile, rank and balance
cards: two avatars, the names, a heart, the date, the time together and a bar to the next milestone
(`milestoneProgress`). The colours and the background picture are the ones the member who was asked about
chose for their **profile card** (`custom.profile`), or the default ones for
someone who has left the server. If the card cannot be drawn the command falls back to the text embed.
`scripts/canvas/marriage.ts` renders a sample (`npx tsx scripts/canvas/marriage.ts out.png [avatar]`).
The font has no Ukrainian `і`/`ї`/`є`/`ґ`: such letters in a name are shown as a box, like on the other cards.

## Milestones

`handlers/marriageScheduler.ts` checks once an hour and congratulates couples at **7, 30, 100, 180 and 365
days**, then every year (730, 1095, ...) in the announcement channel. A milestone is recorded in
`Marriage.lastMilestone` with one conditional `UPDATE` **before** it is announced, so a restart or two
checks at the same time never congratulate twice. If several milestones passed while the bot was off, only
the latest is announced. A milestone older than a day is recorded without a message, so switching the
announcements on later does not bring back every old anniversary.

## Tables

- `Marriage` — `guildId`, `marriedAt`, `lastMilestone`.
- `MarriageMember` — `marriageId`, `guildId`, `userId`; two rows per marriage, unique on
  (`guildId`, `userId`).

Both are removed with the server (and the members with their marriage). Apply
`20261211120000_transfers_quests_marriage` before starting the bot.

## Tests

`test/marriage.rules.test.ts` covers the durations (including a property test over thousands of date pairs),
milestones and proposal rules; `test/economy.db.test.ts` covers the database rules, including weddings that
race for the same member.

## Dashboard

The website has a page for these settings (Engagement → `/dashboard/<server>/marriage`, repository Amelia-dashboard). It writes the same JSON column; the types are mirrored in `src/lib/db/types/Community.ts` there, so keep both copies in sync when a setting is added.
