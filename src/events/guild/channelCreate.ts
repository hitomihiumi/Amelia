import { AuditLogEvent, Client, GuildChannel } from "discord.js";
import { AuditLogger, channelMention, channelTypeKey, describeUser } from "../../helpers/audit";

module.exports = async (client: Client, channel: GuildChannel) => {
  if (!channel.guild) return;

  const audit = new AuditLogger(client, channel.guild);
  if (!(await audit.wants("channel_create"))) return;

  const words = await audit.words();
  const entry = await audit.fetchExecutor(AuditLogEvent.ChannelCreate, channel.id);

  await audit.log("channel_create", {
    description: words.t("audit.events.channel_create", channelMention(channel.id)),
    fields: [
      words.field("name", channel.name),
      words.field("type", words.t(`audit.channel_types.${channelTypeKey(channel.type)}` as any)),
      words.field("category", channel.parent?.name),
      words.field("created_by", entry?.executor && describeUser(entry.executor), false),
      words.field("reason", entry?.reason, false),
    ],
    footer: words.ids({ channel: channel.id }),
  });
};
