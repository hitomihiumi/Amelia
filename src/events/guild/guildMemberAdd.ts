import { Client, GuildMember } from "discord.js";
import { AuditLogger, dateTime, isNewAccount, personAuthor } from "../../helpers/audit";
import { markPresent } from "../../helpers/members";

module.exports = async (client: Client, member: GuildMember) => {
  if (!member.guild) return;

  // Someone who comes back gets their old level and coins, and is on the boards again.
  markPresent(member.guild.id, member.id).catch((error) =>
    console.error("[Members] Could not unmark a returning member:".red, error),
  );

  const audit = new AuditLogger(client, member.guild);
  const filter = { subject: { bot: member.user.bot } };
  if (!(await audit.wants("member_join", filter))) return;

  const words = await audit.words();
  const description = [
    words.t("audit.events.member_join", `<@${member.id}>`, member.user.username),
    member.user.bot && words.t("audit.bot_account"),
    isNewAccount(member.user.createdTimestamp) && words.t("audit.new_account"),
  ];

  await audit.log("member_join", {
    author: personAuthor(member.user),
    description: description.filter(Boolean).join("\n"),
    fields: [
      words.field("registered", dateTime(member.user.createdTimestamp)),
      words.field("member_count", String(member.guild.memberCount)),
    ],
    thumbnail: member.user.displayAvatarURL({ size: 256 }),
    footer: words.ids({ member: member.id }),
    ...filter,
  });
};
