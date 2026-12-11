import type { SlashCommand } from "../../types/helpers";
import { type ChatInputCommandInteraction, type Client, MessageFlagsBitField } from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { spawnBoss } from "../../helpers/boss/runtime";
import { canManageSettings, refuseSettings } from "../../helpers/settingsPanel";
import { BUILTIN_BOSSES } from "../../types/helpers/BossSchema";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "spawn",
  description: "👹 Call a raid boss now.",
  cooldown: 5,
  locale: {
    ru: "👹 Вызвать рейд-босса прямо сейчас.",
    uk: "👹 Викликати рейд-боса просто зараз.",
  },
  options: [
    {
      name: "boss",
      description: "A built-in boss (random among the enabled ones by default)",
      type: "STRING_CHOICE",
      choices: BUILTIN_BOSSES.map((boss) => ({ name: boss.key, value: boss.key })),
      required: false,
      local: {
        ru: "Встроенный босс (по умолчанию случайный из включённых)",
        uk: "Вбудований бос (за замовчуванням випадковий із увімкнених)",
      },
    },
    {
      name: "custom",
      description: "The name of a boss your server made",
      type: "STRING",
      required: false,
      local: {
        ru: "Название босса, созданного на вашем сервере",
        uk: "Назва боса, створеного на вашому сервері",
      },
    },
  ],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild) return;
    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");
    if (!canManageSettings(interaction)) return refuseSettings(client, interaction, lang);

    await interaction.deferReply({ flags: MessageFlagsBitField.Flags.Ephemeral });
    const result = await spawnBoss(client, interaction.guild.id, {
      // Where the command was used, when the server has no channel for bosses.
      channelId: undefined,
      wanted: {
        builtin: interaction.options.getString("boss"),
        custom: interaction.options.getString("custom"),
      },
    }).then(async (first) => {
      if (first.ok || first.error !== "no_channel") return first;
      return spawnBoss(client, interaction.guild!.id, {
        channelId: interaction.channelId,
        wanted: {
          builtin: interaction.options.getString("boss"),
          custom: interaction.options.getString("custom"),
        },
      });
    });

    if (!result.ok) {
      return interaction.editReply({
        embeds: [
          client.holder.embed.error(lang, t(client, lang, `boss.messages.${result.error}` as any)),
        ],
      });
    }
    await interaction.editReply({
      embeds: [
        client.holder.embed.success(
          lang,
          t(
            client,
            lang,
            "boss.messages.spawned",
            result.fight.name,
            `<#${result.fight.channelId}>`,
          ),
        ),
      ],
    });
  },
} as SlashCommand;
