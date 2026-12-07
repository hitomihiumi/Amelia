import { SlashCommand } from "../../types/helpers";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  Client,
  CommandInteraction,
  LabelBuilder,
  MessageFlagsBitField,
  ModalBuilder,
  RoleSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { t } from "../../i18n/helpers";
import {
  AI_MAX_ROLES,
  type AiLimits,
  type AiOptions,
  type AiSettings,
  clampLimits,
  isPremiumActive,
  limitBounds,
  type PremiumSettings,
} from "../../types/helpers";
import {
  clearGuildMemories,
  countMemories,
  getAiConfig,
  getPremium,
  isAiConfigured,
  loadAiSettings,
} from "../../helpers/ai";

const CHANNEL_TYPES = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
];

const LIMIT_FIELDS = ["user_per_minute", "user_per_day", "guild_per_day"] as const;
const OPTION_KEYS = [
  "short_term",
  "long_term",
  "images",
  "code",
  "actions",
  "moods",
] as const satisfies (keyof AiOptions)[];

/** The first five switches share a row of their own; the sixth sits with the main buttons. */
const ROW_OPTION_KEYS = OPTION_KEYS.slice(0, 5);

function roleList(client: Client, lang: string, ids: string[], empty: string): string {
  return ids.length > 0 ? ids.map((id) => `<@&${id}>`).join(" ") : empty;
}

function channelList(client: Client, lang: string, ids: string[]): string {
  return ids.length > 0
    ? ids.map((id) => `<#${id}>`).join(" ")
    : t(client, lang, "ai.setting.none");
}

/** Who the AI is unlocked for, and until when. */
function premiumLine(client: Client, lang: string, premium: PremiumSettings): string {
  return premium.until
    ? t(
        client,
        lang,
        "ai.setting.premium_until",
        `<t:${Math.floor(new Date(premium.until).getTime() / 1000)}:D>`,
      )
    : t(client, lang, "ai.setting.premium_forever");
}

/** What a server without premium sees instead of the settings. */
function buildLockedEmbed(client: Client, lang: string) {
  return client.holder.utils.fastEmbed({
    title: t(client, lang, "ai.setting.title"),
    description: `${t(client, lang, "ai.setting.description")}\n\n${t(client, lang, "ai.premium_required")}`,
  });
}

function buildEmbed(
  client: Client,
  lang: string,
  settings: AiSettings,
  premium: PremiumSettings,
  memoryCount: number,
) {
  const warning = isAiConfigured() ? "" : `\n\n${t(client, lang, "ai.setting.warning_no_key")}`;

  return client.holder.utils.fastEmbed({
    title: t(client, lang, "ai.setting.title"),
    description: `${t(client, lang, "ai.setting.description")}\n\n> ${t(client, lang, "ai.setting.privacy")}${warning}`,
    fields: [
      {
        name: t(client, lang, "ai.setting.fields.status"),
        value: `${
          settings.enabled
            ? t(client, lang, "ai.setting.enabled")
            : t(client, lang, "ai.setting.disabled")
        }\n${premiumLine(client, lang, premium)}`,
        inline: true,
      },
      {
        name: t(client, lang, "ai.setting.fields.roles"),
        value: t(
          client,
          lang,
          "ai.setting.roles_format",
          roleList(
            client,
            lang,
            settings.roles_allow,
            t(client, lang, "ai.setting.roles_everyone"),
          ),
          roleList(client, lang, settings.roles_deny, t(client, lang, "ai.setting.none")),
        ),
        inline: true,
      },
      {
        name: t(client, lang, "ai.setting.fields.limits"),
        value: t(
          client,
          lang,
          "ai.setting.limits_format",
          settings.limits.user_per_minute,
          settings.limits.user_per_day,
          settings.limits.guild_per_day,
        ),
      },
      {
        name: t(client, lang, "ai.setting.fields.channels"),
        value: channelList(client, lang, settings.channels),
      },
      {
        name: t(client, lang, "ai.setting.fields.ignored"),
        value: channelList(client, lang, settings.ignore_channels),
      },
      {
        name: t(client, lang, "ai.setting.fields.memory"),
        value: [
          ...OPTION_KEYS.map(
            (key) =>
              `${settings.options[key] ? "✅" : "❌"} ${t(client, lang, `ai.setting.options.${key}`)}`,
          ),
          t(client, lang, "ai.setting.memory_count", memoryCount),
        ].join("\n"),
      },
    ],
  });
}

function buildComponents(client: Client, lang: string, settings: AiSettings, guild: Guild) {
  const known = (ids: string[]) => ids.filter((id) => guild.guild.channels.cache.has(id));

  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("NI_ai:toggle")
      .setStyle(settings.enabled ? ButtonStyle.Danger : ButtonStyle.Success)
      .setLabel(
        t(
          client,
          lang,
          settings.enabled ? "ai.setting.buttons.disable" : "ai.setting.buttons.enable",
        ),
      ),
    new ButtonBuilder()
      .setCustomId("NI_ai:option_moods")
      .setStyle(settings.options.moods ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setLabel(t(client, lang, "ai.setting.options.moods")),
    new ButtonBuilder()
      .setCustomId("NI_ai:roles")
      .setStyle(ButtonStyle.Secondary)
      .setLabel(t(client, lang, "ai.setting.buttons.roles")),
    new ButtonBuilder()
      .setCustomId("NI_ai:limits")
      .setStyle(ButtonStyle.Secondary)
      .setLabel(t(client, lang, "ai.setting.buttons.limits")),
    new ButtonBuilder()
      .setCustomId("NI_ai:memory_clear")
      .setStyle(ButtonStyle.Danger)
      .setLabel(t(client, lang, "ai.setting.buttons.memory_clear")),
  );

  const channelMenu = (id: string, placeholder: string, selected: string[]) => {
    const menu = new ChannelSelectMenuBuilder()
      .setCustomId(id)
      .setPlaceholder(placeholder)
      .setChannelTypes(CHANNEL_TYPES)
      .setMinValues(0)
      .setMaxValues(25);
    if (selected.length > 0) menu.setDefaultChannels(selected);
    return new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(menu);
  };

  // What the AI may do besides answering: one switch for each (a row holds five buttons).
  const options = new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...ROW_OPTION_KEYS.map((key) =>
      new ButtonBuilder()
        .setCustomId(`NI_ai:option_${key}`)
        .setStyle(settings.options[key] ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setLabel(t(client, lang, `ai.setting.options.${key}`)),
    ),
  );

  return [
    buttons,
    channelMenu(
      "NI_ai:channels",
      t(client, lang, "ai.setting.select_menus.channels.placeholder"),
      known(settings.channels),
    ),
    channelMenu(
      "NI_ai:ignored",
      t(client, lang, "ai.setting.select_menus.ignored.placeholder"),
      known(settings.ignore_channels),
    ),
    options,
  ];
}

/** The two role lists, shown in a message of their own: a settings message has no room left for them. */
function roleMenus(client: Client, lang: string, settings: AiSettings) {
  const menu = (id: string, placeholder: string, selected: string[]) => {
    const select = new RoleSelectMenuBuilder()
      .setCustomId(id)
      .setPlaceholder(placeholder)
      .setMinValues(0)
      .setMaxValues(AI_MAX_ROLES);
    if (selected.length > 0) select.setDefaultRoles(selected);
    return new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(select);
  };

  return [
    menu(
      "NI_ai:roles_allow",
      t(client, lang, "ai.setting.select_menus.roles_allow.placeholder").slice(0, 150),
      settings.roles_allow,
    ),
    menu(
      "NI_ai:roles_deny",
      t(client, lang, "ai.setting.select_menus.roles_deny.placeholder").slice(0, 150),
      settings.roles_deny,
    ),
  ];
}

function boundsText(bounds: ReturnType<typeof limitBounds>): string {
  return LIMIT_FIELDS.map((field) => `${bounds[field].min}–${bounds[field].max}`).join(", ");
}

module.exports = {
  name: "ai",
  description: "🤖 Setting up the AI chat on the server.",
  cooldown: 5,
  locale: {
    ru: "🤖 Настройка чата с ИИ на сервере.",
    uk: "🤖 Налаштування чату зі ШІ на сервері.",
  },
  options: [],
  permissions: {
    bot: [...defaultPermissions],
  },
  run: async (client: Client, interaction: CommandInteraction) => {
    if (!interaction.guild) return;

    await interaction.deferReply({ flags: MessageFlagsBitField.Flags.Ephemeral });

    const guild = new Guild(client, interaction.guild);
    const lang = (await guild.get("settings.language")) as string;

    // The AI chat is a premium feature, handed out by the bot's administrators.
    const premium = await getPremium(interaction.guild.id);
    if (!isPremiumActive(premium)) {
      await interaction.editReply({ embeds: [buildLockedEmbed(client, lang)] });
      return;
    }

    let settings = await loadAiSettings(guild);
    let caps = (await getAiConfig()).caps;
    let memoryCount = await countMemories(interaction.guild.id);

    // The server sees the limits that really apply, under the administrators' ceilings.
    const render = () => ({
      embeds: [
        buildEmbed(
          client,
          lang,
          { ...settings, limits: clampLimits(settings.limits, caps) },
          premium,
          memoryCount,
        ),
      ],
      components: buildComponents(client, lang, settings, guild),
    });

    const msg = await interaction.editReply(render());

    const collector = msg.createMessageComponentCollector({
      filter: (i) => i.user.id === interaction.user.id,
      time: 600000,
    });

    collector.on("collect", async (i) => {
      if (i.isButton()) {
        if (i.customId === "NI_ai:toggle") {
          settings.enabled = !settings.enabled;
          await guild.set("ai.enabled", settings.enabled);
          return i.update(render());
        }

        const optionKey = OPTION_KEYS.find((key) => i.customId === `NI_ai:option_${key}`);
        if (optionKey) {
          settings.options = { ...settings.options, [optionKey]: !settings.options[optionKey] };
          await guild.set("ai.options", settings.options);
          return i.update(render());
        }

        if (i.customId === "NI_ai:memory_clear") {
          const count = await clearGuildMemories(interaction.guild!.id);
          memoryCount = 0;
          await i.update(render());
          return i.followUp({
            content: t(client, lang, "ai.setting.messages.memory_cleared", count),
            flags: MessageFlagsBitField.Flags.Ephemeral,
          });
        }

        if (i.customId === "NI_ai:roles") {
          const panel = await i.reply({
            content: t(client, lang, "ai.setting.messages.roles_panel"),
            components: roleMenus(client, lang, settings),
            flags: MessageFlagsBitField.Flags.Ephemeral,
            fetchReply: true,
          });

          const picker = panel.createMessageComponentCollector({
            filter: (r) => r.user.id === interaction.user.id,
            time: 600000,
          });
          picker.on("collect", async (r) => {
            if (!r.isRoleSelectMenu()) return;
            // Only roles of this server: ids from a stale menu or another place are dropped.
            const roles = r.values.filter((id) => interaction.guild?.roles.cache.has(id));
            if (r.customId === "NI_ai:roles_allow") {
              settings.roles_allow = roles;
              await guild.set("ai.roles_allow", roles);
            } else if (r.customId === "NI_ai:roles_deny") {
              settings.roles_deny = roles;
              await guild.set("ai.roles_deny", roles);
            } else {
              return;
            }
            await r.update({ components: roleMenus(client, lang, settings) });
            await interaction.editReply(render()).catch(() => null);
          });
          return;
        }

        if (i.customId === "NI_ai:limits") {
          caps = (await getAiConfig()).caps;
          const bounds = limitBounds(caps);
          const current = clampLimits(settings.limits, caps);

          const modal = new ModalBuilder()
            .setTitle(t(client, lang, "ai.setting.modals.limits.title"))
            .setCustomId("NI_ai:limits_modal");

          for (const field of LIMIT_FIELDS) {
            modal.addLabelComponents(
              new LabelBuilder()
                .setLabel(t(client, lang, `ai.setting.modals.limits.${field}`))
                .setTextInputComponent(
                  new TextInputBuilder()
                    .setCustomId(`NI_ai:${field}`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setMinLength(1)
                    .setMaxLength(4)
                    .setValue(String(current[field])),
                ),
            );
          }

          await i.showModal(modal);

          const submitted = await i
            .awaitModalSubmit({
              time: 5 * 60 * 1000,
              filter: (m) =>
                m.user.id === interaction.user.id && m.customId === "NI_ai:limits_modal",
            })
            .catch(() => null);
          if (!submitted) return;

          const limits = {} as AiLimits;
          let valid = true;
          for (const field of LIMIT_FIELDS) {
            const raw = submitted.fields.getTextInputValue(`NI_ai:${field}`).trim();
            const value = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : Number.NaN;
            const { min, max } = bounds[field];
            if (!(value >= min && value <= max)) valid = false;
            limits[field] = value;
          }

          await submitted.deferUpdate();

          if (!valid) {
            return submitted.followUp({
              content: t(client, lang, "ai.setting.messages.limits_invalid", boundsText(bounds)),
              flags: MessageFlagsBitField.Flags.Ephemeral,
            });
          }

          settings.limits = limits;
          await guild.set("ai.limits", limits);

          await submitted.editReply(render());
          return submitted.followUp({
            content: t(client, lang, "ai.setting.messages.limits_saved"),
            flags: MessageFlagsBitField.Flags.Ephemeral,
          });
        }
      } else if (i.isChannelSelectMenu()) {
        if (i.customId === "NI_ai:channels") {
          settings.channels = i.values;
          await guild.set("ai.channels", i.values);
          return i.update(render());
        }

        if (i.customId === "NI_ai:ignored") {
          settings.ignore_channels = i.values;
          await guild.set("ai.ignore_channels", i.values);
          return i.update(render());
        }
      }
    });
  },
} as SlashCommand;
