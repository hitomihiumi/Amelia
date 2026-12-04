import { SlashCommand } from "../../types/helpers";
import {
  Client,
  ChatInputCommandInteraction,
  GuildMember,
  MessageFlagsBitField,
  PermissionsBitField,
} from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { replyError, replySuccess } from "../../helpers/moderation";
import { removeHoneypot, setupHoneypot } from "../../helpers/antiScraper";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "honeypot",
  description: "🪤 Create or remove a trap channel for self-bots.",
  cooldown: 10,
  locale: {
    ru: "🪤 Создать или убрать канал-ловушку для self-ботов.",
    uk: "🪤 Створити або прибрати канал-пастку для self-ботів.",
  },
  options: [
    {
      name: "action",
      description: "What to do",
      required: true,
      type: "STRING_CHOICE",
      choices: [
        { name: "Create the trap", value: "setup" },
        { name: "Remove the trap", value: "remove" },
      ],
      local: { ru: "Что сделать", uk: "Що зробити" },
    },
    {
      name: "name",
      description: "Channel name (a plausible one works best)",
      required: false,
      type: "STRING",
      local: {
        ru: "Название канала (лучше правдоподобное)",
        uk: "Назва каналу (краще правдоподібна)",
      },
    },
    {
      name: "hide_from",
      description: "Role that should not see the trap, e.g. the role given after verification",
      required: false,
      type: "ROLE",
      local: {
        ru: "Роль, которой не видна ловушка, например роль после верификации",
        uk: "Роль, якій не видно пастку, наприклад роль після верифікації",
      },
    },
  ],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild || !(interaction.member instanceof GuildMember)) return;

    const lang = await new Guild(client, interaction.guild).get("settings.language");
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

    await interaction.deferReply({ flags: MessageFlagsBitField.Flags.Ephemeral });

    if (interaction.options.getString("action", true) === "remove") {
      const removed = await removeHoneypot(interaction.guild);
      return removed
        ? replySuccess(client, interaction, lang, t(client, lang, "anti_scraper.honeypot.removed"))
        : replyError(client, interaction, lang, t(client, lang, "anti_scraper.honeypot.none"));
    }

    const role = interaction.options.getRole("hide_from");
    const result = await setupHoneypot(client, interaction.guild, {
      name: interaction.options.getString("name"),
      hideRoleId: role && role.id !== interaction.guild.id ? role.id : null,
      lang,
    });

    if (!result.ok) {
      return replyError(
        client,
        interaction,
        lang,
        t(client, lang, `anti_scraper.honeypot.errors.${result.error}` as any),
      );
    }
    await replySuccess(
      client,
      interaction,
      lang,
      t(client, lang, "anti_scraper.honeypot.created", `<#${result.honeypot.channel_id}>`),
    );
  },
} as SlashCommand;
