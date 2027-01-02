# Audit log

The audit log records what happens on a server and posts it to a channel through a webhook.
Everything is configured from the dashboard (**Moderation → Audit log**); the bot only reads the
configuration and writes the entries.

## Why webhooks

Entries are delivered with a channel webhook instead of a normal message:

- the log looks separate from the bot's own messages and can carry its own name and avatar;
- webhooks have their own rate limit budget, so a burst of joins does not delay commands.

Credentials are stored in the `GuildWebhook` table, keyed by `(guildId, channelId)`. The dashboard
creates a webhook when the settings are saved, and `AuditLogger` creates any that are still missing
when an event fires. If Discord answers `10015 Unknown Webhook` (someone deleted it by hand), the
row is dropped and the webhook is recreated on the spot.

## Events

| Category | Events |
| --- | --- |
| Members | `member_join`, `member_leave`, `member_roles`, `member_nickname`, `member_ban`, `member_unban`, `member_kick`, `member_timeout` |
| Messages | `message_delete`, `message_edit`, `message_bulk_delete` |
| Voice | `voice_join`, `voice_leave`, `voice_move` |
| Server | `channel_create`, `channel_delete`, `channel_update`, `role_create`, `role_delete`, `role_update`, `guild_update` |

Each key has a switch and an optional channel override in `audit.events`; an event without an entry
there is on as soon as the log itself is enabled (`resolveAuditEvent` in
`src/types/helpers/AuditSchema.ts`).

### Which channel an event goes to

The most specific setting wins (`resolveAuditChannel` in `src/types/helpers/AuditSchema.ts`):

1. the channel of the event itself, `audit.events[event].channel`;
2. the channel of its category, `audit.categories[category].channel` — Members, Messages, Voice or
   Server;
3. the default channel, `audit.channel`.

An enabled event that resolves to none of them is rejected when the dashboard saves the settings, so
the log can never silently drop entries. The dashboard creates a webhook for exactly the channels
that the enabled events resolve to, and removes the ones that are no longer used.

Kicks are not a gateway event: `guildMemberRemove` asks the Discord audit log whether the departure
was a kick and logs `member_kick` instead of `member_leave` when it was.

## What an entry looks like

| Part | Content |
| --- | --- |
| Author | The member the entry is about, or the server for channels, roles and settings. |
| Title | An emoji and the name of the event (`audit.titles.*`). |
| Description | What happened, in a sentence (`audit.events.*`). |
| Fields | The details: who did it, why, and the values before and after. |
| Footer | The ids of what the entry is about, and the time. |

The layout and Discord's size limits live in `buildAuditEmbed` (`src/helpers/audit/embed.ts`).

## Writing an entry

```ts
const audit = new AuditLogger(client, guild);
const filter = { subject: { bot: user.bot } };

// Ask first: gathering the details can take requests to Discord.
if (!(await audit.wants("member_ban", filter))) return;

const words = await audit.words();
const entry = await audit.fetchExecutor(AuditLogEvent.MemberBanAdd, user.id);

await audit.log("member_ban", {
  author: personAuthor(user),
  description: words.t("audit.events.member_ban", `<@${user.id}>`, user.username),
  fields: [
    words.field("moderator", entry?.executor && describeUser(entry.executor)),
    words.field("reason", entry?.reason || words.t("audit.none"), false),
  ],
  footer: words.ids({ member: user.id }),
  ...filter,
});
```

A field whose value is empty is left out, so a handler passes what it has without checking each
value. `words.field` is inline unless its last argument is `false`.

`log()` checks the master switch, the per-event switch and the ignore lists (`ignore_channels`,
`ignore_roles`, `ignore_bots`) before sending; `wants()` answers the same question without sending
anything. Sends are serialized per channel.

A feature that deletes a message itself can name why: `AuditLogger.markDeletion(messageId, reason)`
right before deleting, and `messageDelete` shows the reason if the event arrives within 15 seconds.
Nothing in the bot calls it at the moment.

## Message content

Discord sends only the new version of an edited message, and no content at all for a deleted one —
the old text comes from the discord.js cache. The client is therefore configured with a larger
message cache and a sweeper:

```ts
makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 500 }),
sweepers: { ...Options.DefaultSweeperSettings, messages: { interval: 3600, lifetime: 43200 } },
```

Messages that are older than that, or that predate the last restart, are logged with
“content unavailable”. Persisting them would mean writing every message to the database; a table
and one insert in `messageCreate` are all it would take if that becomes necessary.

## Permissions

- **Manage Webhooks** in every channel the log posts to.
- **View Audit Log** on the server, to name who was behind a ban, a kick or a change to members,
  channels, roles and server settings.
  Without it those entries are still written, just without the moderator and the reason.

## Configuration paths

`audit.enabled`, `audit.channel`, `audit.ignore_channels`, `audit.ignore_roles`,
`audit.ignore_bots`, `audit.webhook.name`, `audit.webhook.avatar`, `audit.categories`,
`audit.events`.
