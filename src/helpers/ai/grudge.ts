import { prisma } from "../../database/prisma";
import {
  BLACKLIST_AFTER,
  BLACKLIST_WINDOW_DAYS,
  DAY_MS,
  GLOBAL_IGNORE_DAYS,
  GLOBAL_WINDOW_DAYS,
  type Escalation,
  needsGlobalIgnore,
} from "./grudgeRules";

export * from "./grudgeRules";

/**
 * What follows when a member keeps being rude to the bot, beyond one server.
 *
 * Every time Amelia stops answering a member on a server (the `ignoring` step of her mood) it is
 * written down as an episode: who, where and when, never why or what was said. Enough of them in
 * a month silences the member on every server for three days. A second silencing within three
 * months puts them on the blacklist, which only a bot administrator can lift.
 */

/** Record that Amelia stopped answering a member on a server, and see where that leads. */
export async function recordEpisode(userId: string, guildId: string): Promise<Escalation> {
  const now = new Date();

  await prisma.aiGrudge.create({ data: { userId, guildId, kind: "local" } });
  forgetRestriction(userId);

  const [episodes, globals] = await Promise.all([
    prisma.aiGrudge.findMany({
      where: {
        userId,
        kind: "local",
        createdAt: { gt: new Date(now.getTime() - GLOBAL_WINDOW_DAYS * DAY_MS) },
      },
      select: { guildId: true, createdAt: true },
    }),
    prisma.aiGrudge.findMany({
      where: {
        userId,
        kind: "global",
        createdAt: { gt: new Date(now.getTime() - BLACKLIST_WINDOW_DAYS * DAY_MS) },
      },
      select: { createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  if (!needsGlobalIgnore(episodes, globals[0]?.createdAt ?? null, now)) return "none";

  await prisma.aiGrudge.create({
    data: {
      userId,
      kind: "global",
      until: new Date(now.getTime() + GLOBAL_IGNORE_DAYS * DAY_MS),
    },
  });
  forgetRestriction(userId);

  if (globals.length + 1 >= BLACKLIST_AFTER) {
    await prisma.aiBlacklist.upsert({
      where: { userId },
      create: { userId, auto: true },
      update: {},
    });
    return "blacklist";
  }
  return "global";
}

// ── What applies to a member now ────────────────────────────────────────────────

export type Restriction = { kind: "blacklist" } | { kind: "global"; until: Date } | null;

/** Looked up on every message meant for the bot, so the answer is kept for a short while. */
const CACHE_MS = 20_000;
const cache = new Map<string, { at: number; value: Restriction }>();

function forgetRestriction(userId: string): void {
  cache.delete(userId);
}

/** The blacklist or general ignore that applies to the member, wherever they are. */
export async function getRestriction(userId: string): Promise<Restriction> {
  const cached = cache.get(userId);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;

  let value: Restriction = null;
  try {
    const [listed, ignored] = await Promise.all([
      prisma.aiBlacklist.findUnique({ where: { userId }, select: { userId: true } }),
      prisma.aiGrudge.findFirst({
        where: { userId, kind: "global", until: { gt: new Date() } },
        orderBy: { until: "desc" },
        select: { until: true },
      }),
    ]);
    if (listed) value = { kind: "blacklist" };
    else if (ignored?.until) value = { kind: "global", until: ignored.until };
  } catch (error) {
    // A database that cannot be read must not shut the whole chat: answer as usual.
    console.error("[AI] Could not read the restrictions of a member:".red, error);
    return cache.get(userId)?.value ?? null;
  }

  if (cache.size > 5000) cache.clear();
  cache.set(userId, { at: Date.now(), value });
  return value;
}
