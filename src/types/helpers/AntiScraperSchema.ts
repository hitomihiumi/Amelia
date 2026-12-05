/**
 * Anti-scraper types, weights and levels.
 *
 * These types are mirrored in the dashboard repository
 * (`src/lib/db/types/AntiScraper.ts`) — keep both copies in sync.
 *
 * See `docs/ANTI_SCRAPER.md` for how the signals add up.
 */

/** `shadow` only records, `alert` also tells the moderators. Punishments come after tuning. */
export type AntiScraperMode = "shadow" | "alert";

export const ANTI_SCRAPER_MODES: AntiScraperMode[] = ["shadow", "alert"];

/** Per-server settings, stored in `Guild.antiScraper` (`moderation.anti_scraper`). */
export interface AntiScraperSettings {
  enabled: boolean;
  mode: AntiScraperMode;
  /** Where alerts go; `null` falls back to `moderation.log_channel`. */
  alert_channel: string | null;
  /** Score from which the moderators are alerted. Confirmed accounts are always reported. */
  alert_threshold: number;
  /**
   * The server takes part in the shared database: its joins, inactive members and reports are
   * written to it. Without it the server only reads the database.
   */
  share_to_global: boolean;
  /** Days after a join before a member who never wrote nor entered voice counts as inactive. */
  inactive_after_days: number;
  /** ISO time the protection was switched on: only members who joined later have activity data. */
  enabled_at: string | null;
  /** Channel-trap made by `/antiscraper honeypot`, `null` when there is none. */
  honeypot: HoneypotSettings | null;
}

/** The trap: a bait message nobody should touch, and the beacon link inside it. */
export interface HoneypotSettings {
  channel_id: string;
  message_id: string;
  /** Token of the beacon link (`/c/{token}` on the website), `null` without a website address. */
  beacon: string | null;
  created_at: string;
}

function normalizeHoneypot(raw: unknown): HoneypotSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<HoneypotSettings>;
  if (typeof value.channel_id !== "string" || typeof value.message_id !== "string") return null;
  return {
    channel_id: value.channel_id,
    message_id: value.message_id,
    beacon: typeof value.beacon === "string" ? value.beacon : null,
    created_at: typeof value.created_at === "string" ? value.created_at : new Date(0).toISOString(),
  };
}

export const DEFAULT_ANTI_SCRAPER_SETTINGS: AntiScraperSettings = {
  enabled: false,
  mode: "shadow",
  alert_channel: null,
  alert_threshold: 80,
  share_to_global: false,
  inactive_after_days: 7,
  enabled_at: null,
  honeypot: null,
};

export const ALERT_THRESHOLD_LIMITS = { min: 40, max: 200 };
export const INACTIVE_DAYS_LIMITS = { min: 3, max: 30 };

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, number));
}

/** Fills the gaps of a stored value and keeps the numbers in range. */
export function normalizeAntiScraperSettings(raw: unknown): AntiScraperSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<AntiScraperSettings>;
  const defaults = DEFAULT_ANTI_SCRAPER_SETTINGS;

  return {
    enabled: value.enabled === true,
    mode: ANTI_SCRAPER_MODES.includes(value.mode as AntiScraperMode)
      ? (value.mode as AntiScraperMode)
      : defaults.mode,
    alert_channel: typeof value.alert_channel === "string" ? value.alert_channel : null,
    alert_threshold: clamp(
      value.alert_threshold,
      ALERT_THRESHOLD_LIMITS.min,
      ALERT_THRESHOLD_LIMITS.max,
      defaults.alert_threshold,
    ),
    share_to_global: value.share_to_global === true,
    inactive_after_days: clamp(
      value.inactive_after_days,
      INACTIVE_DAYS_LIMITS.min,
      INACTIVE_DAYS_LIMITS.max,
      defaults.inactive_after_days,
    ),
    enabled_at: typeof value.enabled_at === "string" ? value.enabled_at : null,
    honeypot: normalizeHoneypot(value.honeypot),
  };
}

/** Tuning shared by every server, stored in `GlobalConfig.scraperConfig`. */
export interface ScraperConfig {
  /** Joins on several servers inside this window count as one burst. */
  window_minutes: number;
  /** Servers with Amelia in one window from which the burst is evidence. */
  min_guilds: number;
}

export const DEFAULT_SCRAPER_CONFIG: ScraperConfig = { window_minutes: 60, min_guilds: 3 };

export function normalizeScraperConfig(raw: unknown): ScraperConfig {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<ScraperConfig>;
  return {
    window_minutes: clamp(value.window_minutes, 5, 24 * 60, DEFAULT_SCRAPER_CONFIG.window_minutes),
    min_guilds: clamp(value.min_guilds, 2, 10, DEFAULT_SCRAPER_CONFIG.min_guilds),
  };
}

export type ScraperStatus = "suspected" | "confirmed" | "cleared";

export const SCRAPER_STATUSES: ScraperStatus[] = ["suspected", "confirmed", "cleared"];

export type ScraperEvidenceKind =
  /** Joined `min_guilds` or more servers with Amelia inside the window. */
  | "cross_guild_join"
  /** Discord marked the account as a likely spammer. */
  | "spammer_flag"
  /** Discord quarantined the account. */
  | "quarantined"
  /** Same avatar as a confirmed account. */
  | "shared_avatar"
  /** A moderator of a server that shares its data reported the account. */
  | "report"
  /** Reacted to, or pressed the button of, the bait in a trap channel. */
  | "honeypot"
  /** Joined a server within minutes of other fresh accounts named the same way. */
  | "cohort"
  /** Listed in a public list of self-bots a site administrator imported. */
  | "import"
  /** Never wrote nor entered voice since it joined. */
  | "inactive"
  /** Never started the onboarding of a server that has one. */
  | "onboarding"
  /** Account created less than 30 days before it was seen. */
  | "young_account"
  /** Never set an avatar. */
  | "default_avatar";

export const SCRAPER_EVIDENCE_KINDS: ScraperEvidenceKind[] = [
  "cross_guild_join",
  "spammer_flag",
  "quarantined",
  "shared_avatar",
  "report",
  "honeypot",
  "cohort",
  "import",
  "inactive",
  "onboarding",
  "young_account",
  "default_avatar",
];

/** Starting weights, tuned during the shadow period. */
export const SCRAPER_WEIGHTS = {
  /** Per server above `min_guilds - 1` in one burst. */
  cross_guild_join: 20,
  spammer_flag: 40,
  quarantined: 40,
  shared_avatar: 30,
  /** Per reporting server. */
  report: 15,
  /** Per server whose trap the account touched. */
  honeypot: 60,
  cohort: 20,
  /** Default of an import; the administrator picks it per list. */
  import: 40,
  inactive: 10,
  onboarding: 10,
  young_account_week: 10,
  young_account_month: 5,
  default_avatar: 5,
} as const;

/**
 * Weak signals: plenty of real people have them. They are only stored next to stronger evidence,
 * never create a record on their own.
 */
export const SUPPORTING_KINDS: ScraperEvidenceKind[] = [
  "inactive",
  "onboarding",
  "young_account",
  "default_avatar",
];

/**
 * Supporting signals add up to at most this much, whatever the number of servers: a quiet member
 * of ten servers is still a quiet member.
 */
export const SUPPORTING_SCORE_CAP = 30;

/** Written by people, not by the bot. Confirming an account needs at least one other kind. */
export const MANUAL_KINDS: ScraperEvidenceKind[] = ["report", "import"];

/** Days a piece of evidence keeps counting; `null` while the account is stored. */
export const SCRAPER_EVIDENCE_TTL_DAYS: Record<ScraperEvidenceKind, number | null> = {
  cross_guild_join: 90,
  spammer_flag: 180,
  quarantined: 180,
  shared_avatar: 90,
  report: 90,
  honeypot: 180,
  cohort: 90,
  import: 180,
  inactive: 60,
  onboarding: 60,
  young_account: 30,
  default_avatar: 30,
};

/** Score thresholds of the levels shown to moderators and, later, to the account owner. */
export const SCRAPER_LEVEL_THRESHOLDS = { watch: 40, high: 80 };

export type ScraperLevel = "clear" | "watch" | "high" | "confirmed" | "cleared";

export function scraperLevel(
  status: ScraperStatus | string | null | undefined,
  score: number,
): ScraperLevel {
  if (status === "confirmed") return "confirmed";
  if (status === "cleared") return "cleared";
  if (score >= SCRAPER_LEVEL_THRESHOLDS.high) return "high";
  if (score >= SCRAPER_LEVEL_THRESHOLDS.watch) return "watch";
  return "clear";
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

export function isSupporting(kind: string): boolean {
  return SUPPORTING_KINDS.includes(kind as ScraperEvidenceKind);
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
    if (isSupporting(item.kind)) supporting += item.weight;
    else strong += item.weight;
  }
  return strong + Math.min(supporting, SUPPORTING_SCORE_CAP);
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
 * Whether the evidence lets a site administrator confirm the account. Reports alone are not
 * enough: at least one strong signal the bot saw itself has to still count.
 */
export function canConfirm(evidence: StoredEvidence[], now: Date): boolean {
  return evidence.some(
    (item) => item.automatic && !isSupporting(item.kind) && evidenceCounts(item, now, null),
  );
}

/** Weights an administrator can give an imported list. */
export const IMPORT_WEIGHTS = [20, 40, 60] as const;

/**
 * Shape of a username for spotting accounts made in a batch: letters become `a`, digits `0`,
 * anything else `_`, runs collapsed, plus the length rounded to 4. `bot_1234` and `bot_9876` share
 * a shape, `alice` and `bob1987` do not.
 */
export function usernameShape(username: string): string {
  const classes = username
    .toLowerCase()
    .replace(/[a-z]/g, "a")
    .replace(/[0-9]/g, "0")
    .replace(/[^a0]/g, "_")
    .replace(/(.)\1+/g, "$1");
  return `${classes}:${Math.round(username.length / 4)}`;
}
