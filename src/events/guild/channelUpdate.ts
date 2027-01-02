import { AuditLogEvent, Client, GuildChannel, TextChannel, VoiceChannel } from "discord.js";
import { AuditLogger, channelMention, describeUser } from "../../helpers/audit";
import type { AuditFieldKey } from "../../helpers/audit";

/** The settings that differ between channel types; absent where they do not apply. */
type AnyChannel = GuildChannel &
  Partial<
    Pick<TextChannel, "topic" | "rateLimitPerUser" | "nsfw"> &
      Pick<VoiceChannel, "userLimit" | "bitrate">
  >;

/** A topic is long enough for two of them to overflow one field. */
const short = (text: string) => (text.length > 450 ? `${text.slice(0, 450)}…` : text);

module.exports = async (client: Client, oldChannel: AnyChannel, newChannel: AnyChannel) => {
  if (!newChannel.guild) return;

  const topicChanged = (oldChannel.topic || "") !== (newChannel.topic || "");
  const changed =
    topicChanged ||
    oldChannel.name !== newChannel.name ||
    oldChannel.parentId !== newChannel.parentId ||
    oldChannel.rateLimitPerUser !== newChannel.rateLimitPerUser ||
    oldChannel.nsfw !== newChannel.nsfw ||
    oldChannel.userLimit !== newChannel.userLimit ||
    oldChannel.bitrate !== newChannel.bitrate;

  // Moving a channel up or down the list also lands here and is not worth an entry.
  if (!changed) return;

  const audit = new AuditLogger(client, newChannel.guild);
  const filter = { sourceChannelId: newChannel.id };
  if (!(await audit.wants("channel_update", filter))) return;

  const words = await audit.words();
  const entry = await audit.fetchExecutor(AuditLogEvent.ChannelUpdate, newChannel.id);
  const none = words.t("audit.none");
  const yesNo = (value: boolean | undefined) => words.t(value ? "audit.yes" : "audit.no");

  /** `before → after`, or nothing when the setting stayed as it was. */
  const change = (
    key: AuditFieldKey,
    before: unknown,
    after: unknown,
    show: (value: any) => string = String,
    inline = true,
  ) => (before === after ? null : words.field(key, `${show(before)} → ${show(after)}`, inline));

  await audit.log("channel_update", {
    description: words.t("audit.events.channel_update", channelMention(newChannel.id)),
    fields: [
      change("name", oldChannel.name, newChannel.name),
      change(
        "category",
        oldChannel.parentId,
        newChannel.parentId,
        (id) => newChannel.guild.channels.cache.get(id)?.name ?? none,
      ),
      change("slowmode", oldChannel.rateLimitPerUser, newChannel.rateLimitPerUser),
      change("nsfw", oldChannel.nsfw, newChannel.nsfw, yesNo),
      change("user_limit", oldChannel.userLimit, newChannel.userLimit),
      change("bitrate", oldChannel.bitrate, newChannel.bitrate, (bits) => String(bits / 1000)),
      topicChanged &&
        change(
          "topic",
          oldChannel.topic || "",
          newChannel.topic || "",
          (topic) => short(topic || none),
          false,
        ),
      words.field("changed_by", entry?.executor && describeUser(entry.executor), false),
      words.field("reason", entry?.reason, false),
    ],
    footer: words.ids({ channel: newChannel.id }),
    ...filter,
  });
};
