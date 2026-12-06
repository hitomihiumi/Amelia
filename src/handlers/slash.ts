import { REST, Routes, Client } from "discord.js";
import { commandLoader } from "./cmdLoaders";
module.exports = async (client: Client) => {
  try {
    let commands = new Array();
    const loader = commandLoader(client);

    commands = loader.load(commands);

    client.on("clientReady", async () => {
      if (!client.token || !client.user) return;
      const rest = new REST({ version: "10" }).setToken(client.token);
      try {
        console.log("Started refreshing application (/) commands.".yellow);
        // Global commands are shared by every server, so they carry the defaults from the code
        // (/ban: Ban Members, /purge: Manage Messages...). What a server sets in the dashboard is
        // checked when the command runs (extendedPermissionCommand): writing it into the global
        // commands applied one server's settings to all of them.
        for (const guildId of client.guilds.cache.keys()) {
          await rest
            .put(Routes.applicationGuildCommands(client.user.id, guildId), { body: [] })
            .catch((error: any) => console.log(String(error?.stack ?? error).bgRed));
        }
        await rest.put(Routes.applicationCommands(client.user.id), { body: commands });

        console.log("Successfully reloaded application (/) commands.".green);
      } catch (error: any) {
        console.log(String(error.stack).bgRed);
      }
    });
    client.on("guildCreate", async (guild) => {
      if (!client.token) return;
      const rest = new REST({ version: "10" }).setToken(client.token);
      try {
        console.log("Started refreshing application (/) commands.".yellow);
        if (!client.user) return;
        await rest.put(Routes.applicationGuildCommands(client.user.id, guild.id), {
          body: commands,
        });

        console.log("Successfully reloaded application (/) commands.".green);
      } catch (error: any) {
        console.log(String(error.stack).bgRed);
      }
    });
  } catch (e: any) {
    console.log(String(e.stack).bgRed);
  }
};
