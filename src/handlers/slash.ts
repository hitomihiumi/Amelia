import { Client } from "discord.js";
import { commandLoader } from "./cmdLoaders";
import { setCommandDefinitions, syncAllGuildCommands, syncGuildCommandsSoon } from "./commandSync";

module.exports = async (client: Client) => {
  try {
    let commands = new Array();
    const loader = commandLoader(client);

    commands = loader.load(commands);
    setCommandDefinitions(commands);

    client.on("clientReady", async () => {
      try {
        console.log("Started refreshing application (/) commands.".yellow);
        // Each server gets its own copy of the commands, with the required permissions it set
        // (src/handlers/commandSync.ts)
        await syncAllGuildCommands(client);
        console.log("Successfully reloaded application (/) commands.".green);
      } catch (error: any) {
        console.log(String(error?.stack ?? error).bgRed);
      }
    });
    client.on("guildCreate", (guild) => syncGuildCommandsSoon(client, guild.id));
  } catch (e: any) {
    console.log(String(e.stack).bgRed);
  }
};
