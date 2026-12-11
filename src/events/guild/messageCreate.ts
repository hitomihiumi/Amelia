import { Command, Levels } from "../../types/helpers";
import { Client, ChannelType, Message } from "discord.js";
import { Guild } from "../../helpers";
import {
  onCoolDown,
  escapeRegex,
  getNextLevelXP,
  userLevelIgnoreCheck,
  awardLevelRole,
} from "../../handlers/functions";
import { t } from "../../i18n/helpers";
import { announceLevelUp } from "../../helpers/levelAnnouncement";
import { handleAiMessage } from "../../helpers/ai";
import { MIN_MESSAGE_LENGTH, trackQuest } from "../../helpers/quests";
import { trackBossMessage } from "../../helpers/boss/tracker";

module.exports = async (client: Client, message: Message) => {
  if (message.author.bot) return;
  if (!client.user) return;
  if (message.channel.type === ChannelType.DM) return;
  if (message.partial) await message.fetch();
  if (!message.guild) return;
  if (!message.member) return;

  const guild = new Guild(client, message.guild);

  // One query for everything every message needs, instead of one per setting.
  const [lang, prefix, levelS] = (await guild.getMany([
    "settings.language",
    "settings.prefix",
    "utils.levels",
  ])) as [string, string, Levels];

  const prefixRegex = new RegExp(`^(<@!?${client.user.id}>|${escapeRegex(prefix)})\\s*`);
  if (!prefixRegex.test(message.content)) {
    // A line of chat counts toward the daily quests (short ones and spam are filtered there).
    if (message.content.trim().length >= MIN_MESSAGE_LENGTH) {
      trackQuest(message.guild.id, message.author.id, "messages");
    }

    // Hurts the raid boss of the server when there is one (the filters are in the tracker).
    trackBossMessage(message);

    // Runs next to the level system, so a slow answer never holds back the XP.
    handleAiMessage(client, message, guild).catch((error) =>
      console.error("[AI] Message handler failed:".red, error),
    );

    if (levelS.enabled && !userLevelIgnoreCheck(message.member, levelS, message.channelId)) {
      const member = guild.getUser(message.author.id);

      const rand = Math.floor(Math.random() * 4) + 2;

      await member.add("level.total_xp", rand);
      await member.add("level.xp", rand);
      await member.add("level.message_count", 1);

      if (getNextLevelXP(await member.get("level.level")) <= (await member.get("level.xp"))) {
        await member.add("level.level", 1);
        await member.set("level.xp", 0);

        awardLevelRole(message.member, levelS, await member.get("level.level"));

        await announceLevelUp(client, {
          message,
          levels: levelS,
          lang,
          level: await member.get("level.level"),
          totalXp: await member.get("level.total_xp"),
          messageCount: await member.get("level.message_count"),
          cardOptions: await member.get("custom.level_up"),
        }).catch((error) => console.error("[Levels] Failed to announce a level-up:".red, error));
      }
    }

    return;
  }

  // @ts-ignore
  const [, matchedPrefix] = message.content.match(prefixRegex);
  const args = message.content.slice(matchedPrefix.length).trim().split(/ +/).filter(Boolean);
  const commandName = args.shift()?.toLowerCase() as string;

  if (!commandName || commandName.length === 0) {
    if (matchedPrefix.includes(client.user.id)) {
      return message.reply(t(client, lang, "events.message_create.prefix", prefix));
    }
  }

  const command =
    (client.holder.cmds.commands.get(commandName) as unknown as Command) ||
    (client.holder.cmds.aliases.get(commandName) as unknown as Command);
  if (!command) {
    // "@Amelia some words": not a command, so it is talk meant for the AI.
    if (matchedPrefix.includes(client.user.id)) {
      await handleAiMessage(client, message, guild).catch((error) =>
        console.error("[AI] Message handler failed:".red, error),
      );
    }
    return;
  }

  if (command) {
    if (onCoolDown(message, command, client)) {
      return message.reply({
        embeds: [
          client.holder.embed.error(
            lang,
            t(
              client,
              lang,
              "events.message_create.cooldown",
              onCoolDown(message, command, client),
              command.name,
            ),
          ),
        ],
      });
    }
    if (command.allowedUsers.length > 0 && !command.allowedUsers.includes(message.author.id)) {
      return;
    }
    await command.run(client, message, args);
  }
};
