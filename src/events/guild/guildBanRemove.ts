import { AuditLogEvent, Client, GuildBan } from "discord.js";
import { AuditLogger, dateTime, describeUser, personAuthor } from "../../helpers/audit";

module.exports = async (client: Client, ban: GuildBan) => {
  const audit = new AuditLogger(client, ban.guild);
  const filter = { subject: { bot: ban.user.bot } };
  if (!(await audit.wants("member_unban", filter))) return;

  const words = await audit.words();
  const entry = await audit.fetchExecutor(AuditLogEvent.MemberBanRemove, ban.user.id);

  await audit.log("member_unban", {
    author: personAuthor(ban.user),
    description: words.t("audit.events.member_unban", `<@${ban.user.id}>`, ban.user.username),
    fields: [
      words.field("moderator", entry?.executor && describeUser(entry.executor)),
      words.field("registered", dateTime(ban.user.createdTimestamp)),
      words.field("reason", entry?.reason || words.t("audit.none"), false),
    ],
    thumbnail: ban.user.displayAvatarURL({ size: 256 }),
    footer: words.ids({ member: ban.user.id }),
    ...filter,
  });
};
