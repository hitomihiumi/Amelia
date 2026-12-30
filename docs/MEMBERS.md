# Members who left

A member who leaves the server, is kicked or banned keeps everything they earned (level, experience, coins, cards,
marriage history). They are only **hidden**: the leaderboard does not list them and the rankings do not count
them. If they come back, they are listed again with what they had.

## How it is stored

`User.leftAt` (`DateTime?`): empty while the member is on the server, the time they left otherwise. A flag in
the row means no call to the Discord API per member when a board is built; the boards only filter on it
(`WHERE "guildId" = ? AND "leftAt" IS NULL`, served by the indexes `(guildId, leftAt, totalXp)` and
`(guildId, leftAt, voiceTime)`).

## Who keeps it current

| What happens | Where | Effect |
|---|---|---|
| a member leaves or is kicked | `guildMemberRemove` | `leftAt` is set |
| a member is banned | `guildBanAdd` (and `guildMemberRemove`) | `leftAt` is set, also for a ban by id |
| a member joins again | `guildMemberAdd` | `leftAt` is cleared |
| the bot starts | `handlers/memberPresence.ts` | every server's member list is fetched and compared with the rows |
| the bot is added to a server it knew | `guildCreate` | the same comparison for that server |

The comparison after a start is what catches whoever left, was kicked or banned (or came back) while the bot was
off. It runs in the background, one server after another with a short pause, and a failure on one server does
not stop the others.

`syncGuildMembers` (in `helpers/members/presence.ts`) refuses to apply a member list that is much shorter than
the server's member count (a timeout or a partial answer would otherwise mark half of the server as gone); it
logs a warning and tries again at the next start.

## Where it is used

- `/leaderboard` (`helpers/leaderboard.ts`): the list, the number of pages and every sorting.
- Dashboard: the leaderboard of a server and the rank on the profile pages (`Amelia-dashboard`,
  `lib/profile`). A member the bot has marked as gone has no rank there.

Anything that ranks members must filter on `leftAt: null`. The rank on the `/rank` and `/profile` cards is a
placeholder today (always `1`); when it gets a real value, it has to use the same filter.

Tests: `test/members.presence.test.ts` (planning without a database; with `AMELIA_TEST_DATABASE_URL`: the flag, the
boards, pages, a start-up sync of thousands of rows in chunks, a short member list, the start-up handler).
