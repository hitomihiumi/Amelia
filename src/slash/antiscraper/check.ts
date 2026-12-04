import { SlashCommand } from "../../types/helpers";
import { Client, ChatInputCommandInteraction, MessageFlagsBitField } from "discord.js";
import { defaultPermissions } from "../../helpers";
import { prepareModeration } from "../../helpers/moderation";
import { checkEmbed, findAccount } from "../../helpers/antiScraper";

module.exports = {
  name: "check",
  description: "🔎 Show what the anti-scraper knows about an account.",
  cooldown: 3,
  locale: {
    ru: "🔎 Показать, что анти-скрейпер знает об аккаунте.",
    uk: "🔎 Показати, що анти-скрейпер знає про акаунт.",
  },
  options: [
    {
      name: "user",
      description: "Account to check",
      required: true,
      type: "USER",
      local: { ru: "Аккаунт для проверки", uk: "Акаунт для перевірки" },
    },
  ],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    const ctx = await prepareModeration(client, interaction);
    if (!ctx) return;

    await interaction.deferReply({ flags: MessageFlagsBitField.Flags.Ephemeral });

    const user = interaction.options.getUser("user", true);
    const account = await findAccount(user.id);

    await interaction.editReply({ embeds: [checkEmbed(client, ctx.lang, user, account)] });
  },
} as SlashCommand;
