import {
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  MessageFlagsBitField,
  type StringSelectMenuInteraction,
} from "discord.js";
import { Guild } from "../Guild";
import { t } from "../../i18n/helpers";
import { currencyEmoji } from "../money";
import { readRpgSettings } from "./service";
import type { RpgSettings } from "../../types/helpers/RpgSchema";

export interface RpgContext {
  guildId: string;
  lang: string;
  emoji: string;
  settings: RpgSettings;
}

type RpgInteraction = ButtonInteraction | StringSelectMenuInteraction | ChatInputCommandInteraction;

/**
 * What every RPG screen needs, or `null` after answering that the RPG is off (or, with `ownerId`,
 * that the message belongs to somebody else). The answer is private to the one who asked.
 */
export async function rpgContext(
  client: Client,
  interaction: RpgInteraction,
  ownerId?: string,
): Promise<RpgContext | null> {
  if (!interaction.guild) return null;

  const guild = new Guild(client, interaction.guild);
  const lang = await guild.get("settings.language");
  const refuse = (key: string) =>
    interaction.reply({
      embeds: [client.holder.embed.error(lang, t(client, lang, key as any))],
      flags: MessageFlagsBitField.Flags.Ephemeral,
    });

  if (ownerId !== undefined && interaction.user.id !== ownerId) {
    await refuse("rpg.messages.not_yours");
    return null;
  }

  const settings = await readRpgSettings(interaction.guild.id);
  if (!settings.enabled) {
    await refuse("rpg.messages.disabled");
    return null;
  }

  return {
    guildId: interaction.guild.id,
    lang,
    emoji: await currencyEmoji(client, guild),
    settings,
  };
}
