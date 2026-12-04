# Anti-scraper

Finds self-bots: user accounts driven by a script that join servers to copy their member lists and
messages. A bot cannot see who reads the history or downloads the member list (those requests are
made by the client and Discord does not tell other bots about them), so the scraping itself is
invisible. What the bot can see is how an account joins and behaves, so the anti-scraper adds up
indirect signals into a score, and a site administrator makes the final call.

During the first weeks the bot **punishes no one**: `shadow` mode only records, `alert` mode also
tells the moderators. Kicks and bans come once the weights are tuned on real data.

## Signals

| Kind | Seen when | Weight | Counts for |
| --- | --- | --- | --- |
| `cross_guild_join` | the account joins `min_guilds` (3) servers with Amelia inside `window_minutes` (60) | 20 per server from the 3rd | 90 days |
| `spammer_flag` | Discord's spammer flag in the public flags | 40 | 180 days |
| `quarantined` | Discord's quarantine flag | 40 | 180 days |
| `shared_avatar` | same avatar hash as a **confirmed** account | 30 | 90 days |
| `report` | `/antiscraper report` by a moderator of a server that shares, one per server | 15 | 90 days |
| `honeypot` | reacted to, pressed or wrote under the bait of a trap channel | 60 | 180 days |
| `cohort` | joined within 10 minutes of 2+ other accounts named the same way, created within 3 days of each other | 20 | 90 days |
| `import` | listed in a public list imported by a site administrator (manual, like reports) | 20 / 40 / 60 | 180 days |
| `inactive` | `inactive_after_days` (7) after joining, no message and no voice join yet | 10 | 60 days |
| `onboarding` | same check, the server has onboarding and it was never started | 10 | 60 days |
| `young_account` | account younger than 30 days (7 days: 10) | 5 / 10 | 30 days |
| `default_avatar` | no avatar | 5 | 30 days |

The last four are **supporting** signals: lots of real people have them. They never create a record
on their own, they are only added to an account that has a stronger signal (immediately, or the day
one shows up), and together they add **30 at most**, whatever the number of servers.

Weights live in `SCRAPER_WEIGHTS` (`src/types/helpers/AntiScraperSchema.ts`, mirrored in the
dashboard). The window and the server count live in `GlobalConfig.scraperConfig` and are re-read
every minute.

### Bursts

Joins are kept in a Redis sorted set (`scraper:joins:{userId}`) for one window. From the third server
the joins form a burst with one evidence record (`cross_guild_join:{userId}:{burstId}`): a fourth
server raises its weight instead of adding a second record. When a burst is found, every server of
the burst is checked for an alert, not only the last one: the first servers were below the threshold
when the account joined them.

### Trap channel

`/antiscraper honeypot action:setup [name] [hide_from]` makes a text channel at the bottom of the
server with a bait that looks like a Discord Nitro giveaway: an embed, a 🎉 reaction and a button.
The topic and the footer tell people not to touch it; self-bots that join giveaways on their own do
not read. `@everyone` may see and react but not write; `hide_from` (for example the role given after
verification) does not see the channel at all, which keeps real members out of it. The bot needs
Manage Channels, Manage Roles, Manage Messages, Add Reactions and Embed Links.

Touching the bait (reaction, button, or a message where nobody may write) adds `honeypot` evidence on
servers that share, removes the reaction, and always alerts the moderators in `alert` mode, whatever
the threshold (`scraper:alerted:*:honeypot:*`). Moderators are ignored, so they can test it. The
button answers the truth: it is a trap, and a person who pressed it by mistake should tell the
moderators.

The trap is stored in `moderation.anti_scraper.honeypot` (`channel_id`, `message_id`, `beacon`).
`action:remove` deletes the channel.

### Beacon

When `DASHBOARD_URL` is set, the bait carries a link `DASHBOARD_URL/c/<token>` (`ScraperBeacon`). The
website redirects every visitor to the home page and records the visit (`ScraperBeaconHit`: time,
shortened user agent, referrer host, salted hash of the address — never the address), once per
address and hour, ignoring the previews chat apps make (Discordbot and the like). Visits mean the
channel was copied somewhere; they cannot say who copied it. They are shown on the server's
dashboard page and kept 180 days.

### Batches and groups

Joins of servers that share are also kept per server for 10 minutes (`scraper:cohort:<guild>`). Three
or more fresh accounts with usernames of the same shape (`usernameShape`: `bot_1234` and `bot_9876`
match) created within 3 days of each other form a batch: each gets `cohort` evidence and the group
`cohort:<guild>:<first join>`.

Once an hour, stored accounts that share an avatar get the group `avatar:<hash>` (a batch group is
not overwritten); once one of them is confirmed, the others get `shared_avatar` evidence. The admin
panel shows the group of an account and confirms in one go every member that may be confirmed.

### Imported lists

`/admin/scrapers/import` takes any text and keeps every number of 17–20 digits (up to 5000). Each
account gets one `import` evidence per source (`ScraperImport.sourceKey`, so importing the same list
again adds nothing), with the weight the administrator picked. Imports are manual evidence: they never
allow confirming on their own. An import can be rolled back: its evidence goes, and accounts left with
nothing are deleted.

### Activity

`MemberActivity` holds the first message and the first voice join of members who joined while the
anti-scraper was on. Members who were there before have no row: the bot cannot know whether they ever
wrote. One Redis key per member (`scraper:seen:*`, 45 days) keeps the database from being written on
every message. The level system's counters are not used: they only count with levels enabled and skip
ignored channels.

## Score and levels

The score is the sum of the evidence that still counts (not expired; for a cleared account, only what
was seen after `clearedAt`). The bot recounts it whenever evidence is added and when evidence expires.

| Level | When |
| --- | --- |
| `clear` | below 40 |
| `watch` | 40 – 79 |
| `high` | 80 and more |
| `confirmed` | status set by a site administrator |
| `cleared` | status set by a site administrator; goes back to `suspected` once new evidence reaches 40 |

Confirming needs at least one automatic, non-supporting signal that still counts: reports alone are
never enough. The admin panel enforces it.

## Servers

Settings are stored in `Guild.antiScraper` (`moderation.anti_scraper`):

| Field | Default | Meaning |
| --- | --- | --- |
| `enabled` | `false` | check members who join |
| `mode` | `shadow` | `shadow` records only, `alert` also posts to the alert channel |
| `share_to_global` | `false` | the server takes part in the shared database: its joins, inactive members and reports are written to it. Without it the server only reads the database |
| `alert_channel` | `null` | falls back to `moderation.log_channel` |
| `alert_threshold` | `80` | score from which an alert is posted; confirmed accounts are always reported |
| `inactive_after_days` | `7` | delay of the activity check |
| `enabled_at` | — | when the protection was first switched on |

An account is reported to a server once a day per level (`scraper:alerted:*`), and only while it is a
member.

## Commands

All under `/antiscraper`, for moderators (the moderation roles or `Moderate Members`).

| Command | Description |
| --- | --- |
| `/antiscraper check <user>` | level, score and evidence of an account; for an unknown account, the profile signals (not stored) |
| `/antiscraper scan` | look for the members of the server in the database, `watch` and above |
| `/antiscraper report <user> <reason>` | report to the shared database (servers that share only) |
| `/antiscraper settings [...]` | show or change the settings (`Manage Server`) |
| `/antiscraper honeypot <setup\|remove> [name] [hide_from]` | create or remove the trap channel (`Manage Server`) |

Anyone can run `/user standing`: the level of their own account and what it is based on (kinds and
dates, no weights), with a link to the standing page of the website. Records below the first level
are not shown: they change nothing for the owner.

## Background pass

Every 10 minutes (`src/helpers/antiScraper/scheduler.ts`):

- members past `inactive_after_days` without activity are marked, 200 per server and pass;
- owners are told by direct message (in the language of the last server the account was seen on)
  about the answer to their appeal, about a confirmation, and about a clearing that follows a
  confirmation they were told about (`ScraperAccount.notifiedStatus`, `ScraperAppeal.notifiedAt`);
  25 per pass, with a link to `DASHBOARD_URL/profile/standing`;
- scores of accounts whose evidence expired are recounted;
- once an hour: accounts at 0 not seen for 90 days are deleted (unless an appeal is pending), as is
  evidence expired for 90 days, activity rows older than 30 (checked) or 60 days and beacon visits
  older than 180 days; accounts that share an avatar are grouped.

## Data and privacy

Stored: Discord ids, the last username and avatar hash, the kind and date of each signal, the server it
was seen on, and the reason of a report. Never message content. Servers take part in the shared
database only when they opt in. The website (phase 2) shows each person their own record and lets them
appeal.

## Website

- `/scrapers` (in the user menu, signed-in people only): lookup by id, mention, or username
  (confirmed accounts only). Shows "no record", "under suspicion" without details, or "confirmed"
  with the kinds of evidence. 60 checks per 10 minutes per account, in Redis.
- `/api/scrapers/{id}` and `/api/scrapers/search?q=`: the same as JSON, for signed-in people.
- `/profile/standing`: the owner's own level, reasons and their expiry, and the appeal form (one
  open appeal at a time, 30 days after a rejection before the next).
- `/dashboard/{guild}/moderation/scrapers`: the settings above, the trap and the visits of its beacon,
  and the accounts seen on the server.
- `/admin/scrapers`: the review queue (high scores, reports and open appeals), the evidence of an
  account and its group, confirm (one or the whole group) / clear / back to review / delete, and the
  answer to appeals. `/admin/scrapers/import`: imported lists and their rollback.
- `/c/<token>`: the beacon of a trap.
