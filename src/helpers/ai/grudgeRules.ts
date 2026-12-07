/**
 * The thresholds that turn repeated rudeness into a general ignore and a blacklist, with nothing
 * that touches a database: see `grudge.ts` for how episodes are kept.
 */

export const DAY_MS = 24 * 3600 * 1000;

/** Episodes within this window count toward a general ignore... */
export const GLOBAL_WINDOW_DAYS = 30;
/** ...when they happened on this many different servers... */
export const GLOBAL_SERVERS = 3;
/** ...or when there are this many of them in total. */
export const GLOBAL_EPISODES = 6;
/** How long a general ignore lasts. */
export const GLOBAL_IGNORE_DAYS = 3;
/** Two general ignores within this many days make a blacklist. */
export const BLACKLIST_WINDOW_DAYS = 90;
export const BLACKLIST_AFTER = 2;

export type Escalation = "none" | "global" | "blacklist";

export interface EpisodeRow {
  guildId: string | null;
  createdAt: Date;
}

/**
 * Whether the episodes call for a general ignore. Only episodes after the last general ignore
 * count, so being let off once is not the same as being one slip from the next.
 */
export function needsGlobalIgnore(
  episodes: EpisodeRow[],
  lastGlobal: Date | null,
  now = new Date(),
): boolean {
  const from = Math.max(
    now.getTime() - GLOBAL_WINDOW_DAYS * DAY_MS,
    lastGlobal ? lastGlobal.getTime() : 0,
  );
  const recent = episodes.filter((episode) => episode.createdAt.getTime() > from);
  const servers = new Set(recent.map((episode) => episode.guildId).filter(Boolean));
  return servers.size >= GLOBAL_SERVERS || recent.length >= GLOBAL_EPISODES;
}
