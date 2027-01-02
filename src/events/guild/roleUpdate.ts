import { AuditLogEvent, Client, Role } from "discord.js";
import {
  AuditLogger,
  describeUser,
  joinLimited,
  permissionFlags,
  permissionKey,
} from "../../helpers/audit";

module.exports = async (client: Client, oldRole: Role, newRole: Role) => {
  const renamed = oldRole.name !== newRole.name;
  const recolored = oldRole.hexColor !== newRole.hexColor;
  const rehoisted = oldRole.hoist !== newRole.hoist;
  const rementioned = oldRole.mentionable !== newRole.mentionable;
  const before = oldRole.permissions.bitfield;
  const after = newRole.permissions.bitfield;

  if (!renamed && !recolored && !rehoisted && !rementioned && before === after) return;

  const audit = new AuditLogger(client, newRole.guild);
  if (!(await audit.wants("role_update"))) return;

  const words = await audit.words();
  const entry = await audit.fetchExecutor(AuditLogEvent.RoleUpdate, newRole.id);
  const yesNo = (value: boolean) => words.t(value ? "audit.yes" : "audit.no");
  const color = (hex: string) => (hex === "#000000" ? words.t("audit.none") : hex);
  const names = (bitfield: bigint) =>
    joinLimited(
      permissionFlags(bitfield).map((flag) => words.t(`permissions.${permissionKey(flag)}` as any)),
    );

  await audit.log("role_update", {
    description: words.t("audit.events.role_update", `<@&${newRole.id}>`),
    fields: [
      renamed && words.field("name", `${oldRole.name} → ${newRole.name}`),
      recolored && words.field("color", `${color(oldRole.hexColor)} → ${color(newRole.hexColor)}`),
      rehoisted && words.field("hoisted", `${yesNo(oldRole.hoist)} → ${yesNo(newRole.hoist)}`),
      rementioned &&
        words.field("mentionable", `${yesNo(oldRole.mentionable)} → ${yesNo(newRole.mentionable)}`),
      words.field("permissions_added", names(after & ~before), false),
      words.field("permissions_removed", names(before & ~after), false),
      words.field("changed_by", entry?.executor && describeUser(entry.executor), false),
      words.field("reason", entry?.reason, false),
    ],
    footer: words.ids({ role: newRole.id }),
  });
};
