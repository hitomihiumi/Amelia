import type { Button } from "../../types/helpers";
import { type ButtonInteraction, type Client, MessageFlagsBitField } from "discord.js";
import { Guild } from "../../helpers";
import { currencyEmoji, money } from "../../helpers/money";
import {
  QUEST_CLAIM_ID,
  claimQuests,
  dayKey,
  flushQuestProgress,
  getQuestDay,
  questPanel,
  readQuestInfo,
} from "../../helpers/quests";
import { t } from "../../i18n/helpers";

/**
 * The claim button under `/eco quests`: `I_quests:claim|<member>|<day>`.
 * Only the member the quests belong to can press it, and only on the day they were drawn for.
 */
module.exports = {
  customId: QUEST_CLAIM_ID,
  run: async (client: Client, interaction: ButtonInteraction) => {
    if (!interaction.guild) return;

    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");
    const [, ownerId, day] = interaction.customId.split("|");

    const tell = (text: string, kind: "error" | "info" = "error") =>
      interaction.reply({
        embeds: [client.holder.embed[kind](lang, text)],
        flags: MessageFlagsBitField.Flags.Ephemeral,
      });

    if (interaction.user.id !== ownerId) {
      return tell(t(client, lang, "quests.messages.not_yours"));
    }

    const info = await readQuestInfo(interaction.guild.id);
    if (!info.settings.enabled) return tell(t(client, lang, "quests.messages.disabled"));
    if (dayKey(Date.now(), info.settings.utc_offset) !== day) {
      return tell(t(client, lang, "quests.messages.stale"));
    }

    await interaction.deferUpdate();
    await flushQuestProgress();

    const result = await claimQuests(interaction.guild.id, interaction.user.id, info);
    const emoji = await currencyEmoji(client, guild);

    const view = await getQuestDay(interaction.guild.id, interaction.user.id, info);
    await interaction.editReply(
      questPanel(
        client,
        lang,
        view,
        interaction.user.id,
        emoji,
        interaction.guildId,
        info.settings,
      ),
    );

    if (!result.ok) {
      const key =
        result.error === "overflow" ? "quests.messages.overflow" : "quests.messages.nothing";
      await interaction.followUp({
        embeds: [
          client.holder.embed[result.error === "overflow" ? "error" : "info"](
            lang,
            t(client, lang, key),
          ),
        ],
        flags: MessageFlagsBitField.Flags.Ephemeral,
      });
      return;
    }

    const lines = [
      t(client, lang, "quests.messages.claimed", money(emoji, result.reward), result.claimed),
    ];
    if (result.bonus > 0) {
      lines.push(t(client, lang, "quests.messages.bonus", money(emoji, result.bonus)));
    }
    if (result.streakBonus > 0) {
      lines.push(
        t(
          client,
          lang,
          "quests.messages.streak_bonus",
          result.streak,
          money(emoji, result.streakBonus),
        ),
      );
    }
    await interaction.followUp({
      embeds: [client.holder.embed.success(lang, lines.join("\n"))],
      flags: MessageFlagsBitField.Flags.Ephemeral,
    });
  },
} as Button;
