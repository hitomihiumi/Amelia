import { Client, Message, MessageType, PartialMessage } from "discord.js";
import {
  AuditLogger,
  channelMention,
  contentBlock,
  dateTime,
  describeUser,
  fileSize,
  joinLimited,
  personAuthor,
} from "../../helpers/audit";

module.exports = async (client: Client, message: Message | PartialMessage) => {
  if (!message.guild) return;

  const audit = new AuditLogger(client, message.guild);

  // Deletions the bot performed itself carry their reason (auto moderation, purge).
  const reason = AuditLogger.takeDeletionReason(message.id);

  const filter = {
    sourceChannelId: message.channelId,
    subject: { bot: message.author?.bot ?? false },
  };
  if (!(await audit.wants("message_delete", filter))) return;

  const words = await audit.words();

  // The content is only known when the message was still in the cache.
  const content =
    message.content === null
      ? words.t("audit.unavailable")
      : message.content && contentBlock(message.content);

  const repliedTo =
    message.type === MessageType.Reply && message.reference?.messageId
      ? `https://discord.com/channels/${message.guild.id}/${message.channelId}/${message.reference.messageId}`
      : null;

  const attachments = [...(message.attachments?.values() ?? [])].map(
    (file) => `[${file.name}](${file.url}) · ${fileSize(file.size)}`,
  );
  const stickers = [...(message.stickers?.values() ?? [])].map((sticker) => sticker.name);

  await audit.log("message_delete", {
    author: message.author && personAuthor(message.author),
    description: words.t("audit.events.message_delete", channelMention(message.channelId)),
    fields: [
      words.field("author", message.author && describeUser(message.author)),
      words.field("sent", dateTime(message.createdTimestamp)),
      words.field("reply_to", repliedTo && `[${words.t("audit.jump")}](${repliedTo})`),
      words.field("reason", reason, false),
      words.field("message", content, false),
      words.field("attachments", joinLimited(attachments, "\n"), false),
      words.field("stickers", joinLimited(stickers), false),
    ],
    footer: words.ids(
      message.author ? { member: message.author.id, message: message.id } : { message: message.id },
    ),
    ...filter,
  });
};
