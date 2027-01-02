import { Client, Message, PartialMessage } from "discord.js";
import {
  AuditLogger,
  channelMention,
  contentBlock,
  dateTime,
  describeUser,
  personAuthor,
} from "../../helpers/audit";

module.exports = async (
  client: Client,
  oldMessage: Message | PartialMessage,
  newMessage: Message,
) => {
  if (!newMessage.guild) return;

  // Embeds resolving after the fact also fire this event — only text edits matter.
  if (oldMessage.content === newMessage.content) return;

  const audit = new AuditLogger(client, newMessage.guild);
  const filter = {
    sourceChannelId: newMessage.channelId,
    subject: { bot: newMessage.author?.bot ?? false },
  };
  if (!(await audit.wants("message_edit", filter))) return;

  const words = await audit.words();
  const show = (content: string) => (content ? contentBlock(content) : words.t("audit.none"));

  await audit.log("message_edit", {
    author: personAuthor(newMessage.author),
    description: words.t("audit.events.message_edit", channelMention(newMessage.channelId)),
    url: newMessage.url,
    fields: [
      words.field("author", describeUser(newMessage.author)),
      words.field("sent", dateTime(newMessage.createdTimestamp)),
      words.field("link", `[${words.t("audit.jump")}](${newMessage.url})`),
      words.field(
        "before",
        oldMessage.content === null ? words.t("audit.unavailable") : show(oldMessage.content),
        false,
      ),
      words.field("after", show(newMessage.content), false),
    ],
    footer: words.ids({ member: newMessage.author.id, message: newMessage.id }),
    ...filter,
  });
};
