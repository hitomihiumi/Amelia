import { SlashCommand } from "../../types/helpers";
import { Client, ChatInputCommandInteraction, MessageFlagsBitField } from "discord.js";
import { defaultPermissions } from "../../helpers";
import { findAccount, standingEmbed, standingUrl } from "../../helpers/antiScraper";

module.exports = {
  name: "standing",
  description: "🛡️ See whether the anti-scraper suspects your account, and why.",
  cooldown: 10,
  locale: {
    ru: "🛡️ Узнать, подозревает ли анти-скрейпер ваш аккаунт и почему.",
    uk: "🛡️ Дізнатися, чи підозрює анти-скрейпер ваш акаунт і чому.",
  },
  options: [],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ flags: MessageFlagsBitField.Flags.Ephemeral });

    // A personal answer: in the language of the person's Discord client.
    const lang = ["ru", "uk"].find((code) => interaction.locale.startsWith(code)) ?? "en";
    const account = await findAccount(interaction.user.id);

    await interaction.editReply({
      embeds: [standingEmbed(client, lang, interaction.user, account, standingUrl())],
    });
  },
} as SlashCommand;
