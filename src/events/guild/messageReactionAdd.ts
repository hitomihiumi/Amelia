import type { Client, MessageReaction, PartialMessageReaction, PartialUser, User } from "discord.js";
import { trackQuest } from "../../helpers/quests";

module.exports = async (
  client: Client,
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
) => {
  if (user.bot) return;

  // Only a reaction to somebody else's message counts toward a quest. A message that is not
  // cached has no known author, and fetching it for every reaction is not worth a quest.
  const author = reaction.message.author;
  if (!author || author.id === user.id || author.bot) return;

  trackQuest(reaction.message.guildId, user.id, "reactions");
};
