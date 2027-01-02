import { AuditLogEvent, Client, GuildMember, PartialGuildMember } from "discord.js";
import {
  AuditLogger,
  dateTime,
  describeUser,
  personAuthor,
  roleMentions,
} from "../../helpers/audit";

module.exports = async (
  client: Client,
  oldMember: GuildMember | PartialGuildMember,
  newMember: GuildMember,
) => {
  if (!newMember.guild) return;

  const added = newMember.roles.cache.filter((role) => !oldMember.roles.cache.has(role.id));
  const removed = oldMember.roles.cache.filter((role) => !newMember.roles.cache.has(role.id));
  const rolesChanged = added.size > 0 || removed.size > 0;
  const renamed = oldMember.nickname !== newMember.nickname;
  const timeoutStarted =
    newMember.communicationDisabledUntilTimestamp &&
    newMember.communicationDisabledUntilTimestamp !==
      oldMember.communicationDisabledUntilTimestamp &&
    newMember.communicationDisabledUntilTimestamp > Date.now();

  if (!rolesChanged && !renamed && !timeoutStarted) return;

  const audit = new AuditLogger(client, newMember.guild);
  const filter = {
    subject: { bot: newMember.user.bot, roleIds: [...newMember.roles.cache.keys()] },
  };
  const words = await audit.words();
  const mention = `<@${newMember.id}>`;
  const username = newMember.user.username;
  const common = {
    author: personAuthor(newMember.user),
    footer: words.ids({ member: newMember.id }),
    ...filter,
  };

  if (rolesChanged && (await audit.wants("member_roles", filter))) {
    const entry = await audit.fetchExecutor(AuditLogEvent.MemberRoleUpdate, newMember.id);

    await audit.log("member_roles", {
      ...common,
      description: words.t("audit.events.member_roles", mention, username),
      fields: [
        words.field("roles_added", added.size ? roleMentions(added.values(), "") : null, false),
        words.field(
          "roles_removed",
          removed.size ? roleMentions(removed.values(), "") : null,
          false,
        ),
        words.field("changed_by", entry?.executor && describeUser(entry.executor), false),
      ],
    });
  }

  if (renamed && (await audit.wants("member_nickname", filter))) {
    const entry = await audit.fetchExecutor(AuditLogEvent.MemberUpdate, newMember.id);
    const none = words.t("audit.none");

    await audit.log("member_nickname", {
      ...common,
      description: words.t("audit.events.member_nickname", mention, username),
      fields: [
        words.field("old_nickname", oldMember.nickname || none),
        words.field("new_nickname", newMember.nickname || none),
        words.field("changed_by", entry?.executor && describeUser(entry.executor), false),
      ],
    });
  }

  if (timeoutStarted && (await audit.wants("member_timeout", filter))) {
    const entry = await audit.fetchExecutor(AuditLogEvent.MemberUpdate, newMember.id);

    await audit.log("member_timeout", {
      ...common,
      description: words.t("audit.events.member_timeout", mention, username),
      fields: [
        words.field("until", dateTime(newMember.communicationDisabledUntilTimestamp), false),
        words.field("moderator", entry?.executor && describeUser(entry.executor), false),
        words.field("reason", entry?.reason || words.t("audit.none"), false),
      ],
    });
  }
};
