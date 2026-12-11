import type { SlashCommand } from "../../types/helpers";
import { type ChatInputCommandInteraction, type Client, MessageFlagsBitField } from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { stopBoss } from "../../helpers/boss/runtime";
import { canManageSettings, refuseSettings } from "../../helpers/settingsPanel";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "stop",
  description: "👹 End the current boss fight without rewards.",
  cooldown: 5,
  locale: {
    ru: "👹 Завершить текущий бой с боссом без наград.",
    uk: "👹 Завершити поточний бій із босом без нагород.",
  },
  options: [],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild) return;
    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");
    if (!canManageSettings(interaction)) return refuseSettings(client, interaction, lang);

    await interaction.deferReply({ flags: MessageFlagsBitField.Flags.Ephemeral });
    const fight = await stopBoss(client, interaction.guild.id);
    if (!fight) {
      return interaction.editReply({
        embeds: [client.holder.embed.error(lang, t(client, lang, "boss.messages.no_boss_now"))],
      });
    }
    await interaction.editReply({
      embeds: [
        client.holder.embed.success(lang, t(client, lang, "boss.messages.stopped", fight.name)),
      ],
    });
  },
} as SlashCommand;
