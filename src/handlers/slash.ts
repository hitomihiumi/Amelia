import { REST, Routes, Guild as DJSGUILD, Client } from "discord.js";
import { Guild } from "../helpers";
import { commandLoader } from "./cmdLoaders";
import { SlashCommand } from "../types/helpers";
module.exports = async (client: Client) => {
  try {
    let commands = new Array();
    const loader = commandLoader(client);

    commands = loader.load(commands);

    client.on("clientReady", async () => {
      if (!client.token) return;
      const rest = new REST({ version: "10" }).setToken(client.token);
      try {
        console.log("Started refreshing application (/) commands.".yellow);
        for (const guild of client.guilds.cache) {
          let copyCMDS = await changeDefaultPermission(commands, guild[1], client);
          if (!client.user) return;
          rest
            .put(Routes.applicationGuildCommands(client.user.id, guild[1].id), { body: [] })
            .then(() => {
              if (!client.user) return;
              rest.put(Routes.applicationCommands(client.user.id), { body: copyCMDS });
            });
        }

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

async function changeDefaultPermission(cmds: any[], djsguild: DJSGUILD, client: Client) {
  const guild = new Guild(client, djsguild);
  const permissions = await guild.get("permissions.commands");
  if (!permissions) return cmds;
  let copyCMDS = cmds;
  for (const cmd of copyCMDS) {
    // Standalone commands (/ban, /warn...) follow the permission set for their category ("mod")
    const category = (client.holder.cmds.slashCommands.get(cmd.name) as SlashCommand | undefined)
      ?.category;
    const entry = permissions[cmd.name] ?? (category ? permissions[category] : undefined);
    if (entry?.permission) {
      cmd.default_member_permissions = String(entry.permission);
    }
  }
  return copyCMDS;
}
