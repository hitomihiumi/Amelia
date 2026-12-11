import type { SlashCommand } from "../../types/helpers";
import { type ChatInputCommandInteraction, type Client } from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { statusPayload } from "../../helpers/boss/runtime";
import { bossEnabled } from "../../helpers/boss/runtime";
import { damageOf, getActiveFight } from "../../helpers/boss/service";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "status",
  description: "👹 Show the boss that is here now: its HP, time and best fighters.",
  cooldown: 5,
  locale: {
    ru: "👹 Показать текущего босса: HP, время и лучших бойцов.",
    uk: "👹 Показати поточного боса: HP, час і найкращих бійців.",
  },
  options: [],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild) return;
    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");

    const { on } = await bossEnabled(interaction.guild.id);
    if (!on) {
      return interaction.reply({
        embeds: [client.holder.embed.error(lang, t(client, lang, "boss.messages.disabled"))],
        flags: 64,
      });
    }

    await interaction.deferReply();
    const fight = await getActiveFight(interaction.guild.id);
    if (!fight) {
      return interaction.editReply({
        embeds: [client.holder.embed.info(lang, t(client, lang, "boss.messages.no_boss_now"))],
      });
    }

    const payload = await statusPayload(client, interaction.guild, lang, fight);
    const mine = await damageOf(fight.id, interaction.user.id);
    await interaction.editReply({
      ...payload,
      content:
        mine > 0 ? t(client, lang, "boss.embed.your_damage", mine.toLocaleString()) : undefined,
    });
  },
} as SlashCommand;
