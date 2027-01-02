import { Client, Collection, GuildTextBasedChannel, Message, PartialMessage } from "discord.js";
import { AuditLogger, channelMention, dateTime, joinLimited } from "../../helpers/audit";

/** How many of the busiest authors are named. */
const AUTHORS = 10;

module.exports = async (
  client: Client,
  messages: Collection<string, Message | PartialMessage>,
  channel: GuildTextBasedChannel,
) => {
  if (!channel?.guild) return;

  const audit = new AuditLogger(client, channel.guild);
  const filter = { sourceChannelId: channel.id };
  if (!(await audit.wants("message_bulk_delete", filter))) return;

  const words = await audit.words();

  // Messages that were not cached have no author.
  const authors = new Map<string, number>();
  for (const message of messages.values()) {
    const id = message.author?.id;
    if (id) authors.set(id, (authors.get(id) ?? 0) + 1);
  }
  const busiest = [...authors]
    .sort(([, a], [, b]) => b - a)
    .slice(0, AUTHORS)
    .map(([id, count]) => `<@${id}> — ${count}`);

  const sent = [...messages.values()].map((message) => message.createdTimestamp);
  const period = sent.length
    ? `${dateTime(Math.min(...sent))}\n${dateTime(Math.max(...sent))}`
    : null;

  await audit.log("message_bulk_delete", {
    description: words.t("audit.events.message_bulk_delete", channelMention(channel.id)),
    fields: [
      words.field("count", String(messages.size)),
      words.field("period", period),
      words.field("authors", joinLimited(busiest, "\n"), false),
    ],
    footer: words.ids({ channel: channel.id }),
    ...filter,
  });
};
