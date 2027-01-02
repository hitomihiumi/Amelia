import {
  APIEmbedAuthor,
  ChannelType,
  GuildMember,
  PartialUser,
  PermissionFlagsBits,
  PermissionsString,
  Role,
  User,
} from "discord.js";
import { joinLimited } from "./embed";

/** `@mention (username)` — how a person is named inside an entry. */
export function describeUser(user: User | PartialUser | GuildMember | null): string {
  if (!user) return "—";

  const resolved = "user" in user ? user.user : user;
  return `<@${resolved.id}> (${resolved.username ?? resolved.id})`;
}

/** The avatar and name at the top of an entry about a person. */
export function personAuthor(user: User | PartialUser): APIEmbedAuthor {
  const username = user.username ?? user.id;
  const display = user.displayName;

  return {
    name: display && display !== username ? `${display} (@${username})` : username,
    icon_url: user.displayAvatarURL({ size: 128 }),
  };
}

/** Discord renders its own timestamps in the reader's locale. */
export function dateTime(timestamp: number | Date | null | undefined): string | null {
  if (!timestamp) return null;

  const seconds = Math.floor((timestamp instanceof Date ? timestamp.getTime() : timestamp) / 1000);
  return `<t:${seconds}:f> (<t:${seconds}:R>)`;
}

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** A freshly registered account is the usual sign of a raid or a ban evader. */
export function isNewAccount(createdTimestamp: number, now: number = Date.now()): boolean {
  return now - createdTimestamp < WEEK;
}

export function channelMention(channelId: string | null | undefined): string {
  return channelId ? `<#${channelId}>` : "—";
}

/** Role mentions, highest role first; `fallback` when there are none. */
export function roleMentions(roles: Iterable<Role>, fallback: string): string {
  const sorted = [...roles]
    .filter((role) => role.id !== role.guild.id) // @everyone
    .sort((a, b) => b.position - a.position);

  if (sorted.length === 0) return fallback;
  return joinLimited(sorted.map((role) => `<@&${role.id}>`));
}

/** Message content in a code block, trimmed to what an embed field can hold. */
export function contentBlock(content: string): string {
  const trimmed = content.length > 950 ? `${content.slice(0, 950)}…` : content;
  return `\`\`\`\n${trimmed.replace(/```/g, "``ˋ")}\n\`\`\``;
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Flags whose key in the locale files does not follow from the name. */
const PERMISSION_KEYS: Partial<Record<PermissionsString, string>> = {
  SendTTSMessages: "send_tts_messages",
};

/** Key of a permission under `permissions.` in the locale files. */
export function permissionKey(flag: PermissionsString): string {
  return PERMISSION_KEYS[flag] ?? flag.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

/**
 * Names of the permissions set in a bitfield. discord.js keeps deprecated
 * aliases beside the current names, so each bit is reported once, by the last
 * name given to it.
 */
export function permissionFlags(bitfield: bigint): PermissionsString[] {
  const byBit = new Map<bigint, PermissionsString>();

  for (const [flag, bit] of Object.entries(PermissionFlagsBits) as [PermissionsString, bigint][]) {
    byBit.set(bit, flag);
  }

  return [...byBit].filter(([bit]) => (bitfield & bit) === bit).map(([, flag]) => flag);
}

/** Key of a channel type under `audit.channel_types.` in the locale files. */
export function channelTypeKey(type: ChannelType): string {
  switch (type) {
    case ChannelType.GuildText:
      return "text";
    case ChannelType.GuildVoice:
      return "voice";
    case ChannelType.GuildCategory:
      return "category";
    case ChannelType.GuildAnnouncement:
      return "announcement";
    case ChannelType.GuildStageVoice:
      return "stage";
    case ChannelType.GuildForum:
      return "forum";
    case ChannelType.GuildMedia:
      return "media";
    case ChannelType.AnnouncementThread:
    case ChannelType.PublicThread:
    case ChannelType.PrivateThread:
      return "thread";
    default:
      return "other";
  }
}
