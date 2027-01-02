import { type Client, EmbedBuilder, type Guild as DiscordGuild } from "discord.js";
import { t } from "../../i18n/helpers";
import type { MarriageSettings } from "../../types/helpers/MarriageSchema";
import type { Together } from "./rules";
import { loadPanelColor, panelColor } from "../panelColor";

/** The id of the answer buttons under a proposal: `I_marry:answer|<proposer>|<target>|<accept|decline>`. */
export const MARRY_ANSWER_ID = "I_marry:answer";
/** The buttons of the divorce question: `I_marry:divorce|<member>|<confirm|keep>`. */
export const MARRY_DIVORCE_ID = "I_marry:divorce";

/** How long a proposal and a divorce question can be answered. */
export const PROPOSAL_TTL_MS = 10 * 60_000;

/** `1y 2mo 3d`, with the zero parts left out. */
export function formatTogether(client: Client, lang: string, together: Together): string {
  const parts: string[] = [];
  if (together.years > 0) parts.push(t(client, lang, "marriage.duration.year", together.years));
  if (together.months > 0) parts.push(t(client, lang, "marriage.duration.month", together.months));
  if (together.days > 0 || parts.length === 0) {
    parts.push(t(client, lang, "marriage.duration.day", together.days));
  }
  return parts.join(" ");
}

/** Give the spouse role to, or take it from, the members. Never throws: a missing right is not fatal. */
export async function setSpouseRole(
  guild: DiscordGuild,
  settings: MarriageSettings,
  userIds: string[],
  give: boolean,
): Promise<void> {
  if (!settings.role_id) return;
  const role = guild.roles.cache.get(settings.role_id);
  if (!role) return;

  for (const userId of userIds) {
    try {
      const member = await guild.members.fetch(userId).catch(() => null);
      if (!member) continue;
      if (give) await member.roles.add(role);
      else await member.roles.remove(role);
    } catch (error) {
      console.error(`[Marriage] Could not ${give ? "give" : "take"} the spouse role:`, error);
    }
  }
}

/** Post to the announcement channel of the server, when there is one the bot can write to. */
export async function announceMarriage(
  client: Client,
  guild: DiscordGuild,
  settings: MarriageSettings,
  lang: string,
  options: { title?: string; description: string; content?: string; skipChannelId?: string },
): Promise<void> {
  if (!settings.announce_channel || settings.announce_channel === options.skipChannelId) return;
  const channel = guild.channels.cache.get(settings.announce_channel);
  if (!channel || !channel.isTextBased() || !("send" in channel)) return;

  await loadPanelColor(guild.id);
  const embed = new EmbedBuilder()
    .setColor(panelColor(client, guild.id))
    .setDescription(options.description);
  if (options.title) embed.setTitle(options.title);

  try {
    await channel.send({
      content: options.content,
      embeds: [embed],
      allowedMentions: { parse: ["users"] },
    });
  } catch (error) {
    console.error("[Marriage] Could not announce:", error);
  }
}
