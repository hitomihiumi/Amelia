import {
  ChannelType,
  Client,
  DiscordAPIError,
  GuildMember,
  OverwriteType,
  RESTJSONErrorCodes,
  VoiceBasedChannel,
} from "discord.js";
import type { Guild } from "./Guild";
import { JTC_PRESET_SAVE_ID, JTC_PRESET_SELECT_ID } from "./jtcPresetsUi";

/**
 * Shared state of Join To Create: which temporary channel belongs to whom.
 *
 * The map lives in Redis as ONE value (`temp.join_to_create.map`), so every change is a
 * read-modify-write of the whole map. Two voice events handled at the same time used to read the
 * same map and the later write threw away the earlier one: a channel created a moment before
 * vanished from the map, and when its owner left it was never deleted. Every change now runs
 * through `withJtcLock`, one at a time per server.
 */

export interface TempChannelRecord {
  channel: string;
  owner: string;
}

export type TempChannelMap = Map<string, TempChannelRecord>;

/** What happens when the owner of a temporary channel joins the lobby again. */
export type JtcMode = "return" | "new";

export const JTC_MODES: JtcMode[] = ["return", "new"];

export function normalizeJtcMode(value: unknown): JtcMode {
  return value === "new" ? "new" : "return";
}

const MAP_PATH = "temp.join_to_create.map";

/** The owner overwrite of a temporary channel (`JTC_OWNER_PERMISSIONS`, by name). */
export const OWNER_OVERWRITE = {
  ViewChannel: true,
  ManageChannels: true,
  Connect: true,
  MoveMembers: true,
  MuteMembers: true,
  DeafenMembers: true,
} as const;

const locks = new Map<string, Promise<unknown>>();

/** Run `fn` after every earlier JTC change of the same server has finished (single process). */
export async function withJtcLock<T>(guildId: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(guildId) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const tail = run.catch(() => undefined);
  locks.set(guildId, tail);
  try {
    return await run;
  } finally {
    if (locks.get(guildId) === tail) locks.delete(guildId);
  }
}

export async function readTempMap(guild: Guild): Promise<TempChannelMap> {
  const raw = (await guild.cache.get(MAP_PATH)) as unknown;
  if (raw instanceof Map) return raw as TempChannelMap;
  if (Array.isArray(raw)) return new Map(raw as [string, TempChannelRecord][]);
  return new Map();
}

export async function writeTempMap(guild: Guild, map: TempChannelMap): Promise<void> {
  await guild.cache.set(MAP_PATH, map);
}

/** Records of the channels `userId` owns, keyed by the temporary channel id. */
export function ownedRecords(map: TempChannelMap, userId: string): [string, TempChannelRecord][] {
  return [...map.entries()].filter(([, record]) => record.owner === userId);
}

/** Members of a voice channel that count as people (bots never keep a channel alive). */
export function humanMembers(channel: VoiceBasedChannel): GuildMember[] {
  return [...channel.members.values()].filter((member) => !member.user.bot);
}

function isUnknownChannel(error: unknown): boolean {
  return error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownChannel;
}

/**
 * Delete a temporary channel. The record is removed only when the channel is really gone
 * (deleted now, or already deleted): a failed delete keeps it, so the next event tries again.
 */
export async function deleteTempChannel(
  guild: Guild,
  map: TempChannelMap,
  key: string,
  reason: string,
): Promise<boolean> {
  const record = map.get(key);
  const channelId = record?.channel ?? key;
  const channel = guild.guild.channels.cache.get(channelId);

  if (!channel) {
    map.delete(key);
    return true;
  }

  try {
    await channel.delete(reason);
    map.delete(key);
    return true;
  } catch (error) {
    if (isUnknownChannel(error) || !guild.guild.channels.cache.has(channelId)) {
      map.delete(key);
      return true;
    }
    console.error(`[JTC] Failed to delete channel ${channelId}:`, error);
    return false;
  }
}

/**
 * Hand a temporary channel to another member: the previous owner loses the owner overwrite, the
 * new one gets it, and the record follows. Used by the owner select and by "new channel" mode.
 */
export async function transferTempChannel(
  map: TempChannelMap,
  channel: VoiceBasedChannel,
  fromId: string,
  toId: string,
): Promise<void> {
  const previous = channel.permissionOverwrites.cache.get(fromId);
  if (previous && previous.type === OverwriteType.Member) {
    await channel.permissionOverwrites.delete(fromId).catch((error) => {
      console.error(`[JTC] Could not remove the old owner's permissions in ${channel.id}:`, error);
    });
  }

  await channel.permissionOverwrites.edit(toId, OWNER_OVERWRITE, { type: OverwriteType.Member });

  map.set(channel.id, { channel: channel.id, owner: toId });
}

/** A random member of the channel other than `exceptId`, people first. */
export function pickRandomMember(
  channel: VoiceBasedChannel,
  exceptId: string,
): GuildMember | undefined {
  const candidates = humanMembers(channel).filter((member) => member.id !== exceptId);
  if (candidates.length === 0) return undefined;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

/**
 * A voice channel in the Join To Create category that the map lost (created before the race fix,
 * or while the bot was restarting): its very first message is the bot's control panel.
 */
export async function isOrphanTempChannel(
  client: Client,
  channel: VoiceBasedChannel,
  lobbyId: string | null,
  categoryId: string | null,
): Promise<boolean> {
  if (channel.type !== ChannelType.GuildVoice) return false;
  if (channel.id === lobbyId) return false;
  if (!categoryId || channel.parentId !== categoryId) return false;

  try {
    // Messages after the channel's own snowflake, oldest first: the first one ever posted
    const first = (await channel.messages.fetch({ after: channel.id, limit: 1 })).first();
    if (!first || first.author.id !== client.user?.id) return false;
    return first.components.some(
      (row) =>
        "components" in row &&
        (row.components as { customId?: string | null }[]).some(
          (c) => c.customId === JTC_PRESET_SELECT_ID || c.customId === JTC_PRESET_SAVE_ID,
        ),
    );
  } catch {
    return false;
  }
}
