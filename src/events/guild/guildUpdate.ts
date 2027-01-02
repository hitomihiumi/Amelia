import { AuditLogEvent, Client, Guild as DiscordGuild } from "discord.js";
import { AuditLogger, channelMention, describeUser } from "../../helpers/audit";
import type { AuditFieldKey } from "../../helpers/audit";

module.exports = async (client: Client, oldGuild: DiscordGuild, newGuild: DiscordGuild) => {
  const iconChanged = oldGuild.icon !== newGuild.icon;
  const changed =
    iconChanged ||
    oldGuild.name !== newGuild.name ||
    oldGuild.ownerId !== newGuild.ownerId ||
    oldGuild.verificationLevel !== newGuild.verificationLevel ||
    oldGuild.afkChannelId !== newGuild.afkChannelId ||
    oldGuild.systemChannelId !== newGuild.systemChannelId ||
    (oldGuild.description || "") !== (newGuild.description || "");

  if (!changed) return;

  const audit = new AuditLogger(client, newGuild);
  if (!(await audit.wants("guild_update"))) return;

  const words = await audit.words();
  const entry = await audit.fetchExecutor(AuditLogEvent.GuildUpdate, newGuild.id);
  const none = words.t("audit.none");
  const channel = (id: string | null) => (id ? channelMention(id) : none);
  const level = (value: number) => words.t(`audit.verification_levels.level_${value}` as any);

  /** `before → after`, or nothing when the setting stayed as it was. */
  const change = (
    key: AuditFieldKey,
    before: unknown,
    after: unknown,
    show: (value: any) => string = String,
  ) => (before === after ? null : words.field(key, `${show(before)} → ${show(after)}`));

  const icon = newGuild.iconURL({ size: 256 });

  await audit.log("guild_update", {
    description: words.t("audit.events.guild_update"),
    fields: [
      change("name", oldGuild.name, newGuild.name),
      change("owner", oldGuild.ownerId, newGuild.ownerId, (id) => `<@${id}>`),
      change("verification", oldGuild.verificationLevel, newGuild.verificationLevel, level),
      change("afk_channel", oldGuild.afkChannelId, newGuild.afkChannelId, channel),
      change("system_channel", oldGuild.systemChannelId, newGuild.systemChannelId, channel),
      change(
        "description",
        oldGuild.description || "",
        newGuild.description || "",
        (text) => text || none,
      ),
      // The new icon is also the thumbnail; the link opens it full size.
      iconChanged && words.field("icon", icon ? `[→](${icon})` : none),
      words.field("changed_by", entry?.executor && describeUser(entry.executor), false),
      words.field("reason", entry?.reason, false),
    ],
    thumbnail: icon,
    footer: words.ids({ guild: newGuild.id }),
  });
};
