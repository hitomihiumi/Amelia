import { AuditLogEvent, Client, GuildBan } from "discord.js";
import { AuditLogger, dateTime, describeUser, personAuthor } from "../../helpers/audit";
import { markLeft } from "../../helpers/members";

module.exports = async (client: Client, ban: GuildBan) => {
  // A ban by id never shows up as a member leaving, so the mark is set here as well.
  markLeft(ban.guild.id, ban.user.id).catch((error) =>
    console.error("[Members] Could not mark a banned member:".red, error),
  );

  const audit = new AuditLogger(client, ban.guild);
  const filter = { subject: { bot: ban.user.bot } };
  if (!(await audit.wants("member_ban", filter))) return;

  const words = await audit.words();
  const entry = await audit.fetchExecutor(AuditLogEvent.MemberBanAdd, ban.user.id);
  const reason = ban.reason || entry?.reason || words.t("audit.none");

  await audit.log("member_ban", {
    author: personAuthor(ban.user),
    description: words.t("audit.events.member_ban", `<@${ban.user.id}>`, ban.user.username),
    fields: [
      words.field("moderator", entry?.executor && describeUser(entry.executor)),
      words.field("registered", dateTime(ban.user.createdTimestamp)),
      words.field("reason", reason, false),
    ],
    thumbnail: ban.user.displayAvatarURL({ size: 256 }),
    footer: words.ids({ member: ban.user.id }),
    ...filter,
  });
};
