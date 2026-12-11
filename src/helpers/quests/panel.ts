import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
  EmbedBuilder,
} from "discord.js";
import { t } from "../../i18n/helpers";
import { isQuestType } from "../../types/helpers/QuestSchema";
import { money } from "../money";
import { progressBar } from "./rules";
import type { QuestDayView } from "./service";

/** The id of the claim button (`I_quests:claim|<member>|<day>`), registered in `components/buttons`. */
export const QUEST_CLAIM_ID = "I_quests:claim";

/** The message about a member's quests of the day, with the button to claim what is finished. */
export function questPanel(
  client: Client,
  lang: string,
  view: QuestDayView,
  userId: string,
  emoji: string,
): { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] } {
  const lines = view.quests.map((quest) => {
    const done = quest.progress >= quest.target;
    const icon = quest.claimedAt ? "✅" : done ? "🎁" : "🔸";
    const label = isQuestType(quest.type)
      ? t(client, lang, `quests.types.${quest.type}`, quest.target)
      : quest.type;
    const state = quest.claimedAt
      ? t(client, lang, "quests.embed.claimed")
      : done
        ? t(client, lang, "quests.embed.done")
        : `${quest.progress}/${quest.target}`;

    return (
      `${icon} **${label}**\n` +
      `${progressBar(quest.progress, quest.target)} ${state} · ` +
      `${t(client, lang, "quests.embed.reward")}: ${money(emoji, quest.reward)}`
    );
  });

  if (view.bonus > 0) {
    lines.push(
      `${view.bonusClaimed ? "✅" : "🌟"} ${t(client, lang, "quests.embed.bonus", money(emoji, view.bonus))}`,
    );
  }

  const reset = t(client, lang, "quests.embed.reset", `<t:${Math.floor(view.resetsAt / 1000)}:R>`);

  const embed = new EmbedBuilder()
    .setColor(client.holder.colors.info)
    .setTitle(t(client, lang, "quests.title"))
    .setDescription(`${lines.join("\n\n")}\n\n-# ${reset}`);

  const claimable = view.quests.some((quest) => !quest.claimedAt && quest.progress >= quest.target);
  const button = new ButtonBuilder()
    .setCustomId(`${QUEST_CLAIM_ID}|${userId}|${view.day}`)
    .setLabel(t(client, lang, "quests.embed.claim_button"))
    .setEmoji("🎁")
    .setStyle(ButtonStyle.Success)
    .setDisabled(!claimable);

  return {
    embeds: [embed],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
  };
}
