import type { SlashCommand } from "../../types/helpers";
import type { ChatInputCommandInteraction, Client } from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { currencyEmoji } from "../../helpers/money";
import { flushQuestProgress, getQuestDay, questPanel, readQuestInfo } from "../../helpers/quests";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "quests",
  description: "📜 Your daily quests and their rewards.",
  cooldown: 3,
  locale: {
    ru: "📜 Ваши ежедневные квесты и награды за них.",
    uk: "📜 Ваші щоденні квести та нагороди за них.",
  },
  options: [],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild) return;

    await interaction.deferReply();

    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");

    const info = await readQuestInfo(interaction.guild.id);
    if (!info.settings.enabled) {
      return interaction.editReply({
        embeds: [client.holder.embed.error(lang, t(client, lang, "quests.messages.disabled"))],
      });
    }

    // What happened in the last few seconds is still waiting to be written.
    await flushQuestProgress();

    const view = await getQuestDay(interaction.guild.id, interaction.user.id, info);
    if (view.quests.length === 0) {
      return interaction.editReply({
        embeds: [
          client.holder.embed.info(lang, t(client, lang, "quests.embed.none"), interaction.guildId),
        ],
      });
    }

    const emoji = await currencyEmoji(client, guild);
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
  },
} as SlashCommand;
