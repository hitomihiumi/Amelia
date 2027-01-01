import {
  DiscordAPIError,
  DiscordjsErrorCodes,
  Guild as DiscordGuild,
  GuildBasedChannel,
  RESTJSONErrorCodes,
} from "discord.js";

/**
 * Whose channel an id from the settings is:
 * - `own`: it is on this server;
 * - `foreign`: it is on another server the bot is on;
 * - `missing`: Discord no longer has it;
 * - `unknown`: Discord did not answer, or the bot cannot see it. Nothing is proven.
 */
export type GuildChannelLookup =
  | { status: "own"; channel: GuildBasedChannel }
  | { status: "foreign" | "missing" | "unknown" };

/**
 * Find a channel by an id that came from the settings. The settings of a server must never reach a
 * channel of another one, so such an id is looked up here and not in `client.channels`, which knows
 * the channels of every server.
 */
export async function findGuildChannel(
  guild: DiscordGuild,
  channelId: string,
): Promise<GuildChannelLookup> {
  const known = guild.client.channels.cache.get(channelId);
  if (known && (known.isDMBased() || known.guildId !== guild.id)) return { status: "foreign" };

  try {
    const channel = await guild.channels.fetch(channelId);
    if (!channel) return { status: "missing" };
    return channel.guildId === guild.id ? { status: "own", channel } : { status: "foreign" };
  } catch (error) {
    if ((error as { code?: unknown })?.code === DiscordjsErrorCodes.GuildChannelUnowned) {
      return { status: "foreign" };
    }
    if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownChannel) {
      return { status: "missing" };
    }
    return { status: "unknown" };
  }
}
