import { Client } from "discord.js";
import {
  cachedAntiScraperSettings,
  handleJoin,
  markActivity,
  reloadAntiScraperSettings,
  runAntiScraperPass,
} from "../helpers/antiScraper";

/** How often members are checked for inactivity and expired evidence is recounted. */
const PASS_MS = 10 * 60_000;

/**
 * Anti-scraper (docs/ANTI_SCRAPER.md): checks every member who joins a server that has it on,
 * notes the first message and voice join of new members and runs the background pass.
 */
module.exports = (client: Client) => {
  const report = (what: string) => (error: unknown) =>
    console.error(`[AntiScraper] ${what} failed:`, error);

  client.on("clientReady", () => {
    void reloadAntiScraperSettings();
    setTimeout(() => void runAntiScraperPass(client), 60_000);
    setInterval(() => void runAntiScraperPass(client), PASS_MS);
  });

  client.on("guildMemberAdd", (member) => {
    handleJoin(client, member).catch(report("Join check"));
  });

  client.on("messageCreate", (message) => {
    if (!message.inGuild() || message.author.bot || message.webhookId) return;
    const settings = cachedAntiScraperSettings(message.guildId);
    if (!settings) return;
    markActivity(message.guildId, message.author.id, "message", settings).catch(
      report("Message activity"),
    );
  });

  client.on("voiceStateUpdate", (oldState, newState) => {
    if (!newState.channelId || oldState.channelId === newState.channelId) return;
    if (newState.member?.user.bot) return;
    const settings = cachedAntiScraperSettings(newState.guild.id);
    if (!settings) return;
    markActivity(newState.guild.id, newState.id, "voice", settings).catch(report("Voice activity"));
  });
};
