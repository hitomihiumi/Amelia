import type { SlashCommand } from "../../types/helpers";
import { type ChatInputCommandInteraction, type Client, MessageFlagsBitField } from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { currencyEmoji, money } from "../../helpers/money";
import {
  canManageSettings,
  onOff,
  refuseSettings,
  settingsEmbed,
} from "../../helpers/settingsPanel";
import { readTransferSettings, writeTransferSettings } from "../../helpers/transfers";
import { normalizeTransferSettings, TRANSFER_LIMITS } from "../../types/helpers";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "transfers",
  description: "💸 Show or change the settings of transfers between members.",
  cooldown: 3,
  locale: {
    ru: "💸 Показать или изменить настройки переводов между участниками.",
    uk: "💸 Показати або змінити налаштування переказів між учасниками.",
  },
  options: [
    {
      name: "enabled",
      description: "Let members send money to each other",
      type: "BOOLEAN",
      required: false,
      local: {
        ru: "Разрешить участникам отправлять друг другу деньги",
        uk: "Дозволити учасникам надсилати один одному гроші",
      },
    },
    {
      name: "min",
      description: "The smallest amount of one transfer",
      type: "INTEGER",
      required: false,
      min: TRANSFER_LIMITS.amount.min,
      max: TRANSFER_LIMITS.amount.max,
      local: { ru: "Минимальная сумма одного перевода", uk: "Мінімальна сума одного переказу" },
    },
    {
      name: "max",
      description: "The largest amount of one transfer (0: no limit)",
      type: "INTEGER",
      required: false,
      min: 0,
      max: TRANSFER_LIMITS.amount.max,
      local: {
        ru: "Максимальная сумма одного перевода (0: без ограничений)",
        uk: "Максимальна сума одного переказу (0: без обмежень)",
      },
    },
    {
      name: "fee",
      description: "Percent of every transfer the server keeps",
      type: "INTEGER",
      required: false,
      min: TRANSFER_LIMITS.fee_percent.min,
      max: TRANSFER_LIMITS.fee_percent.max,
      local: {
        ru: "Процент от каждого перевода, который забирает сервер",
        uk: "Відсоток від кожного переказу, який забирає сервер",
      },
    },
    {
      name: "daily_limit",
      description: "How much one member may send in 24 hours (0: no limit)",
      type: "INTEGER",
      required: false,
      min: 0,
      max: TRANSFER_LIMITS.amount.max,
      local: {
        ru: "Сколько один участник может отправить за 24 часа (0: без ограничений)",
        uk: "Скільки один учасник може надіслати за 24 години (0: без обмежень)",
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

    const current = await readTransferSettings(interaction.guild.id);
    const { options } = interaction;
    const pick = <T>(value: T | null, old: T): T => (value === null ? old : value);

    const next = normalizeTransferSettings({
      enabled: pick(options.getBoolean("enabled"), current.enabled),
      min_amount: pick(options.getInteger("min"), current.min_amount),
      max_amount: pick(options.getInteger("max"), current.max_amount),
      fee_percent: pick(options.getInteger("fee"), current.fee_percent),
      daily_limit: pick(options.getInteger("daily_limit"), current.daily_limit),
    });

    const changed = JSON.stringify(next) !== JSON.stringify(current);
    if (changed) await writeTransferSettings(interaction.guild.id, next);

    const emoji = await currencyEmoji(client, guild);
    const amountOrNone = (value: number) =>
      value > 0 ? money(emoji, value) : t(client, lang, "extras.unlimited");

    await interaction.editReply({
      embeds: [
        settingsEmbed(
          client,
          interaction.guildId,
          t(client, lang, "transfers.settings.title"),
          [
            {
              name: t(client, lang, "transfers.settings.status"),
              value: onOff(client, lang, next.enabled),
            },
            {
              name: t(client, lang, "transfers.settings.min"),
              value: money(emoji, next.min_amount),
            },
            {
              name: t(client, lang, "transfers.settings.max"),
              value: amountOrNone(next.max_amount),
            },
            { name: t(client, lang, "transfers.settings.fee"), value: `${next.fee_percent}%` },
            {
              name: t(client, lang, "transfers.settings.daily_limit"),
              value: amountOrNone(next.daily_limit),
            },
          ],
          t(client, lang, changed ? "extras.saved" : "extras.unchanged"),
        ),
      ],
    });
  },
} as SlashCommand;
