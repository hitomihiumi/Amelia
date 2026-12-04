import { Button } from "../../types/helpers";
import { ButtonInteraction, Client, GuildMember, MessageFlagsBitField } from "discord.js";
import { handleHoneypotTrigger, honeypotReply } from "../../helpers/antiScraper";

/** The bait button of an anti-scraper trap (`/antiscraper honeypot`). */
module.exports = {
  customId: "I_scraper:honeypot",
  run: async (client: Client, interaction: ButtonInteraction) => {
    if (!interaction.guild || !(interaction.member instanceof GuildMember)) return;

    const lang = ["ru", "uk"].find((code) => interaction.locale.startsWith(code)) ?? "en";
    await interaction.reply({
      content: honeypotReply(client, lang),
      flags: MessageFlagsBitField.Flags.Ephemeral,
    });

    await handleHoneypotTrigger(client, interaction.member, "button").catch((error) =>
      console.error("[AntiScraper] Trap button failed:", error),
    );
  },
} as Button;
