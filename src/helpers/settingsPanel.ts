import {
  type ChatInputCommandInteraction,
  type Client,
  EmbedBuilder,
  GuildMember,
  MessageFlagsBitField,
  PermissionsBitField,
} from "discord.js";
import { t } from "../i18n/helpers";
import { panelColor } from "./panelColor";

/** The owner and whoever can manage the server may change settings. */
export function canManageSettings(interaction: ChatInputCommandInteraction): boolean {
  if (!interaction.guild || !(interaction.member instanceof GuildMember)) return false;
  return (
    interaction.user.id === interaction.guild.ownerId ||
    interaction.member.permissions.has(PermissionsBitField.Flags.ManageGuild)
  );
}

/** Answer in private with a refusal (the command was not deferred yet). */
export function refuseSettings(
  client: Client,
  interaction: ChatInputCommandInteraction,
  lang: string,
): Promise<unknown> {
  return interaction.reply({
    embeds: [client.holder.embed.error(lang, t(client, lang, "extras.no_permission"))],
    flags: MessageFlagsBitField.Flags.Ephemeral,
  });
}

/** `✅ On` / `❌ Off`. */
export function onOff(client: Client, lang: string, value: boolean): string {
  return t(client, lang, value ? "extras.on" : "extras.off");
}

/** The panel every settings command ends with: the title, the fields and a line about the save. */
export function settingsEmbed(
  client: Client,
  guildId: string | null,
  title: string,
  fields: Array<{ name: string; value: string }>,
  note?: string,
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(panelColor(client, guildId, client.holder.colors.info))
    .setTitle(title)
    .addFields(fields.map((field) => ({ ...field, inline: true })));
  if (note) embed.setDescription(note);
  return embed;
}
