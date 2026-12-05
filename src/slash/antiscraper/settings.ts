import { SlashCommand } from "../../types/helpers";
import {
  Client,
  ChatInputCommandInteraction,
  GuildMember,
  MessageFlagsBitField,
  PermissionsBitField,
} from "discord.js";
import { defaultPermissions } from "../../helpers";
import { replyError } from "../../helpers/moderation";
import {
  readAntiScraperSettings,
  settingsEmbed,
  writeAntiScraperSettings,
} from "../../helpers/antiScraper";
import {
  ALERT_THRESHOLD_LIMITS,
  type AntiScraperMode,
  INACTIVE_DAYS_LIMITS,
  normalizeAntiScraperSettings,
} from "../../types/helpers";
import { Guild } from "../../helpers";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "settings",
  description: "⚙️ Show or change the anti-scraper settings of this server.",
  cooldown: 3,
  locale: {
    ru: "⚙️ Показать или изменить настройки анти-скрейпера на сервере.",
    uk: "⚙️ Показати або змінити налаштування анти-скрейпера на сервері.",
  },
  options: [
    {
      name: "enabled",
      description: "Check members who join",
      required: false,
      type: "BOOLEAN",
      local: { ru: "Проверять входящих участников", uk: "Перевіряти учасників, що заходять" },
    },
    {
      name: "mode",
      description: "Only record, or also alert the moderators",
      required: false,
      type: "STRING_CHOICE",
      choices: [
        { name: "Shadow: record only", value: "shadow" },
        { name: "Alert: tell the moderators", value: "alert" },
      ],
      local: {
        ru: "Только записывать или ещё оповещать модераторов",
        uk: "Лише записувати чи ще сповіщати модераторів",
      },
    },
    {
      name: "share",
      description: "Take part in the shared database (joins, inactive members, reports)",
      required: false,
      type: "BOOLEAN",
      local: {
        ru: "Участвовать в общей базе (входы, молчащие участники, репорты)",
        uk: "Брати участь у спільній базі (входи, мовчазні учасники, репорти)",
      },
    },
    {
      name: "alert_channel",
      description: "Channel for the alerts (the moderation log by default)",
      required: false,
      type: "CHANNEL",
      local: {
        ru: "Канал для оповещений (по умолчанию лог модерации)",
        uk: "Канал для сповіщень (за замовчуванням лог модерації)",
      },
    },
    {
      name: "threshold",
      description: "Score from which the moderators are alerted",
      required: false,
      type: "INTEGER",
      min: ALERT_THRESHOLD_LIMITS.min,
      max: ALERT_THRESHOLD_LIMITS.max,
      local: {
        ru: "Балл, с которого приходит оповещение",
        uk: "Бал, з якого надходить сповіщення",
      },
    },
    {
      name: "inactive_days",
      description: "Days after a join before a silent member counts as inactive",
      required: false,
      type: "INTEGER",
      min: INACTIVE_DAYS_LIMITS.min,
      max: INACTIVE_DAYS_LIMITS.max,
      local: {
        ru: "Через сколько дней после входа молчащий участник считается неактивным",
        uk: "Через скільки днів після входу мовчазний учасник вважається неактивним",
      },
    },
  ],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild || !(interaction.member instanceof GuildMember)) return;

    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");

    if (
      interaction.user.id !== interaction.guild.ownerId &&
      !interaction.member.permissions.has(PermissionsBitField.Flags.ManageGuild)
    ) {
      return replyError(
        client,
        interaction,
        lang,
        t(client, lang, "anti_scraper.settings.no_permission"),
      );
    }

    const current = await readAntiScraperSettings(interaction.guild.id);
    const options = interaction.options;
    const changes = {
      enabled: options.getBoolean("enabled"),
      mode: options.getString("mode") as AntiScraperMode | null,
      share_to_global: options.getBoolean("share"),
      alert_channel: options.getChannel("alert_channel"),
      alert_threshold: options.getInteger("threshold"),
      inactive_after_days: options.getInteger("inactive_days"),
    };

    const changed = Object.values(changes).some((value) => value !== null);
    if (!changed) {
      return interaction.reply({
        embeds: [settingsEmbed(client, lang, current)],
        flags: MessageFlagsBitField.Flags.Ephemeral,
      });
    }

    let alertChannel = current.alert_channel;
    if (changes.alert_channel) {
      const channel = interaction.guild.channels.cache.get(changes.alert_channel.id);
      const me = interaction.guild.members.me;
      const canSend =
        channel?.isTextBased() &&
        me &&
        channel
          .permissionsFor(me)
          ?.has([PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks]);
      if (!canSend) {
        return replyError(
          client,
          interaction,
          lang,
          t(client, lang, "anti_scraper.settings.channel_invalid"),
        );
      }
      alertChannel = channel.id;
    }

    const enabled = changes.enabled ?? current.enabled;
    const next = normalizeAntiScraperSettings({
      ...current,
      enabled,
      mode: changes.mode ?? current.mode,
      share_to_global: changes.share_to_global ?? current.share_to_global,
      alert_channel: alertChannel,
      alert_threshold: changes.alert_threshold ?? current.alert_threshold,
      inactive_after_days: changes.inactive_after_days ?? current.inactive_after_days,
      // Activity is only known for members who join after this moment.
      enabled_at: enabled ? (current.enabled_at ?? new Date().toISOString()) : current.enabled_at,
    });

    await writeAntiScraperSettings(interaction.guild.id, next);

    await interaction.reply({
      content: t(client, lang, "anti_scraper.settings.updated"),
      embeds: [settingsEmbed(client, lang, next)],
      flags: MessageFlagsBitField.Flags.Ephemeral,
    });
  },
} as SlashCommand;
