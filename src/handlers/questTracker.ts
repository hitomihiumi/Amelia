import type { Client } from "discord.js";
import { flushQuestProgress, reloadQuestGuilds } from "../helpers/quests";

/** How often the counted progress is written to the database. */
const FLUSH_MS = 5_000;

/**
 * Starts the quest tracker: loads the servers that have quests on once the bot is ready, then
 * writes what members did (messages, voice, reactions...) every few seconds.
 * The counting itself is `trackQuest` in `helpers/quests/tracker.ts`.
 */
module.exports = (client: Client) => {
  client.once("clientReady", async () => {
    await reloadQuestGuilds();

    setInterval(() => {
      flushQuestProgress().catch((error) => console.error("[Quests] Flush failed:", error));
    }, FLUSH_MS);
  });
};
