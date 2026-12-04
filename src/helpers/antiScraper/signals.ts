/**
 * Pure scoring helpers of the anti-scraper: no Discord, no database, easy to test.
 * See `docs/ANTI_SCRAPER.md` for the reasoning behind every signal.
 */
import {
  MANUAL_KINDS,
  SCRAPER_EVIDENCE_TTL_DAYS,
  SCRAPER_WEIGHTS,
  SUPPORTING_KINDS,
  SUPPORTING_SCORE_CAP,
  type ScraperEvidenceKind,
} from "../../types/helpers/AntiScraperSchema";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Discord user flags the bot can read from the member payload. */
export const USER_FLAG_SPAMMER = 1n << 20n;
export const USER_FLAG_QUARANTINED = 1n << 44n;

/** What the signals need to know about an account. */
export interface AccountSnapshot {
  id: string;
  username: string | null;
  /** Avatar hash, `null` for the default avatar. */
  avatar: string | null;
  /** Public flags as a bitfield, `null` when Discord did not send them. */
  flags: bigint | null;
  createdAt: Date;
  bot: boolean;
}

/** A signal before it is stored. */
export interface SignalDraft {
  kind: ScraperEvidenceKind;
  weight: number;
  guildId: string | null;
  automatic: boolean;
  data: Record<string, unknown>;
  reporterId?: string | null;
  /** Unique per observation, so the same thing is never counted twice. */
  dedupeKey: string;
}

/** Evidence as stored, the fields the score needs. */
export interface StoredEvidence {
  kind: string;
  weight: number;
  automatic: boolean;
  guildId: string | null;
  data: unknown;
  createdAt: Date;
  expiresAt: Date | null;
}

export function isSupporting(kind: ScraperEvidenceKind): boolean {
  return SUPPORTING_KINDS.includes(kind);
}

export function isManual(kind: ScraperEvidenceKind): boolean {
  return MANUAL_KINDS.includes(kind);
}

export function expiresAtFor(kind: ScraperEvidenceKind, now: Date): Date | null {
  const days = SCRAPER_EVIDENCE_TTL_DAYS[kind];
  return days === null ? null : new Date(now.getTime() + days * DAY_MS);
}

/**
 * Signals read straight from the account: Discord's own flags (strong) and its age and avatar
 * (supporting only, plenty of real people have a fresh account without an avatar).
 */
export function profileSignals(account: AccountSnapshot, now: Date): SignalDraft[] {
  const signals: SignalDraft[] = [];
  const flags = account.flags ?? 0n;

  if ((flags & USER_FLAG_SPAMMER) !== 0n) {
    signals.push({
      kind: "spammer_flag",
      weight: SCRAPER_WEIGHTS.spammer_flag,
      guildId: null,
      automatic: true,
      data: {},
      dedupeKey: `spammer_flag:${account.id}`,
    });
  }

  if ((flags & USER_FLAG_QUARANTINED) !== 0n) {
    signals.push({
      kind: "quarantined",
      weight: SCRAPER_WEIGHTS.quarantined,
      guildId: null,
      automatic: true,
      data: {},
      dedupeKey: `quarantined:${account.id}`,
    });
  }

  const ageDays = Math.floor((now.getTime() - account.createdAt.getTime()) / DAY_MS);
  if (ageDays < 30) {
    signals.push({
      kind: "young_account",
      weight:
        ageDays < 7 ? SCRAPER_WEIGHTS.young_account_week : SCRAPER_WEIGHTS.young_account_month,
      guildId: null,
      automatic: true,
      data: { age_days: ageDays },
      dedupeKey: `young_account:${account.id}`,
    });
  }

  if (!account.avatar) {
    signals.push({
      kind: "default_avatar",
      weight: SCRAPER_WEIGHTS.default_avatar,
      guildId: null,
      automatic: true,
      data: {},
      dedupeKey: `default_avatar:${account.id}`,
    });
  }

  return signals;
}

/**
 * Weight of a burst of joins: nothing below `minGuilds` servers, then
 * `SCRAPER_WEIGHTS.cross_guild_join` for each server from the `minGuilds`-th on.
 * With the defaults: 3 servers = 20, 4 = 40, 5 = 60.
 */
export function crossGuildWeight(guilds: number, minGuilds: number): number {
  if (guilds < minGuilds) return 0;
  return (guilds - minGuilds + 1) * SCRAPER_WEIGHTS.cross_guild_join;
}

/**
 * Whether a piece of evidence still counts: not expired and, for an account an administrator
 * cleared, only what was seen after the review.
 */
export function evidenceCounts(
  evidence: StoredEvidence,
  now: Date,
  clearedAt: Date | null,
): boolean {
  if (evidence.expiresAt && evidence.expiresAt.getTime() <= now.getTime()) return false;
  if (clearedAt && evidence.createdAt.getTime() <= clearedAt.getTime()) return false;
  return true;
}

/** Score of an account: its evidence that still counts, supporting signals capped. */
export function scoreOf(evidence: StoredEvidence[], now: Date, clearedAt: Date | null): number {
  let strong = 0;
  let supporting = 0;
  for (const item of evidence) {
    if (!evidenceCounts(item, now, clearedAt)) continue;
    if (isSupporting(item.kind as ScraperEvidenceKind)) supporting += item.weight;
    else strong += item.weight;
  }
  return strong + Math.min(supporting, SUPPORTING_SCORE_CAP);
}

/** Score of signals that are not stored, counted the same way as stored evidence. */
export function draftScore(signals: SignalDraft[], now = new Date()): number {
  return scoreOf(
    signals.map((signal) => ({ ...signal, createdAt: now, expiresAt: null })),
    now,
    null,
  );
}

/** Servers the evidence comes from: their own server, or every server of a burst. */
export function guildsOf(evidence: StoredEvidence[]): Set<string> {
  const guilds = new Set<string>();
  for (const item of evidence) {
    if (item.guildId) guilds.add(item.guildId);
    const listed = (item.data as { guilds?: unknown } | null)?.guilds;
    if (Array.isArray(listed)) {
      for (const id of listed) if (typeof id === "string") guilds.add(id);
    }
  }
  return guilds;
}

/**
 * Whether the evidence would let a site administrator confirm the account. Reports alone are not
 * enough: at least one signal the bot saw itself has to still count.
 */
export function canConfirm(evidence: StoredEvidence[], now: Date): boolean {
  return evidence.some(
    (item) =>
      item.automatic &&
      !isSupporting(item.kind as ScraperEvidenceKind) &&
      evidenceCounts(item, now, null),
  );
}

/** Whether a set of fresh signals is strong enough to create a record for a new account. */
export function worthStoring(signals: SignalDraft[]): boolean {
  return signals.some((signal) => !isSupporting(signal.kind));
}
