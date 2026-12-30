import { Client, GuildMember } from "discord.js";
import { AuditLogger, absoluteDate } from "../../helpers/audit";
import { markPresent } from "../../helpers/members";

module.exports = async (client: Client, member: GuildMember) => {
  if (!member.guild) return;

  // Someone who comes back gets their old level and coins, and is on the boards again.
  markPresent(member.guild.id, member.id).catch((error) =>
    console.error("[Members] Could not unmark a returning member:".red, error),
  );

  const audit = new AuditLogger(client, member.guild);

  await audit.log("member_join", {
    header: await audit.t("audit.events.member_join", `<@${member.id}>`, member.user.username),
    lines: [
      {
        label: await audit.t("audit.fields.registered"),
        value: absoluteDate(member.user.createdTimestamp),
      },
    ],
    thumbnail: member.user.displayAvatarURL({ size: 256 }),
    footer: await audit.t("audit.footer.member", member.id),
    subject: { bot: member.user.bot },
  });
};
