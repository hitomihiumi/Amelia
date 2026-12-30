import type { Client } from "discord.js";
import { syncGuildMembers } from "../helpers/members";

/** Pause between servers, so a bot on many of them does not ask for every member list at once. */
const PAUSE_MS = 2_000;

/**
 * After the bot is ready, compares the members of every server with the stored rows and marks whoever
 * left, was kicked or banned while the bot was off (and unmarks whoever came back). While the bot runs,
 * `guildMemberRemove`, `guildMemberAdd` and `guildBanAdd` keep the mark current. It runs in the
 * background and a failure on one server does not stop the others.
 */
module.exports = (client: Client) => {
  client.once("clientReady", async () => {
    for (const guild of client.guilds.cache.values()) {
      try {
        const result = await syncGuildMembers(guild);
        if (result.skipped) {
          console.warn(`[Members] ${guild.id}: member list skipped (${result.skipped}).`.yellow);
        } else if (result.left || result.back) {
          console.log(`[Members] ${guild.id}: ${result.left} left, ${result.back} came back.`.cyan);
        }
      } catch (error) {
        console.error(`[Members] Could not index ${guild.id}:`.red, error);
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  });
};
