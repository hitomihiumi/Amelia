import { type Client, type ColorResolvable } from "discord.js";
import { prisma } from "../database/prisma";

/**
 * The colour of the bot's panels, set per server in the dashboard (General settings).
 *
 * Embeds are built in synchronous code, so the colour is loaded ahead (`loadPanelColor`, at every
 * entry point that ends in a panel) and read from memory (`panelColor`). A change made in the
 * dashboard reaches the bot within a minute.
 */
const TTL_MS = 60_000;

const cache = new Map<string, { color: number | null; expires: number }>();

export async function loadPanelColor(guildId: string | null | undefined): Promise<void> {
  if (!guildId) return;

  const cached = cache.get(guildId);
  if (cached && cached.expires > Date.now()) return;

  try {
    const row = await prisma.guild.findUnique({
      where: { id: guildId },
      select: { panelColor: true },
    });
    cache.set(guildId, { color: parsePanelColor(row?.panelColor), expires: Date.now() + TTL_MS });
  } catch (error) {
    // The colour is decoration: keep the last known one and never fail the interaction for it.
    console.error("[PanelColor] Could not load the colour:", error);
  }
}

/** The server's panel colour, or `fallback` while it has not chosen one. */
export function panelColor(
  client: Client,
  guildId: string | null | undefined,
  fallback: ColorResolvable = client.holder.colors.default,
): ColorResolvable {
  return (guildId ? cache.get(guildId)?.color : null) ?? fallback;
}

/** `#rrggbb` as a number; anything else counts as not set. */
export function parsePanelColor(value: string | null | undefined): number | null {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? Number.parseInt(value.slice(1), 16) : null;
}
