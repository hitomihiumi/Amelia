import type { Client, GuildMember, User } from "discord.js";
import type { Prisma, ScraperAccount, ScraperEvidence } from "@prisma/client";
import { prisma, RedisService } from "../../database";
import {
  SCRAPER_LEVEL_THRESHOLDS,
  SCRAPER_WEIGHTS,
  type ScraperConfig,
  type ScraperEvidenceKind,
  usernameShape,
} from "../../types/helpers/AntiScraperSchema";
import {
  type AccountSnapshot,
  COHORT,
  type CohortEntry,
  findCohort,
  type SignalDraft,
  crossGuildWeight,
  draftScore,
  evidenceCounts,
  expiresAtFor,
  guildsOf,
  isSupporting,
  profileSignals,
  scoreOf,
  worthStoring,
} from "./signals";
import { antiScraperSettings, enabledAntiScraperGuilds, scraperConfig } from "./settings";
import { alertGuild } from "./alerts";

export type AccountWithEvidence = ScraperAccount & { evidence: ScraperEvidence[] };

/** Redis keys of the anti-scraper. */
const keys = {
  joins: (userId: string) => `scraper:joins:${userId}`,
  burst: (userId: string) => `scraper:burst:${userId}`,
  burstGuilds: (userId: string) => `scraper:burst:${userId}:guilds`,
  cohort: (guildId: string) => `scraper:cohort:${guildId}`,
  seen: (guildId: string, userId: string, kind: "message" | "voice") =>
    `scraper:seen:${guildId}:${userId}:${kind === "message" ? "m" : "v"}`,
};

/** A member whose first message and first voice join are known stays known this long. */
const SEEN_TTL_SECONDS = 45 * 24 * 60 * 60;

export function snapshotOf(user: User): AccountSnapshot {
  let flags: bigint | null = null;
  try {
    flags = user.flags ? BigInt(user.flags.bitfield) : null;
  } catch {
    flags = null;
  }

  return {
    id: user.id,
    username: user.username ?? null,
    avatar: user.avatar ?? null,
    flags,
    createdAt: new Date(user.createdTimestamp),
    bot: user.bot,
  };
}

export async function findAccount(userId: string): Promise<AccountWithEvidence | null> {
  return prisma.scraperAccount.findUnique({
    where: { userId },
    include: { evidence: { orderBy: { createdAt: "desc" } } },
  });
}

/** Kinds of the evidence that still counts, strongest first. */
export function countingKinds(
  account: AccountWithEvidence,
  now = new Date(),
): ScraperEvidenceKind[] {
  const weights = new Map<ScraperEvidenceKind, number>();
  for (const item of account.evidence) {
    if (!evidenceCounts(item, now, account.clearedAt)) continue;
    const kind = item.kind as ScraperEvidenceKind;
    weights.set(kind, (weights.get(kind) ?? 0) + item.weight);
  }
  return [...weights.entries()].sort((a, b) => b[1] - a[1]).map(([kind]) => kind);
}

/**
 * Recount the score of an account from its evidence. An account an administrator cleared goes
 * back to `suspected` once enough new evidence comes in; what was seen before the review never
 * counts again.
 */
export async function recompute(userId: string): Promise<AccountWithEvidence | null> {
  const account = await findAccount(userId);
  if (!account) return null;

  const now = new Date();
  const score = scoreOf(account.evidence, now, account.clearedAt);
  const status =
    account.status === "cleared" && score >= SCRAPER_LEVEL_THRESHOLDS.watch
      ? "suspected"
      : account.status;
  const guildsSeen = guildsOf(
    account.evidence.filter((item) => evidenceCounts(item, now, account.clearedAt)),
  ).size;

  if (score === account.score && status === account.status && guildsSeen === account.guildsSeen) {
    return account;
  }

  const updated = await prisma.scraperAccount.update({
    where: { userId },
    data: { score, status, guildsSeen },
  });
  return { ...account, ...updated };
}

/**
 * Supporting signals are never a reason to create a record, but once an account has one they
 * are added: its age and avatar, and the servers where it never wrote, never entered voice or
 * never started the onboarding.
 */
async function supportingSignals(snapshot: AccountSnapshot, now: Date): Promise<SignalDraft[]> {
  const signals = profileSignals(snapshot, now).filter((signal) => isSupporting(signal.kind));

  const sharing = await enabledAntiScraperGuilds();
  const rows = await prisma.memberActivity.findMany({
    where: {
      userId: snapshot.id,
      OR: [{ inactiveAt: { not: null } }, { noOnboardingAt: { not: null } }],
    },
  });

  for (const row of rows) {
    if (!sharing.get(row.guildId)?.share_to_global) continue;
    if (row.inactiveAt) signals.push(inactiveSignal(snapshot.id, row.guildId));
    if (row.noOnboardingAt) signals.push(onboardingSignal(snapshot.id, row.guildId));
  }

  return signals;
}

export function inactiveSignal(userId: string, guildId: string): SignalDraft {
  return {
    kind: "inactive",
    weight: SCRAPER_WEIGHTS.inactive,
    guildId,
    automatic: true,
    data: {},
    dedupeKey: `inactive:${userId}:${guildId}`,
  };
}

export function onboardingSignal(userId: string, guildId: string): SignalDraft {
  return {
    kind: "onboarding",
    weight: SCRAPER_WEIGHTS.onboarding,
    guildId,
    automatic: true,
    data: {},
    dedupeKey: `onboarding:${userId}:${guildId}`,
  };
}

/**
 * Store signals about an account and recount its score.
 *
 * A new account is only created when at least one signal is more than a supporting one. Returns
 * the account, or `null` when nothing was stored.
 */
export async function storeSignals(
  snapshot: AccountSnapshot,
  signals: SignalDraft[],
): Promise<AccountWithEvidence | null> {
  const now = new Date();
  const existing = await prisma.scraperAccount.findUnique({
    where: { userId: snapshot.id },
    select: { userId: true },
  });
  if (!existing && !worthStoring(signals)) return null;

  await prisma.scraperAccount.upsert({
    where: { userId: snapshot.id },
    create: {
      userId: snapshot.id,
      username: snapshot.username,
      avatarHash: snapshot.avatar,
      accountCreatedAt: snapshot.createdAt,
    },
    update: {
      username: snapshot.username,
      avatarHash: snapshot.avatar,
      lastSeenAt: now,
    },
  });

  const all = [...signals, ...(await supportingSignals(snapshot, now))];
  const unique = new Map(all.map((signal) => [signal.dedupeKey, signal]));

  for (const signal of unique.values()) {
    const data = signal.data as Prisma.InputJsonValue;
    await prisma.scraperEvidence.upsert({
      where: { dedupeKey: signal.dedupeKey },
      create: {
        userId: snapshot.id,
        guildId: signal.guildId,
        kind: signal.kind,
        weight: signal.weight,
        automatic: signal.automatic,
        data,
        reporterId: signal.reporterId ?? null,
        dedupeKey: signal.dedupeKey,
        expiresAt: expiresAtFor(signal.kind, now),
      },
      // A burst that keeps growing, or a report filed again, updates its record.
      update: { weight: signal.weight, data, reporterId: signal.reporterId ?? undefined },
    });
  }

  return recompute(snapshot.id);
}

/**
 * Remember a join for the cross-server check. Joins of one account on several servers inside the
 * window form a burst; the burst keeps one id (and one evidence record) while it lasts, so a
 * fourth join raises the weight of the record made by the third instead of adding a new one.
 */
async function trackJoin(
  userId: string,
  guildId: string,
  config: ScraperConfig,
): Promise<{ guilds: string[]; burstId: string } | null> {
  const redis = RedisService.getClient();
  const now = Date.now();
  const windowMs = config.window_minutes * 60_000;

  const results = await redis
    .multi()
    .zadd(keys.joins(userId), now, guildId)
    .zremrangebyscore(keys.joins(userId), 0, now - windowMs)
    .zrange(keys.joins(userId), 0, -1)
    .pexpire(keys.joins(userId), windowMs)
    .exec();

  const inWindow = (results?.[2]?.[1] as string[] | undefined) ?? [];
  if (inWindow.length < config.min_guilds) return null;

  await redis.set(keys.burst(userId), String(now), "PX", windowMs, "NX");
  const burstId = (await redis.get(keys.burst(userId))) ?? String(now);

  // The servers of a burst stay in it even when their join slides out of the window.
  const [, , union] =
    (await redis
      .multi()
      .sadd(keys.burstGuilds(userId), ...inWindow)
      .pexpire(keys.burstGuilds(userId), windowMs)
      .smembers(keys.burstGuilds(userId))
      .pexpire(keys.burst(userId), windowMs)
      .exec()) ?? [];

  return { guilds: ((union?.[1] as string[] | undefined) ?? inWindow).sort(), burstId };
}

/** Remember a join for the batch check; the batch it completes, if any. */
async function trackCohort(
  guildId: string,
  snapshot: AccountSnapshot,
): Promise<{ id: string; members: CohortEntry[] } | null> {
  const redis = RedisService.getClient();
  const now = Date.now();
  const windowMs = COHORT.windowMinutes * 60_000;
  const self: CohortEntry = {
    id: snapshot.id,
    created: snapshot.createdAt.getTime(),
    shape: usernameShape(snapshot.username ?? ""),
    at: now,
  };

  const results = await redis
    .multi()
    .zadd(keys.cohort(guildId), now, JSON.stringify(self))
    .zremrangebyscore(keys.cohort(guildId), 0, now - windowMs)
    .zrange(keys.cohort(guildId), 0, -1)
    .pexpire(keys.cohort(guildId), windowMs)
    .exec();

  const entries = ((results?.[2]?.[1] as string[] | undefined) ?? []).flatMap((raw) => {
    try {
      return [JSON.parse(raw) as CohortEntry];
    } catch {
      return [];
    }
  });

  const members = findCohort(entries, self);
  // The first join names the batch, so later joins add to the same group.
  return members ? { id: String(members[0].at), members } : null;
}

function cohortSignal(
  userId: string,
  guildId: string,
  cohortId: string,
  size: number,
): SignalDraft {
  return {
    kind: "cohort",
    weight: SCRAPER_WEIGHTS.cohort,
    guildId,
    automatic: true,
    data: { cohort: cohortId, size },
    dedupeKey: `cohort:${userId}:${guildId}`,
  };
}

/** Start tracking the activity of a member who just joined: first message, first voice join. */
async function startActivity(guildId: string, userId: string, joinedAt: Date): Promise<void> {
  await prisma.memberActivity.upsert({
    where: { guildId_userId: { guildId, userId } },
    create: { guildId, userId, joinedAt },
    // A member who left and came back starts over.
    update: {
      joinedAt,
      firstMessageAt: null,
      firstVoiceAt: null,
      inactiveAt: null,
      noOnboardingAt: null,
      checkedAt: null,
    },
  });
  await RedisService.getClient().del(
    keys.seen(guildId, userId, "message"),
    keys.seen(guildId, userId, "voice"),
  );
}

/**
 * Note the first message or voice join of a member. One Redis call per event; the database is
 * only written the first time.
 */
export async function markActivity(
  guildId: string,
  userId: string,
  kind: "message" | "voice",
  settings: { share_to_global: boolean } | null,
): Promise<void> {
  if (!settings?.share_to_global) return;

  const first = await RedisService.getClient().set(
    keys.seen(guildId, userId, kind),
    "1",
    "EX",
    SEEN_TTL_SECONDS,
    "NX",
  );
  if (!first) return;

  const field = kind === "message" ? "firstMessageAt" : "firstVoiceAt";
  await prisma.memberActivity.updateMany({
    where: { guildId, userId, [field]: null },
    data: { [field]: new Date() },
  });
}

/** Score and reasons of an account the database does not hold, from the live signals only. */
function liveView(signals: SignalDraft[]): { score: number; kinds: ScraperEvidenceKind[] } {
  const sorted = [...signals].sort((a, b) => b.weight - a.weight);
  return {
    score: draftScore(signals),
    kinds: [...new Set(sorted.map((signal) => signal.kind))],
  };
}

/**
 * Everything that happens when a member joins a server with the anti-scraper on:
 * record the join, check the account, store what was found (servers that share only) and alert
 * the moderators (`alert` mode only) of this server and of the other servers of a burst.
 */
export async function handleJoin(client: Client, member: GuildMember): Promise<void> {
  if (member.user.bot) return;

  const settings = await antiScraperSettings(member.guild.id);
  if (!settings) return;

  const now = new Date();
  const snapshot = snapshotOf(member.user);
  const signals = profileSignals(snapshot, now);
  let burstGuilds: string[] = [];
  let cohort: { id: string; members: CohortEntry[] } | null = null;

  if (settings.share_to_global) {
    const config = await scraperConfig();
    const burst = await trackJoin(snapshot.id, member.guild.id, config);
    if (burst) {
      burstGuilds = burst.guilds;
      signals.push({
        kind: "cross_guild_join",
        weight: crossGuildWeight(burst.guilds.length, config.min_guilds),
        guildId: null,
        automatic: true,
        data: { guilds: burst.guilds, window_minutes: config.window_minutes },
        dedupeKey: `cross_guild_join:${snapshot.id}:${burst.burstId}`,
      });
    }
    await startActivity(member.guild.id, snapshot.id, now);

    cohort = await trackCohort(member.guild.id, snapshot);
    if (cohort) {
      signals.push(cohortSignal(snapshot.id, member.guild.id, cohort.id, cohort.members.length));
    }
  }

  if (snapshot.avatar) {
    const twin = await prisma.scraperAccount.findFirst({
      where: { avatarHash: snapshot.avatar, status: "confirmed", userId: { not: snapshot.id } },
      select: { userId: true },
    });
    if (twin) {
      signals.push({
        kind: "shared_avatar",
        weight: SCRAPER_WEIGHTS.shared_avatar,
        guildId: null,
        automatic: true,
        data: { match: twin.userId },
        dedupeKey: `shared_avatar:${snapshot.id}:${snapshot.avatar}`,
      });
    }
  }

  // Servers that do not share only read the database.
  const account = settings.share_to_global
    ? await storeSignals(snapshot, signals)
    : await findAccount(snapshot.id);

  const view = account
    ? { score: account.score, kinds: countingKinds(account, now), status: account.status }
    : { ...liveView(signals), status: null };

  if (cohort) await storeCohort(client, member, cohort);

  const targets = new Set([member.guild.id, ...burstGuilds]);
  for (const guildId of targets) {
    await alertGuild(client, guildId, snapshot.id, view).catch((error) =>
      console.error(`[AntiScraper] Failed to alert ${guildId}:`, error),
    );
  }
}

/**
 * A join completed a batch: the other members of the batch get the evidence too (they are on the
 * server, the bot knows them), the whole batch gets one group, and the moderators hear about those
 * who cross the threshold. The member who just joined is handled by `handleJoin` itself.
 */
async function storeCohort(
  client: Client,
  member: GuildMember,
  cohort: { id: string; members: CohortEntry[] },
): Promise<void> {
  const guildId = member.guild.id;
  const clusterId = `cohort:${guildId}:${cohort.id}`;

  for (const entry of cohort.members) {
    if (entry.id === member.id) continue;
    const mate = member.guild.members.cache.get(entry.id);
    if (!mate) continue;
    const account = await storeSignals(snapshotOf(mate.user), [
      cohortSignal(entry.id, guildId, cohort.id, cohort.members.length),
    ]);
    if (account) {
      await alertGuild(client, guildId, entry.id, {
        score: account.score,
        status: account.status,
        kinds: countingKinds(account),
      }).catch(() => false);
    }
  }

  await prisma.scraperAccount.updateMany({
    where: { userId: { in: cohort.members.map((entry) => entry.id) } },
    data: { clusterId },
  });
}

/** A moderator of a server that shares its data reports an account. */
export async function fileReport(
  guildId: string,
  reporterId: string,
  user: User,
  reason: string,
): Promise<AccountWithEvidence | null> {
  const now = new Date();
  const snapshot = snapshotOf(user);
  const strong = profileSignals(snapshot, now).filter((signal) => !isSupporting(signal.kind));

  return storeSignals(snapshot, [
    ...strong,
    {
      kind: "report",
      weight: SCRAPER_WEIGHTS.report,
      guildId,
      automatic: false,
      data: { reason: reason.slice(0, 500) },
      reporterId,
      dedupeKey: `report:${snapshot.id}:${guildId}`,
    },
  ]);
}
