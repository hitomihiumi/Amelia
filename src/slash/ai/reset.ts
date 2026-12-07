import { SlashCommand } from "../../types/helpers";
import {
  ChatInputCommandInteraction,
  Client,
  MessageFlagsBitField,
  PermissionFlagsBits,
} from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { t } from "../../i18n/helpers";
import { clearMood, forget, getRestriction } from "../../helpers/ai";

module.exports = {
  name: "reset",
  description: "🧹 Make Amelia forget the recent conversation in this channel.",
  cooldown: 5,
  locale: {
    ru: "🧹 Заставить Амелию забыть недавний разговор в этом канале.",
    uk: "🧹 Змусити Амелію забути нещодавню розмову в цьому каналі.",
  },
  options: [
    {
      name: "user",
      description: "Make her stop being cross with this member on this server instead",
      required: false,
      type: "USER",
      local: {
        ru: "Вместо этого убрать её обиду на этого участника на этом сервере",
        uk: "Натомість прибрати її образу на цього учасника на цьому сервері",
      },
    },
  ],
  permissions: {
    bot: [...defaultPermissions],
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild || !interaction.channel) return;

    const guild = new Guild(client, interaction.guild);
    const lang = (await guild.get("settings.language")) as string;

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({
        content: t(client, lang, "ai.reset.no_permission"),
        flags: MessageFlagsBitField.Flags.Ephemeral,
      });
    }

    // With a member: take her offence away on this server. What the bot did across servers (a
    // general ignore, the blacklist) is not for a server to undo, and the history stays either way.
    const user = interaction.options.getUser("user");
    if (user) {
      if (await getRestriction(user.id)) {
        return interaction.reply({
          content: t(client, lang, "ai.reset.user_locked", `<@${user.id}>`),
          flags: MessageFlagsBitField.Flags.Ephemeral,
          allowedMentions: { parse: [] },
        });
      }
      await clearMood(interaction.guild.id, user.id);
      return interaction.reply({
        content: t(client, lang, "ai.reset.user_cleared", `<@${user.id}>`),
        flags: MessageFlagsBitField.Flags.Ephemeral,
        allowedMentions: { parse: [] },
      });
    }

    await forget(interaction.channel.id);

    await interaction.reply({
      content: t(client, lang, "ai.reset.success"),
      flags: MessageFlagsBitField.Flags.Ephemeral,
    });
  },
} as SlashCommand;
