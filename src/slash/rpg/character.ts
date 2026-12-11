import type { SlashCommand } from "../../types/helpers";
import {
  AttachmentBuilder,
  type ChatInputCommandInteraction,
  type Client,
  EmbedBuilder,
  type User,
} from "discord.js";
import { defaultPermissions, Guild } from "../../helpers";
import { loadCardBackground } from "../../helpers/canvas/cardBackground";
import { CharacterCard } from "../../helpers/canvas/CharacterCard";
import {
  averageHitDamage,
  getSheet,
  itemName,
  rpgContext,
  SLOTS,
  statLine,
  xpToNext,
  type Sheet,
} from "../../helpers/rpg";
import { defaultDisplayOptions, type ProfileCardDisplayOptions } from "../../types/helpers";
import { t } from "../../i18n/helpers";

/** The colours of the profile of a member; the default ones for someone who has left the server. */
async function profileColors(
  client: Client,
  interaction: ChatInputCommandInteraction,
  userId: string,
): Promise<ProfileCardDisplayOptions> {
  try {
    await interaction.guild?.members.fetch(userId); // puts the member in the cache the lookup needs
    return (await new Guild(client, interaction.guild!)
      .getUser(userId)
      .get("custom.profile")) as ProfileCardDisplayOptions;
  } catch {
    return { ...defaultDisplayOptions.profile, color: null, bio: null, icons: [] };
  }
}

function percent(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
}

async function drawCard(
  client: Client,
  interaction: ChatInputCommandInteraction,
  lang: string,
  subject: User,
  sheet: Sheet,
): Promise<Buffer> {
  const { character, stats } = sheet;
  const displayOptions = await profileColors(client, interaction, subject.id);
  const tr = (key: string, ...args: Array<string | number>) => t(client, lang, key as any, ...args);

  return new CharacterCard({
    avatar: subject.displayAvatarURL({ size: 256, extension: "png" }),
    name: subject.globalName || subject.username,
    username: subject.username,
    level: character.level,
    xp: character.xp,
    xpNeeded: xpToNext(character.level),
    labels: {
      level: tr("rpg.character.level", character.level),
      xp: tr("rpg.character.xp", character.xp, xpToNext(character.level)),
      cap: tr("rpg.character.cap", sheet.cap),
      empty: tr("rpg.character.empty"),
    },
    slots: SLOTS.map((slot) => {
      const piece = sheet.worn.find((item) => item.equippedSlot === slot);
      return {
        slot,
        slotLabel: tr(`rpg.slots.${slot}`),
        item: piece
          ? {
              name: itemName(client, lang, piece.key),
              rarity: piece.def.rarity,
              upgrade: piece.upgrade,
              stat: statLine(client, lang, slot, piece.def.rarity, piece.upgrade),
            }
          : null,
      };
    }),
    stats: [
      { label: tr("rpg.character.attack"), value: String(stats.attack) },
      { label: tr("rpg.character.crit"), value: percent(stats.critChance) },
      { label: tr("rpg.character.luck"), value: percent(stats.luck) },
      { label: tr("rpg.character.hit"), value: String(averageHitDamage(character.level, stats)) },
    ],
    displayOptions,
    background: await loadCardBackground(displayOptions, subject.id, "profile"),
  }).render();
}

/** What the card says, for a server where it cannot be drawn. */
function fallbackEmbed(client: Client, lang: string, subject: User, sheet: Sheet): EmbedBuilder {
  const { character, stats } = sheet;
  const tr = (key: string, ...args: Array<string | number>) => t(client, lang, key as any, ...args);
  const gear = SLOTS.map((slot) => {
    const piece = sheet.worn.find((item) => item.equippedSlot === slot);
    const text = piece
      ? `${itemName(client, lang, piece.key)}${piece.upgrade ? ` +${piece.upgrade}` : ""} (${statLine(client, lang, slot, piece.def.rarity, piece.upgrade)})`
      : tr("rpg.character.empty");
    return `**${tr(`rpg.slots.${slot}`)}:** ${text}`;
  }).join("\n");

  return new EmbedBuilder()
    .setColor(client.holder.colors.default)
    .setTitle(`${tr("rpg.character.title")} — ${subject.globalName || subject.username}`)
    .setDescription(
      `${tr("rpg.character.level", character.level)} · ${tr("rpg.character.xp", character.xp, xpToNext(character.level))}\n-# ${tr("rpg.character.cap", sheet.cap)}`,
    )
    .addFields(
      { name: tr("rpg.character.gear"), value: gear },
      {
        name: tr("rpg.character.stats"),
        value: [
          `${tr("rpg.character.attack")}: **${stats.attack}**`,
          `${tr("rpg.character.crit")}: **${percent(stats.critChance)}**`,
          `${tr("rpg.character.luck")}: **${percent(stats.luck)}**`,
          `${tr("rpg.character.hit")}: **${averageHitDamage(character.level, stats)}**`,
        ].join("\n"),
      },
    );
}

module.exports = {
  name: "character",
  description: "🧙 Show the character of a member: level, gear and stats.",
  cooldown: 3,
  locale: {
    ru: "🧙 Показать персонажа участника: уровень, экипировку и характеристики.",
    uk: "🧙 Показати персонажа учасника: рівень, екіпірування та характеристики.",
  },
  options: [
    {
      name: "user",
      description: "The member (you by default)",
      type: "USER",
      required: false,
      local: { ru: "Участник (по умолчанию вы)", uk: "Учасник (за замовчуванням ви)" },
    },
  ],
  permissions: {
    bot: defaultPermissions,
  },
  run: async (client: Client, interaction: ChatInputCommandInteraction) => {
    const context = await rpgContext(client, interaction);
    if (!context) return;

    await interaction.deferReply();

    const subject = interaction.options.getUser("user") ?? interaction.user;
    if (subject.bot) {
      return interaction.editReply({
        embeds: [
          client.holder.embed.error(context.lang, t(client, context.lang, "rpg.messages.bot")),
        ],
      });
    }

    const sheet = await getSheet(context.guildId, subject.id);

    try {
      const buffer = await drawCard(client, interaction, context.lang, subject, sheet);
      return await interaction.editReply({
        files: [new AttachmentBuilder(buffer, { name: "character.png" })],
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      // A card that cannot be drawn must not leave the member without an answer.
      console.error("[RPG] Could not draw the card:", error);
    }

    await interaction.editReply({
      embeds: [fallbackEmbed(client, context.lang, subject, sheet)],
      allowedMentions: { parse: [] },
    });
  },
} as SlashCommand;
