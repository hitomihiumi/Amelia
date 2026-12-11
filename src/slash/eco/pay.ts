import type { SlashCommand } from "../../types/helpers";
import { type ChatInputCommandInteraction, type Client, EmbedBuilder } from "discord.js";
import { defaultPermissions, Guild, User } from "../../helpers";
import { currencyEmoji, money } from "../../helpers/money";
import {
  readTransferSettings,
  remainingToday,
  sentInLastDay,
  transferMoney,
} from "../../helpers/transfers";
import { trackQuest } from "../../helpers/quests";
import { TRANSFER_LIMITS } from "../../types/helpers";
import { t } from "../../i18n/helpers";

module.exports = {
  name: "pay",
  description: "💸 Send money to another member.",
  cooldown: 3,
  locale: {
    ru: "💸 Отправить деньги другому участнику.",
    uk: "💸 Надіслати гроші іншому учаснику.",
  },
  options: [
    {
      name: "user",
      description: "Who gets the money",
      type: "USER",
      required: true,
      local: { ru: "Кто получит деньги", uk: "Хто отримає гроші" },
    },
    {
      name: "amount",
      description: "How much to send",
      type: "INTEGER",
      required: true,
      min: TRANSFER_LIMITS.amount.min,
      max: TRANSFER_LIMITS.amount.max,
      local: { ru: "Сколько отправить", uk: "Скільки надіслати" },
    },
  ],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    if (!interaction.guild) return;

    await interaction.deferReply();

    const guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");
    const fail = (text: string) =>
      interaction.editReply({ embeds: [client.holder.embed.error(lang, text)] });

    const settings = await readTransferSettings(interaction.guild.id);
    if (!settings.enabled) return fail(t(client, lang, "transfers.messages.disabled"));

    const target = interaction.options.getUser("user", true);
    const amount = interaction.options.getInteger("amount", true);

    // Someone who left the server (or was never on it) cannot be paid.
    if (!target.bot && !(await interaction.guild.members.fetch(target.id).catch(() => null))) {
      return fail(t(client, lang, "extras.not_member", target.toString()));
    }

    const emoji = await currencyEmoji(client, guild);
    const result = await transferMoney({
      guildId: interaction.guild.id,
      senderId: interaction.user.id,
      targetId: target.id,
      targetIsBot: target.bot,
      amount,
      settings,
    });

    if (!result.ok) {
      switch (result.error) {
        case "too_small":
        case "too_large":
          return fail(
            t(client, lang, `transfers.messages.${result.error}`, money(emoji, result.limit ?? 0)),
          );
        case "daily_limit":
          return fail(
            t(client, lang, "transfers.messages.daily_limit", money(emoji, result.limit ?? 0)),
          );
        case "insufficient": {
          const wallet = await new User(client, interaction.user, interaction.guild).get(
            "economy.balance.wallet",
          );
          return fail(t(client, lang, "transfers.messages.insufficient", money(emoji, wallet)));
        }
        case "overflow":
          return fail(t(client, lang, "transfers.messages.overflow", target.toString()));
        default:
          return fail(t(client, lang, `transfers.messages.${result.error}`));
      }
    }

    trackQuest(interaction.guild.id, interaction.user.id, "pay");

    const embed = new EmbedBuilder()
      .setColor(client.holder.colors.success)
      .setDescription(
        t(
          client,
          lang,
          "transfers.messages.success",
          interaction.user.toString(),
          money(emoji, result.received),
          target.toString(),
        ),
      )
      .addFields({
        name: t(client, lang, "transfers.fields.balance"),
        value: money(emoji, result.balance),
        inline: true,
      });

    if (result.fee > 0) {
      embed.addFields({
        name: t(client, lang, "transfers.fields.fee"),
        value: `${money(emoji, result.fee)} (${settings.fee_percent}%)`,
        inline: true,
      });
    }

    const left = remainingToday(
      settings,
      await sentInLastDay(interaction.guild.id, interaction.user.id),
    );
    if (left !== null) {
      embed.addFields({
        name: t(client, lang, "transfers.fields.limit_left"),
        value: money(emoji, left),
        inline: true,
      });
    }

    await interaction.editReply({
      content: target.bot ? undefined : target.toString(),
      embeds: [embed],
      allowedMentions: { users: [target.id] },
    });
  },
} as SlashCommand;
