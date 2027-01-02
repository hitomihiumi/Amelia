import type { SlashCommand } from "../../types/helpers";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ChatInputCommandInteraction,
  type Client,
  EmbedBuilder,
} from "discord.js";
import { defaultPermissions, Guild, User } from "../../helpers";
import {
  MARRY_ANSWER_ID,
  PROPOSAL_TTL_MS,
  checkProposal,
  findMarriage,
  readMarriageSettings,
} from "../../helpers/marriage";
import { currencyEmoji, money } from "../../helpers/money";
import { t } from "../../i18n/helpers";
import { panelColor } from "../../helpers/panelColor";

module.exports = {
  name: "marry",
  description: "💍 Ask another member to marry you.",
  cooldown: 5,
  locale: {
    ru: "💍 Предложить другому участнику пожениться.",
    uk: "💍 Запропонувати іншому учаснику одружитися.",
  },
  options: [
    {
      name: "user",
      description: "Who you want to marry",
      type: "USER",
      required: true,
      local: { ru: "На ком вы хотите жениться", uk: "З ким ви хочете одружитися" },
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

    const settings = await readMarriageSettings(interaction.guild.id);
    if (!settings.enabled) return fail(t(client, lang, "marriage.messages.disabled"));

    const target = interaction.options.getUser("user", true);
    if (!target.bot && !(await interaction.guild.members.fetch(target.id).catch(() => null))) {
      return fail(t(client, lang, "extras.not_member", target.toString()));
    }

    const [mine, theirs] = await Promise.all([
      findMarriage(interaction.guild.id, interaction.user.id),
      findMarriage(interaction.guild.id, target.id),
    ]);
    const refusal = checkProposal({
      proposerId: interaction.user.id,
      targetId: target.id,
      targetIsBot: target.bot,
      proposerMarried: mine !== null,
      targetMarried: theirs !== null,
    });
    if (refusal) {
      return fail(t(client, lang, `marriage.messages.${refusal}`, target.toString()));
    }

    const emoji = await currencyEmoji(client, guild);
    if (settings.cost > 0) {
      const wallet = await new User(client, interaction.user, interaction.guild).get(
        "economy.balance.wallet",
      );
      if (wallet < settings.cost) {
        return fail(t(client, lang, "marriage.messages.insufficient", money(emoji, settings.cost)));
      }
    }

    const expiresAt = Math.floor((Date.now() + PROPOSAL_TTL_MS) / 1000);
    const lines = [
      t(client, lang, "marriage.messages.propose", target.toString(), interaction.user.toString()),
    ];
    if (settings.cost > 0) {
      lines.push(
        t(
          client,
          lang,
          "marriage.messages.propose_cost",
          money(emoji, settings.cost),
          interaction.user.toString(),
        ),
      );
    }
    lines.push(t(client, lang, "marriage.messages.expires", `<t:${expiresAt}:R>`));

    const id = (answer: string) =>
      `${MARRY_ANSWER_ID}|${interaction.user.id}|${target.id}|${answer}`;
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(id("accept"))
        .setLabel(t(client, lang, "marriage.buttons.accept"))
        .setEmoji("💍")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(id("decline"))
        .setLabel(t(client, lang, "marriage.buttons.decline"))
        .setStyle(ButtonStyle.Secondary),
    );

    await interaction.editReply({
      content: target.toString(),
      embeds: [
        new EmbedBuilder()
          .setColor(panelColor(client, interaction.guildId))
          .setDescription(lines.join("\n")),
      ],
      components: [row],
      allowedMentions: { users: [target.id] },
    });

    // Take the buttons away when nobody answered. A proposal that was answered has none left.
    setTimeout(async () => {
      try {
        const message = await interaction.fetchReply();
        if (message.components.length === 0) return;
        await interaction.editReply({
          content: "",
          embeds: [
            client.holder.embed.info(
              lang,
              t(client, lang, "marriage.messages.expired"),
              interaction.guildId,
            ),
          ],
          components: [],
        });
      } catch {
        // The message is gone or the token is too old: nothing left to tidy.
      }
    }, PROPOSAL_TTL_MS + 1_000).unref();
  },
} as SlashCommand;
