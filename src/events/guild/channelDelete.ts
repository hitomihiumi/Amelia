import { AuditLogEvent, Client, GuildChannel } from "discord.js";
import { AuditLogger, channelTypeKey, dateTime, describeUser } from "../../helpers/audit";

module.exports = async (client: Client, channel: GuildChannel) => {
  if (!channel.guild) return;

  const audit = new AuditLogger(client, channel.guild);
  if (!(await audit.wants("channel_delete"))) return;

  const words = await audit.words();
  const entry = await audit.fetchExecutor(AuditLogEvent.ChannelDelete, channel.id);

  await audit.log("channel_delete", {
    // The channel no longer exists, so a mention would render as a dead link.
    description: words.t("audit.events.channel_delete", `**${channel.name}**`),
    fields: [
      words.field("type", words.t(`audit.channel_types.${channelTypeKey(channel.type)}` as any)),
      words.field("category", channel.parent?.name),
      words.field("created", dateTime(channel.createdTimestamp)),
      words.field("deleted_by", entry?.executor && describeUser(entry.executor), false),
      words.field("reason", entry?.reason, false),
    ],
    footer: words.ids({ channel: channel.id }),
  });
};
