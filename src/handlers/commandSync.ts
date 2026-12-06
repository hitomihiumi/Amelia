import { Client, REST, RESTPostAPIApplicationCommandsJSONBody, Routes } from "discord.js";
import { Guild } from "../helpers";
import {
  type PermissionSubject,
  type StoredCommandPermission,
  resolveCommandPermission,
} from "../helpers/commandPermissions";

/**
 * Slash commands are registered on every server separately (guild commands), each with the
 * default member permission the server set in the dashboard or with /permissions: /purge can need
 * Manage Messages on one server and Administrator on another. Global commands cannot do this, they
 * have one value for every server. All commands are server-only, so nothing is lost.
 *
 * The dashboard updates the permission of the registered commands itself when it saves; the bot
 * registers everything again when it starts, joins a server, or /permissions changes a command.
 */

let definitions: RESTPostAPIApplicationCommandsJSONBody[] = [];

export function setCommandDefinitions(commands: RESTPostAPIApplicationCommandsJSONBody[]): void {
  definitions = commands;
}

/** The definitions with the server's own required permissions. */
export function guildCommandBody(
  client: Client,
  entries: Record<string, StoredCommandPermission> | null | undefined,
): RESTPostAPIApplicationCommandsJSONBody[] {
  return definitions.map((definition) => {
    const subject = client.holder.cmds.slashCommands.get(definition.name) as
      | PermissionSubject
      | undefined;
    if (!subject) return definition;

    const resolved = resolveCommandPermission(entries, subject);
    if (!resolved.configured) return definition;

    return {
      ...definition,
      default_member_permissions:
        resolved.permission === null ? null : resolved.permission.toString(),
    };
  });
}

function rest(client: Client): REST | null {
  if (!client.token) return null;
  return new REST({ version: "10" }).setToken(client.token);
}

/** Register the commands of one server with its settings. */
export async function syncGuildCommands(client: Client, guildId: string): Promise<void> {
  const api = rest(client);
  const djsGuild = client.guilds.cache.get(guildId);
  if (!api || !client.user || !djsGuild) return;

  const entries = (await new Guild(client, djsGuild).get("permissions.commands")) as
    | Record<string, StoredCommandPermission>
    | undefined;

  await api.put(Routes.applicationGuildCommands(client.user.id, guildId), {
    body: guildCommandBody(client, entries),
  });
}

/** `syncGuildCommands` that only logs failures: for callers that must not fail with it. */
export function syncGuildCommandsSoon(client: Client, guildId: string): void {
  syncGuildCommands(client, guildId).catch((error) =>
    console.log(`[Commands] Could not update the commands of ${guildId}: ${error}`.bgRed),
  );
}

/**
 * Every server, one after the other (discord.js waits out the rate limits), then the global
 * commands are removed: they would show every command twice next to the server's own.
 */
export async function syncAllGuildCommands(client: Client): Promise<void> {
  const api = rest(client);
  if (!api || !client.user) return;

  let failed = 0;
  for (const guildId of client.guilds.cache.keys()) {
    try {
      await syncGuildCommands(client, guildId);
    } catch (error) {
      failed++;
      console.log(`[Commands] Could not update the commands of ${guildId}: ${error}`.bgRed);
    }
  }

  await api.put(Routes.applicationCommands(client.user.id), { body: [] });

  if (failed) console.log(`[Commands] ${failed} server(s) kept their previous commands`.yellow);
}
