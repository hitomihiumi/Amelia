import { Client, Guild } from "discord.js";
import { Guild as GuildClass } from "../../helpers/Guild";
import { reconcileAutoModeration } from "../../handlers/autoModeration";
import { syncGuildMembers } from "../../helpers/members";

module.exports = async (client: Client, guild: Guild) => {
  new GuildClass(client, guild);
  await reconcileAutoModeration(client, guild);

  // The bot comes back to a server it knew: members who left while it was away are marked.
  syncGuildMembers(guild).catch((error) =>
    console.error(`[Members] Could not index ${guild.id}:`.red, error),
  );
};
