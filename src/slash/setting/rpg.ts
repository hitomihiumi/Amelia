import type { SlashCommand } from "../../types/helpers";
import { type ChatInputCommandInteraction, type Client, MessageFlagsBitField } from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { readRpgSettings, writeRpgSettings } from "../../helpers/rpg";
import { currencyEmoji, money } from "../../helpers/money";
import {
  canManageSettings,
  onOff,
  refuseSettings,
  settingsEmbed,
} from "../../helpers/settingsPanel";
import { normalizeRpgSettings, RPG_LIMITS } from "../../types/helpers";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "rpg",
  description: "⚔️ Show or change the settings of the RPG.",
  cooldown: 3,
  locale: {
    ru: "⚔️ Показать или изменить настройки RPG.",
    uk: "⚔️ Показати або змінити налаштування RPG.",
  },
  options: [
    {
      name: "enabled",
      description: "Turn the RPG (characters, gear, bosses) on or off",
      type: "BOOLEAN",
      required: false,
      local: {
        ru: "Включить или выключить RPG (персонажи, экипировка, боссы)",
        uk: "Увімкнути або вимкнути RPG (персонажі, екіпірування, боси)",
      },
    },
    {
      name: "fallback_cap",
      description: "The highest character level when the level system is off",
      type: "INTEGER",
      required: false,
      min: RPG_LIMITS.fallback_cap.min,
      max: RPG_LIMITS.fallback_cap.max,
      local: {
        ru: "Максимальный уровень персонажа, когда система уровней выключена",
        uk: "Максимальний рівень персонажа, коли система рівнів вимкнена",
      },
    },
    {
      name: "starter_price",
      description: "What a piece of starter gear costs in the armory",
      type: "INTEGER",
      required: false,
      min: RPG_LIMITS.starter_price.min,
      max: RPG_LIMITS.starter_price.max,
      local: {
        ru: "Цена стартовой экипировки в оружейной",
        uk: "Ціна стартового екіпірування в збройовій",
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

    const current = await readRpgSettings(interaction.guild.id);
    const { options } = interaction;
    const pick = <T>(value: T | null, old: T): T => (value === null ? old : value);

    const next = normalizeRpgSettings({
      enabled: pick(options.getBoolean("enabled"), current.enabled),
      fallback_cap: pick(options.getInteger("fallback_cap"), current.fallback_cap),
      starter_price: pick(options.getInteger("starter_price"), current.starter_price),
    });

    const changed = JSON.stringify(next) !== JSON.stringify(current);
    if (changed) await writeRpgSettings(interaction.guild.id, next);

    const emoji = await currencyEmoji(client, guild);

    await interaction.editReply({
      embeds: [
        settingsEmbed(
          client,
          t(client, lang, "rpg.settings.title"),
          [
            {
              name: t(client, lang, "rpg.settings.status"),
              value: onOff(client, lang, next.enabled),
            },
            {
              name: t(client, lang, "rpg.settings.fallback_cap"),
              value: String(next.fallback_cap),
            },
            {
              name: t(client, lang, "rpg.settings.starter_price"),
              value: money(emoji, next.starter_price),
            },
          ],
          t(client, lang, changed ? "extras.saved" : "extras.unchanged"),
        ),
      ],
    });
  },
} as SlashCommand;
