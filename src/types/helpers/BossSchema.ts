import { asRecord, clampInt, snowflakeOrNull } from "./NormalizeUtil";

export const BOSS_TIERS = ["light", "medium", "heavy"] as const;
export type BossTier = (typeof BOSS_TIERS)[number];

export function isBossTier(value: unknown): value is BossTier {
  return typeof value === "string" && (BOSS_TIERS as readonly string[]).includes(value);
}

/** The bosses that come with the bot, one for each tier. Their names are in the locales. */
export const BUILTIN_BOSSES = [
  { key: "slime", tier: "light" },
  { key: "golem", tier: "medium" },
  { key: "dragon", tier: "heavy" },
] as const satisfies ReadonlyArray<{ key: string; tier: BossTier }>;

export type BuiltinBossKey = (typeof BUILTIN_BOSSES)[number]["key"];

/**
 * Settings of the raid boss, stored in `Guild.bossSettings`. See `docs/BOSS.md`.
 */
export interface BossSettings {
  enabled: boolean;
  /** Where the boss appears and is announced; without it only `/boss spawn` can start a fight. */
  announce_channel: string | null;
  /** Pinged when a boss appears and when it falls. */
  ping_role: string | null;
  /** When it is not empty only these channels (and their threads) hurt the boss. */
  channels_whitelist: string[];
  channels_blacklist: string[];
  roles_blacklist: string[];
  /** Days of the week (0 = Sunday) a boss appears on, at `schedule_hour`. Empty = no schedule. */
  schedule_days: number[];
  schedule_hour: number;
  utc_offset: number;
  /** How long a boss stays before it flees. */
  duration_hours: number;
  cooldown_s: number;
  min_length: number;
  /** What one member can take off a boss, in percent of its HP. */
  contribution_cap_percent: number;
  /** The least a member must deal to be paid, in tenths of a percent of the HP (5 = 0.5 %). */
  participation_permille: number;
  /** Shares of the pool, in percent; together 100. */
  share_proportional: number;
  share_top3: number;
  share_last_hit: number;
  share_equal: number;
  /** What a boss that fled pays, in percent of the pool. */
  escape_percent: number;
  /** Given to the best fighter of a won fight for `role_days` days. */
  role_id: string | null;
  role_days: number;
  /** Seconds between two edits of the message of the boss. */
  update_interval_s: number;
  /** The built-in bosses that may appear. */
  builtin: BuiltinBossKey[];
}

export const BOSS_LIMITS = {
  schedule_hour: { min: 0, max: 23 },
  utc_offset: { min: -12, max: 14 },
  duration_hours: { min: 1, max: 168 },
  cooldown_s: { min: 1, max: 300 },
  min_length: { min: 1, max: 200 },
  contribution_cap_percent: { min: 5, max: 100 },
  participation_permille: { min: 0, max: 200 },
  share: { min: 0, max: 100 },
  escape_percent: { min: 0, max: 100 },
  role_days: { min: 1, max: 90 },
  update_interval_s: { min: 5, max: 120 },
  list: 25,
  /** Custom bosses a server may have; with Premium the second number. */
  customBosses: { free: 3, premium: 10 },
  baseHp: { min: 1_000, max: 1_000_000 },
  pool: { min: 0, max: 10_000_000 },
  name: 40,
};

export const DEFAULT_BOSS_SETTINGS: BossSettings = {
  enabled: false,
  announce_channel: null,
  ping_role: null,
  channels_whitelist: [],
  channels_blacklist: [],
  roles_blacklist: [],
  schedule_days: [],
  schedule_hour: 18,
  utc_offset: 0,
  duration_hours: 24,
  cooldown_s: 15,
  min_length: 8,
  contribution_cap_percent: 25,
  participation_permille: 5,
  share_proportional: 70,
  share_top3: 15,
  share_last_hit: 5,
  share_equal: 10,
  escape_percent: 40,
  role_id: null,
  role_days: 7,
  update_interval_s: 15,
  builtin: BUILTIN_BOSSES.map((boss) => boss.key),
};

function snowflakes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.map(snowflakeOrNull).filter((id): id is string => id !== null);
  return [...new Set(ids)].slice(0, BOSS_LIMITS.list);
}

/** Fills the gaps of a stored value and keeps the numbers in range. */
export function normalizeBossSettings(raw: unknown): BossSettings {
  const value = asRecord(raw);
  const d = DEFAULT_BOSS_SETTINGS;
  const l = BOSS_LIMITS;

  const days = Array.isArray(value.schedule_days)
    ? [
        ...new Set(
          (value.schedule_days as unknown[]).filter(
            (day): day is number =>
              Number.isInteger(day) && (day as number) >= 0 && (day as number) <= 6,
          ),
        ),
      ].sort((a, b) => a - b)
    : [];

  const shares = {
    share_proportional: clampInt(
      value.share_proportional,
      l.share.min,
      l.share.max,
      d.share_proportional,
    ),
    share_top3: clampInt(value.share_top3, l.share.min, l.share.max, d.share_top3),
    share_last_hit: clampInt(value.share_last_hit, l.share.min, l.share.max, d.share_last_hit),
    share_equal: clampInt(value.share_equal, l.share.min, l.share.max, d.share_equal),
  };
  // The shares are cuts of one pool: anything that does not add up to the whole falls back.
  const total =
    shares.share_proportional + shares.share_top3 + shares.share_last_hit + shares.share_equal;
  const fixed =
    total === 100
      ? shares
      : {
          share_proportional: d.share_proportional,
          share_top3: d.share_top3,
          share_last_hit: d.share_last_hit,
          share_equal: d.share_equal,
        };

  const builtin = Array.isArray(value.builtin)
    ? BUILTIN_BOSSES.map((boss) => boss.key).filter((key) =>
        (value.builtin as unknown[]).includes(key),
      )
    : d.builtin;

  return {
    enabled: value.enabled === true,
    announce_channel: snowflakeOrNull(value.announce_channel),
    ping_role: snowflakeOrNull(value.ping_role),
    channels_whitelist: snowflakes(value.channels_whitelist),
    channels_blacklist: snowflakes(value.channels_blacklist),
    roles_blacklist: snowflakes(value.roles_blacklist),
    schedule_days: days,
    schedule_hour: clampInt(
      value.schedule_hour,
      l.schedule_hour.min,
      l.schedule_hour.max,
      d.schedule_hour,
    ),
    utc_offset: clampInt(value.utc_offset, l.utc_offset.min, l.utc_offset.max, d.utc_offset),
    duration_hours: clampInt(
      value.duration_hours,
      l.duration_hours.min,
      l.duration_hours.max,
      d.duration_hours,
    ),
    cooldown_s: clampInt(value.cooldown_s, l.cooldown_s.min, l.cooldown_s.max, d.cooldown_s),
    min_length: clampInt(value.min_length, l.min_length.min, l.min_length.max, d.min_length),
    contribution_cap_percent: clampInt(
      value.contribution_cap_percent,
      l.contribution_cap_percent.min,
      l.contribution_cap_percent.max,
      d.contribution_cap_percent,
    ),
    participation_permille: clampInt(
      value.participation_permille,
      l.participation_permille.min,
      l.participation_permille.max,
      d.participation_permille,
    ),
    ...fixed,
    escape_percent: clampInt(
      value.escape_percent,
      l.escape_percent.min,
      l.escape_percent.max,
      d.escape_percent,
    ),
    role_id: snowflakeOrNull(value.role_id),
    role_days: clampInt(value.role_days, l.role_days.min, l.role_days.max, d.role_days),
    update_interval_s: clampInt(
      value.update_interval_s,
      l.update_interval_s.min,
      l.update_interval_s.max,
      d.update_interval_s,
    ),
    builtin,
  };
}
