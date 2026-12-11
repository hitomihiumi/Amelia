import type { SlashCommand } from "../../types/helpers";
import {
  type ChatInputCommandInteraction,
  type Client,
  MessageFlagsBitField,
  PermissionsBitField,
} from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { readBossSettings, writeBossSettings } from "../../helpers/boss/service";
import { reloadBossGuilds } from "../../helpers/boss/tracker";
import {
  canManageSettings,
  onOff,
  refuseSettings,
  settingsEmbed,
} from "../../helpers/settingsPanel";
import { BOSS_LIMITS, normalizeBossSettings } from "../../types/helpers/BossSchema";
import { t } from "../../i18n/helpers";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

module.exports = {
  name: "boss",
  description: "👹 Show or change the settings of the raid boss.",
  cooldown: 3,
  locale: {
    ru: "👹 Показать или изменить настройки рейд-босса.",
    uk: "👹 Показати або змінити налаштування рейд-боса.",
  },
  options: [
    {
      name: "enabled",
      description: "Turn the raid boss on or off (the RPG must be on too)",
      type: "BOOLEAN",
      required: false,
      local: {
        ru: "Включить или выключить рейд-босса (RPG тоже должна быть включена)",
        uk: "Увімкнути або вимкнути рейд-боса (RPG теж має бути ввімкнена)",
      },
    },
    {
      name: "channel",
      description: "Where bosses appear and results are announced",
      type: "CHANNEL",
      required: false,
      local: {
        ru: "Где появляются боссы и объявляются итоги",
        uk: "Де з'являються боси та оголошуються підсумки",
      },
    },
    {
      name: "remove_channel",
      description: "Stop using a channel for bosses",
      type: "BOOLEAN",
      required: false,
      local: { ru: "Убрать канал для боссов", uk: "Прибрати канал для босів" },
    },
    {
      name: "ping_role",
      description: "A role pinged when a boss appears and falls",
      type: "ROLE",
      required: false,
      local: {
        ru: "Роль, которую пингуют при появлении и победе над боссом",
        uk: "Роль, яку пінгують при появі та перемозі над босом",
      },
    },
    {
      name: "remove_ping_role",
      description: "Stop pinging a role",
      type: "BOOLEAN",
      required: false,
      local: { ru: "Перестать пинговать роль", uk: "Перестати пінгувати роль" },
    },
    {
      name: "reward_role",
      description: "A role the best fighter of a won fight gets for a while",
      type: "ROLE",
      required: false,
      local: {
        ru: "Роль, которую лучший боец получает на время после победы",
        uk: "Роль, яку найкращий боєць отримує на час після перемоги",
      },
    },
    {
      name: "remove_reward_role",
      description: "Stop giving the reward role",
      type: "BOOLEAN",
      required: false,
      local: { ru: "Перестать выдавать роль-награду", uk: "Перестати видавати роль-нагороду" },
    },
    {
      name: "reward_days",
      description: "For how many days the reward role is kept",
      type: "INTEGER",
      required: false,
      min: BOSS_LIMITS.role_days.min,
      max: BOSS_LIMITS.role_days.max,
      local: {
        ru: "На сколько дней выдаётся роль-награда",
        uk: "На скільки днів видається роль-нагорода",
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

    const current = await readBossSettings(interaction.guild.id);
    const { options } = interaction;
    const pick = <T>(value: T | null, old: T): T => (value === null ? old : value);

    let channelId = current.announce_channel;
    const channel = options.getChannel("channel");
    if (channel) {
      const me = interaction.guild.members.me;
      const permissions = me && "permissionsFor" in channel ? channel.permissionsFor(me) : null;
      if (
        !permissions?.has([
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.EmbedLinks,
          PermissionsBitField.Flags.AttachFiles,
        ])
      ) {
        return fail("extras.channel_unusable");
      }
      channelId = channel.id;
    }
    if (options.getBoolean("remove_channel")) channelId = null;

    let pingRole = current.ping_role;
    const ping = options.getRole("ping_role");
    if (ping) {
      if (ping.id === interaction.guild.id) return fail("extras.role_unusable");
      pingRole = ping.id;
    }
    if (options.getBoolean("remove_ping_role")) pingRole = null;

    let rewardRole = current.role_id;
    const reward = options.getRole("reward_role");
    if (reward) {
      const me = interaction.guild.members.me;
      const usable =
        !reward.managed &&
        reward.id !== interaction.guild.id &&
        me !== null &&
        me.permissions.has(PermissionsBitField.Flags.ManageRoles) &&
        me.roles.highest.comparePositionTo(reward.id) > 0;
      if (!usable) return fail("extras.role_unusable");
      rewardRole = reward.id;
    }
    if (options.getBoolean("remove_reward_role")) rewardRole = null;

    const next = normalizeBossSettings({
      ...current,
      enabled: pick(options.getBoolean("enabled"), current.enabled),
      announce_channel: channelId,
      ping_role: pingRole,
      role_id: rewardRole,
      role_days: pick(options.getInteger("reward_days"), current.role_days),
    });

    const changed = JSON.stringify(next) !== JSON.stringify(current);
    if (changed) {
      await writeBossSettings(interaction.guild.id, next);
      await reloadBossGuilds();
    }

    const none = t(client, lang, "extras.none");
    const schedule =
      next.schedule_days.length > 0
        ? `${next.schedule_days.map((day) => DAYS[day]).join(", ")} · ${String(next.schedule_hour).padStart(2, "0")}:00 UTC${next.utc_offset >= 0 ? "+" : ""}${next.utc_offset}`
        : t(client, lang, "boss.settings.no_schedule");

    await interaction.editReply({
      embeds: [
        settingsEmbed(
          client,
          t(client, lang, "boss.settings.title"),
          [
            {
              name: t(client, lang, "boss.settings.status"),
              value: onOff(client, lang, next.enabled),
            },
            {
              name: t(client, lang, "boss.settings.channel"),
              value: next.announce_channel ? `<#${next.announce_channel}>` : none,
            },
            {
              name: t(client, lang, "boss.settings.ping_role"),
              value: next.ping_role ? `<@&${next.ping_role}>` : none,
            },
            {
              name: t(client, lang, "boss.settings.reward_role"),
              value: next.role_id
                ? `<@&${next.role_id}> · ${t(client, lang, "boss.settings.days", next.role_days)}`
                : none,
            },
            { name: t(client, lang, "boss.settings.schedule"), value: schedule },
            {
              name: t(client, lang, "boss.settings.more"),
              value: t(client, lang, "boss.settings.more_text"),
            },
          ],
          t(client, lang, changed ? "extras.saved" : "extras.unchanged"),
        ),
      ],
    });
  },
} as SlashCommand;
