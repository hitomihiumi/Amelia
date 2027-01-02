import { AuditLogEvent, Client, Role } from "discord.js";
import { AuditLogger, dateTime, describeUser } from "../../helpers/audit";

module.exports = async (client: Client, role: Role) => {
  const audit = new AuditLogger(client, role.guild);
  if (!(await audit.wants("role_delete"))) return;

  const words = await audit.words();
  const entry = await audit.fetchExecutor(AuditLogEvent.RoleDelete, role.id);

  await audit.log("role_delete", {
    description: words.t("audit.events.role_delete", `**${role.name}**`),
    fields: [
      words.field("color", role.hexColor === "#000000" ? words.t("audit.none") : role.hexColor),
      words.field("created", dateTime(role.createdTimestamp)),
      words.field("deleted_by", entry?.executor && describeUser(entry.executor), false),
      words.field("reason", entry?.reason, false),
    ],
    footer: words.ids({ role: role.id }),
  });
};
