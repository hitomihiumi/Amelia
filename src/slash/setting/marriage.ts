import type { SlashCommand } from "../../types/helpers";
import {
  type ChatInputCommandInteraction,
  type Client,
  MessageFlagsBitField,
  PermissionsBitField,
} from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { readMarriageSettings, writeMarriageSettings } from "../../helpers/marriage";
import { currencyEmoji, money } from "../../helpers/money";
import {
  canManageSettings,
  onOff,
  refuseSettings,
  settingsEmbed,
} from "../../helpers/settingsPanel";
import { MARRIAGE_LIMITS, normalizeMarriageSettings } from "../../types/helpers";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "marriage",
  description: "💍 Show or change the settings of marriages.",
  cooldown: 3,
  locale: {
    ru: "💍 Показать или изменить настройки браков.",
    uk: "💍 Показати або змінити налаштування шлюбів.",
  },
  options: [
    {
      name: "enabled",
      description: "Let members marry each other",
      type: "BOOLEAN",
      required: false,
      local: {
        ru: "Разрешить участникам вступать в брак",
        uk: "Дозволити учасникам вступати в шлюб",
      },
    },
    {
      name: "cost",
      description: "What the wedding costs the one who proposes",
      type: "INTEGER",
      required: false,
      min: MARRIAGE_LIMITS.cost.min,
      max: MARRIAGE_LIMITS.cost.max,
      local: {
        ru: "Сколько свадьба стоит тому, кто предлагает",
        uk: "Скільки весілля коштує тому, хто пропонує",
      },
    },
    {
      name: "divorce_cost",
      description: "What a divorce costs the one who files",
      type: "INTEGER",
      required: false,
      min: MARRIAGE_LIMITS.cost.min,
      max: MARRIAGE_LIMITS.cost.max,
      local: {
        ru: "Сколько развод стоит тому, кто подаёт",
        uk: "Скільки розлучення коштує тому, хто подає",
      },
    },
    {
      name: "role",
      description: "A role both spouses get while they are married",
      type: "ROLE",
      required: false,
      local: {
        ru: "Роль, которую супруги получают на время брака",
        uk: "Роль, яку подружжя отримує на час шлюбу",
      },
    },
    {
      name: "remove_role",
      description: "Stop giving a role to spouses",
      type: "BOOLEAN",
      required: false,
      local: { ru: "Перестать выдавать роль супругам", uk: "Перестати видавати роль подружжю" },
    },
    {
      name: "channel",
      description: "Where weddings and anniversaries are announced",
      type: "CHANNEL",
      required: false,
      local: {
        ru: "Куда объявлять свадьбы и годовщины",
        uk: "Куди оголошувати весілля та річниці",
      },
    },
    {
      name: "remove_channel",
      description: "Stop announcing weddings and anniversaries",
      type: "BOOLEAN",
      required: false,
      local: {
        ru: "Перестать объявлять свадьбы и годовщины",
        uk: "Перестати оголошувати весілля та річниці",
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
    const fail = (key: "extras.role_unusable" | "extras.channel_unusable") =>
      interaction.editReply({ embeds: [client.holder.embed.error(lang, t(client, lang, key))] });

    const current = await readMarriageSettings(interaction.guild.id);
    const { options } = interaction;
    const pick = <T>(value: T | null, old: T): T => (value === null ? old : value);

    let roleId = current.role_id;
    const role = options.getRole("role");
    if (role) {
      const me = interaction.guild.members.me;
      const usable =
        !role.managed &&
        role.id !== interaction.guild.id &&
        me !== null &&
        me.permissions.has(PermissionsBitField.Flags.ManageRoles) &&
        me.roles.highest.comparePositionTo(role.id) > 0;
      if (!usable) return fail("extras.role_unusable");
      roleId = role.id;
    }
    if (options.getBoolean("remove_role")) roleId = null;

    let channelId = current.announce_channel;
    const channel = options.getChannel("channel");
    if (channel) {
      const me = interaction.guild.members.me;
      const permissions = me && "permissionsFor" in channel ? channel.permissionsFor(me) : null;
      if (
        !permissions?.has([
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
        ])
      ) {
        return fail("extras.channel_unusable");
      }
      channelId = channel.id;
    }
    if (options.getBoolean("remove_channel")) channelId = null;

    const next = normalizeMarriageSettings({
      enabled: pick(options.getBoolean("enabled"), current.enabled),
      cost: pick(options.getInteger("cost"), current.cost),
      divorce_cost: pick(options.getInteger("divorce_cost"), current.divorce_cost),
      role_id: roleId,
      announce_channel: channelId,
    });

    const changed = JSON.stringify(next) !== JSON.stringify(current);
    if (changed) await writeMarriageSettings(interaction.guild.id, next);

    const emoji = await currencyEmoji(client, guild);
    const none = t(client, lang, "extras.none");

    await interaction.editReply({
      embeds: [
        settingsEmbed(
          client,
          interaction.guildId,
          t(client, lang, "marriage.settings.title"),
          [
            {
              name: t(client, lang, "marriage.settings.status"),
              value: onOff(client, lang, next.enabled),
            },
            { name: t(client, lang, "marriage.settings.cost"), value: money(emoji, next.cost) },
            {
              name: t(client, lang, "marriage.settings.divorce_cost"),
              value: money(emoji, next.divorce_cost),
            },
            {
              name: t(client, lang, "marriage.settings.role"),
              value: next.role_id ? `<@&${next.role_id}>` : none,
            },
            {
              name: t(client, lang, "marriage.settings.channel"),
              value: next.announce_channel ? `<#${next.announce_channel}>` : none,
            },
          ],
          t(client, lang, changed ? "extras.saved" : "extras.unchanged"),
        ),
      ],
    });
  },
} as SlashCommand;
