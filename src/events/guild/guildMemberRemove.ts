import { AuditLogEvent, Client, GuildMember, PartialGuildMember } from "discord.js";
import {
  AuditLogger,
  dateTime,
  describeUser,
  personAuthor,
  roleMentions,
} from "../../helpers/audit";
import { clearUserMemories } from "../../helpers/ai";
import { markLeft } from "../../helpers/members";
import { endMarriageOfLeaver, partnerOf, readMarriageSettings, setSpouseRole } from "../../helpers/marriage";

module.exports = async (client: Client, member: GuildMember | PartialGuildMember) => {
  if (!member.guild) return;

  // Everything the member earned stays, but the boards and rankings stop counting them.
  markLeft(member.guild.id, member.id).catch((error) =>
    console.error("[Members] Could not mark a leaver:".red, error),
  );

  // What the AI chat kept about a member goes with them.
  clearUserMemories(member.guild.id, member.id).catch((error) =>
    console.error("[AI] Could not clear the memories of a member who left:".red, error),
  );

  // A marriage ends with the member who left; the one who stays loses the spouse role too.
  endMarriageOfLeaver(member.guild.id, member.id)
    .then(async (marriage) => {
      const partnerId = marriage ? partnerOf(marriage, member.id) : null;
      if (!partnerId) return;
      await setSpouseRole(member.guild, await readMarriageSettings(member.guild.id), [partnerId], false);
    })
    .catch((error) => console.error("[Marriage] Could not end the marriage of a leaver:".red, error));

  const audit = new AuditLogger(client, member.guild);
  if (!(await audit.wants("member_leave")) && !(await audit.wants("member_kick"))) return;

  const words = await audit.words();

  // A kick looks exactly like a leave on the gateway; the audit log tells them apart.
  const kick = await audit.fetchExecutor(AuditLogEvent.MemberKick, member.id);

  // What the member had on the server; unknown when they were not cached.
  const history = [
    words.field("joined", dateTime(member.joinedTimestamp)),
    words.field("member_count", String(member.guild.memberCount)),
    words.field(
      "roles",
      member.partial ? null : roleMentions(member.roles.cache.values(), words.t("audit.none")),
      false,
    ),
  ];
  const common = {
    author: personAuthor(member.user),
    thumbnail: member.user.displayAvatarURL({ size: 256 }),
    footer: words.ids({ member: member.id }),
  };

  if (kick) {
    return await audit.log("member_kick", {
      ...common,
      description: words.t("audit.events.member_kick", `<@${member.id}>`, member.user.username),
      fields: [
        words.field("moderator", kick.executor && describeUser(kick.executor), false),
        words.field("reason", kick.reason || words.t("audit.none"), false),
        ...history,
      ],
      subject: { bot: member.user.bot },
    });
  }

  await audit.log("member_leave", {
    ...common,
    description: words.t("audit.events.member_leave", `<@${member.id}>`, member.user.username),
    fields: history,
    subject: { bot: member.user.bot, roleIds: [...member.roles.cache.keys()] },
  });
};
