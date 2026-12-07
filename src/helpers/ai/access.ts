import { type GuildMember, PermissionFlagsBits } from "discord.js";
import type { AiSettings } from "../../types/helpers";
import { getRestriction } from "./grudge";
import { getMood } from "./mood";
import { rolesAllow } from "./roles";

/**
 * Who may talk to the AI, apart from the premium of the server (checked on its own).
 * The order is the one that matters: the blacklist, the roles of the server, then her mood.
 */
export type AiDenial =
  /** On the blacklist: never, anywhere. Only a bot administrator can change that. */
  | { kind: "blacklist" }
  /** Silenced on every server for a while after repeated rudeness. */
  | { kind: "global"; until: number }
  /** The roles of this server do not let them in. */
  | { kind: "roles" }
  /** She is not talking to them on this server for a while. */
  | { kind: "ignoring"; until: number };

/** The blacklist applies even where the server switched moods off. */
export async function checkBlacklist(userId: string): Promise<AiDenial | null> {
  const restriction = await getRestriction(userId);
  return restriction?.kind === "blacklist" ? { kind: "blacklist" } : null;
}

/** Why the member cannot talk to the AI here and now, or `null` when they can. */
export async function checkAccess(
  member: GuildMember,
  settings: Pick<AiSettings, "roles_allow" | "roles_deny" | "options">,
): Promise<AiDenial | null> {
  const restriction = await getRestriction(member.id);
  if (restriction?.kind === "blacklist") return { kind: "blacklist" };

  const isAdministrator = member.permissions.has(PermissionFlagsBits.Administrator);
  if (!rolesAllow(settings, member.roles.cache.keys(), isAdministrator)) return { kind: "roles" };

  // A server that switched moods off gets the same bot for everyone, whatever happened elsewhere.
  if (!settings.options.moods) return null;

  if (restriction?.kind === "global") return { kind: "global", until: restriction.until.getTime() };

  const mood = await getMood(member.guild.id, member.id);
  if (mood.level === "ignoring" && mood.until) return { kind: "ignoring", until: mood.until };
  return null;
}
