/**
 * The shape of an audit entry on Discord.
 *
 * Everything here is pure — no database, no Discord client — so the layout and
 * Discord's size limits can be tested on their own.
 */
import type { APIEmbed, APIEmbedAuthor } from "discord.js";
import { AUDIT_EVENT_COLOR, AuditEventKey } from "../../types/helpers/AuditSchema";

/** Shown in front of the title, so entries can be told apart at a glance. */
export const AUDIT_EVENT_EMOJI: Record<AuditEventKey, string> = {
  member_join: "📥",
  member_leave: "📤",
  member_roles: "🎭",
  member_nickname: "🏷️",
  member_ban: "🔨",
  member_unban: "🕊️",
  member_kick: "👢",
  member_timeout: "⏳",
  message_delete: "🗑️",
  message_edit: "✏️",
  message_bulk_delete: "🧹",
  voice_join: "🔊",
  voice_leave: "🔇",
  voice_move: "🔀",
  channel_create: "🆕",
  channel_delete: "❌",
  channel_update: "🔧",
  role_create: "✨",
  role_delete: "❌",
  role_update: "🛠️",
  guild_update: "🏠",
};

export interface AuditField {
  name: string;
  /** An empty value drops the field. */
  value: string | null | undefined;
  inline?: boolean;
}

export interface AuditEmbedInput {
  title: string;
  /** What happened, in a sentence. */
  description?: string;
  /** Whom the entry is about: a member, or the server itself. */
  author?: APIEmbedAuthor | null;
  fields?: (AuditField | null | undefined | false)[];
  thumbnail?: string | null;
  /** Makes the title a link, e.g. to the edited message. */
  url?: string | null;
  /** Usually the ids of what the entry is about. */
  footer?: string;
}

/** Limits Discord rejects a whole message over. */
const LIMIT = {
  title: 256,
  author: 256,
  description: 4096,
  fieldName: 256,
  fieldValue: 1024,
  footer: 2048,
  fields: 25,
  total: 6000,
};

function clip(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/**
 * Joins as many items as fit, and says how many did not, instead of cutting a
 * mention in half.
 */
export function joinLimited(items: string[], separator = ", ", limit = LIMIT.fieldValue): string {
  const whole = items.join(separator);
  if (whole.length <= limit) return whole;

  // Room for the "…(+N)" tail.
  const room = limit - 10;
  const kept: string[] = [];
  let length = 0;

  for (const item of items) {
    const next = length + item.length + (kept.length > 0 ? separator.length : 0);
    if (next > room) break;
    kept.push(item);
    length = next;
  }

  if (kept.length === 0) return clip(whole, limit);
  return `${kept.join(separator)} …(+${items.length - kept.length})`;
}

export function buildAuditEmbed(
  event: AuditEventKey,
  input: AuditEmbedInput,
  now: Date = new Date(),
): APIEmbed {
  const embed: APIEmbed = {
    color: AUDIT_EVENT_COLOR[event],
    title: clip(`${AUDIT_EVENT_EMOJI[event]} ${input.title}`, LIMIT.title),
    timestamp: now.toISOString(),
  };

  if (input.url) embed.url = input.url;
  if (input.thumbnail) embed.thumbnail = { url: input.thumbnail };
  if (input.footer) embed.footer = { text: clip(input.footer, LIMIT.footer) };
  if (input.author) {
    embed.author = { ...input.author, name: clip(input.author.name, LIMIT.author) };
  }

  // The total counts every piece of text in the embed.
  let total =
    (embed.title?.length ?? 0) +
    (embed.footer?.text.length ?? 0) +
    (embed.author?.name.length ?? 0);

  if (input.description) {
    // Each part fits its own limit, and together they still have to fit the total.
    const room = Math.min(LIMIT.description, LIMIT.total - total);
    embed.description = clip(input.description, room);
    total += embed.description.length;
  }

  const fields: NonNullable<APIEmbed["fields"]> = [];

  for (const field of input.fields ?? []) {
    if (!field || !field.value || fields.length === LIMIT.fields) continue;

    const name = clip(field.name, LIMIT.fieldName);
    const value = clip(field.value, LIMIT.fieldValue);
    if (total + name.length + value.length > LIMIT.total) continue;

    total += name.length + value.length;
    fields.push({ name, value, inline: field.inline ?? false });
  }

  if (fields.length > 0) embed.fields = fields;

  return embed;
}
