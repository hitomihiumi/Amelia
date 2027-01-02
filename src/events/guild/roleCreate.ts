import { AuditLogEvent, Client, Role } from "discord.js";
import {
  AuditLogger,
  describeUser,
  joinLimited,
  permissionFlags,
  permissionKey,
} from "../../helpers/audit";

module.exports = async (client: Client, role: Role) => {
  const audit = new AuditLogger(client, role.guild);
  if (!(await audit.wants("role_create"))) return;

  const words = await audit.words();
  const entry = await audit.fetchExecutor(AuditLogEvent.RoleCreate, role.id);
  const yesNo = (value: boolean) => words.t(value ? "audit.yes" : "audit.no");
  const permissions = permissionFlags(role.permissions.bitfield).map((flag) =>
    words.t(`permissions.${permissionKey(flag)}` as any),
  );

  await audit.log("role_create", {
    description: words.t("audit.events.role_create", `<@&${role.id}>`),
    fields: [
      words.field("color", role.hexColor === "#000000" ? words.t("audit.none") : role.hexColor),
      words.field("hoisted", yesNo(role.hoist)),
      words.field("mentionable", yesNo(role.mentionable)),
      words.field("permissions", joinLimited(permissions), false),
      words.field("created_by", entry?.executor && describeUser(entry.executor), false),
      words.field("reason", entry?.reason, false),
    ],
    footer: words.ids({ role: role.id }),
  });
};
