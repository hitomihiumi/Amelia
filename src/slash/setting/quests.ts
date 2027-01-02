import type { SlashCommand } from "../../types/helpers";
import { type ChatInputCommandInteraction, type Client, MessageFlagsBitField } from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { currencyEmoji, money } from "../../helpers/money";
import { readQuestInfo, reloadQuestGuilds, writeQuestSettings } from "../../helpers/quests";
import {
  canManageSettings,
  onOff,
  refuseSettings,
  settingsEmbed,
} from "../../helpers/settingsPanel";
import { normalizeQuestSettings, QUEST_LIMITS, type QuestType } from "../../types/helpers";
import { t } from "../../i18n/helpers";

/** The option that switches each kind of quest, with what it says in every language. */
const TYPE_OPTIONS: Array<{
  name: string;
  type: QuestType;
  description: string;
  local: { ru: string; uk: string };
}> = [
  {
    name: "messages",
    type: "messages",
    description: "Quests about messages in chat",
    local: { ru: "Квесты про сообщения в чате", uk: "Квести про повідомлення в чаті" },
  },
  {
    name: "voice",
    type: "voice_minutes",
    description: "Quests about time in voice chat (needs the level system)",
    local: {
      ru: "Квесты про время в голосовых каналах (нужна система уровней)",
      uk: "Квести про час у голосових каналах (потрібна система рівнів)",
    },
  },
  {
    name: "work",
    type: "work",
    description: "Quests about /eco work",
    local: { ru: "Квесты про /eco work", uk: "Квести про /eco work" },
  },
  {
    name: "claim",
    type: "claim",
    description: "Quests about claiming timely, daily and weekly rewards",
    local: {
      ru: "Квесты про получение наград timely, daily и weekly",
      uk: "Квести про отримання нагород timely, daily і weekly",
    },
  },
  {
    name: "pay",
    type: "pay",
    description: "Quests about transfers to other members",
    local: {
      ru: "Квесты про переводы другим участникам",
      uk: "Квести про перекази іншим учасникам",
    },
  },
  {
    name: "reactions",
    type: "reactions",
    description: "Quests about reactions to other members' messages",
    local: {
      ru: "Квесты про реакции на сообщения других участников",
      uk: "Квести про реакції на повідомлення інших учасників",
    },
  },
];

module.exports = {
  name: "quests",
  description: "📜 Show or change the settings of the daily quests.",
  cooldown: 3,
  locale: {
    ru: "📜 Показать или изменить настройки ежедневных квестов.",
    uk: "📜 Показати або змінити налаштування щоденних квестів.",
  },
  options: [
    {
      name: "enabled",
      description: "Give members daily quests",
      type: "BOOLEAN",
      required: false,
      local: {
        ru: "Выдавать участникам ежедневные квесты",
        uk: "Видавати учасникам щоденні квести",
      },
    },
    {
      name: "per_day",
      description: "How many quests a member gets every day",
      type: "INTEGER",
      required: false,
      min: QUEST_LIMITS.per_day.min,
      max: QUEST_LIMITS.per_day.max,
      local: {
        ru: "Сколько квестов в день получает участник",
        uk: "Скільки квестів на день отримує учасник",
      },
    },
    {
      name: "reward",
      description: "What a quest of average difficulty pays",
      type: "INTEGER",
      required: false,
      min: QUEST_LIMITS.reward.min,
      max: QUEST_LIMITS.reward.max,
      local: {
        ru: "Награда за квест средней сложности",
        uk: "Нагорода за квест середньої складності",
      },
    },
    {
      name: "bonus",
      description: "What finishing every quest of the day pays on top",
      type: "INTEGER",
      required: false,
      min: QUEST_LIMITS.bonus.min,
      max: QUEST_LIMITS.bonus.max,
      local: {
        ru: "Бонус за выполнение всех квестов дня",
        uk: "Бонус за виконання всіх квестів дня",
      },
    },
    {
      name: "utc_offset",
      description: "Hours from UTC where the day of your server starts",
      type: "INTEGER",
      required: false,
      min: QUEST_LIMITS.utc_offset.min,
      max: QUEST_LIMITS.utc_offset.max,
      local: {
        ru: "Смещение от UTC в часах, с которого начинается день сервера",
        uk: "Зсув від UTC у годинах, з якого починається день сервера",
      },
    },
    {
      name: "streak_percent",
      description: "Bonus per day in a row on which every quest was finished, in percent (0 = off)",
      type: "INTEGER",
      required: false,
      min: QUEST_LIMITS.streak_percent.min,
      max: QUEST_LIMITS.streak_percent.max,
      local: {
        ru: "Надбавка к бонусу за каждый день серии, в процентах (0 — выключить)",
        uk: "Надбавка до бонусу за кожен день серії, у відсотках (0 — вимкнути)",
      },
    },
    {
      name: "streak_days",
      description: "How many days of a streak count towards the bonus",
      type: "INTEGER",
      required: false,
      min: QUEST_LIMITS.streak_max_days.min,
      max: QUEST_LIMITS.streak_max_days.max,
      local: {
        ru: "Сколько дней серии учитывается в надбавке",
        uk: "Скільки днів серії враховується в надбавці",
      },
    },
    ...TYPE_OPTIONS.map((option) => ({
      name: option.name,
      description: option.description,
      type: "BOOLEAN" as const,
      required: false,
      local: option.local,
    })),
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

    const { settings: current } = await readQuestInfo(interaction.guild.id);
    const { options } = interaction;
    const pick = <T>(value: T | null, old: T): T => (value === null ? old : value);

    const types = new Set(current.types);
    for (const option of TYPE_OPTIONS) {
      const value = options.getBoolean(option.name);
      if (value === true) types.add(option.type);
      if (value === false) types.delete(option.type);
    }

    const next = normalizeQuestSettings({
      enabled: pick(options.getBoolean("enabled"), current.enabled),
      per_day: pick(options.getInteger("per_day"), current.per_day),
      reward: pick(options.getInteger("reward"), current.reward),
      bonus: pick(options.getInteger("bonus"), current.bonus),
      utc_offset: pick(options.getInteger("utc_offset"), current.utc_offset),
      streak_percent: pick(options.getInteger("streak_percent"), current.streak_percent),
      streak_max_days: pick(options.getInteger("streak_days"), current.streak_max_days),
      types: [...types],
    });

    const changed = JSON.stringify(next) !== JSON.stringify(current);
    if (changed) {
      await writeQuestSettings(interaction.guild.id, next);
      await reloadQuestGuilds();
    }

    const emoji = await currencyEmoji(client, guild);
    const offset = `UTC${next.utc_offset >= 0 ? "+" : ""}${next.utc_offset}`;

    await interaction.editReply({
      embeds: [
        settingsEmbed(
          client,
          interaction.guildId,
          t(client, lang, "quests.settings.title"),
          [
            {
              name: t(client, lang, "quests.settings.status"),
              value: onOff(client, lang, next.enabled),
            },
            { name: t(client, lang, "quests.settings.per_day"), value: String(next.per_day) },
            { name: t(client, lang, "quests.settings.reward"), value: money(emoji, next.reward) },
            { name: t(client, lang, "quests.settings.bonus"), value: money(emoji, next.bonus) },
            { name: t(client, lang, "quests.settings.utc_offset"), value: offset },
            {
              name: t(client, lang, "quests.settings.streak_percent"),
              value:
                next.streak_percent > 0
                  ? `+${next.streak_percent}%`
                  : t(client, lang, "extras.none"),
            },
            {
              name: t(client, lang, "quests.settings.streak_days"),
              value: String(next.streak_max_days),
            },
            {
              name: t(client, lang, "quests.settings.types"),
              value: next.types
                .map((type) => t(client, lang, `quests.settings.type_names.${type}`))
                .join(", "),
            },
          ],
          t(client, lang, changed ? "extras.saved" : "extras.unchanged"),
        ),
      ],
    });
  },
} as SlashCommand;
