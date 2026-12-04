import { type Client, GuildMemberFlags } from "discord.js";
import { prisma } from "../../database";
import {
  type AccountWithEvidence,
  countingKinds,
  inactiveSignal,
  onboardingSignal,
  recompute,
  snapshotOf,
  storeSignals,
} from "./AntiScraperService";
import { alertGuild } from "./alerts";
import { enabledAntiScraperGuilds } from "./settings";
import { SCRAPER_WEIGHTS } from "../../types/helpers/AntiScraperSchema";
import { notifyOwners } from "./notifications";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Members looked at per server and pass, so a big server never stalls the others. */
const INACTIVE_BATCH = 200;

/** Evidence records whose expiry is processed per pass. */
const EXPIRY_BATCH = 1000;

/** Accounts without any evidence left, and expired evidence, are deleted after this long. */
const RETENTION_DAYS = 90;

/** Activity rows are only needed until the member was checked. */
const ACTIVITY_CHECKED_DAYS = 30;
const ACTIVITY_MAX_DAYS = 60;

/** Evidence that expired after this moment still has to be taken off the scores. */
let expiryCursor = new Date(0);

async function alertFor(client: Client, guildId: string, account: AccountWithEvidence | null) {
  if (!account) return;
  await alertGuild(client, guildId, account.userId, {
    score: account.score,
    status: account.status,
    kinds: countingKinds(account),
  });
}

/**
 * Members who joined at least `inactive_after_days` ago and never wrote nor entered voice. They
 * are marked on their activity row; an account the database already holds gets the evidence at
 * once, any other gets it the day something stronger is seen (see `supportingSignals`).
 */
async function checkInactive(client: Client): Promise<void> {
  const guilds = await enabledAntiScraperGuilds();

  for (const [guildId, settings] of guilds) {
    if (!settings.share_to_global) continue;
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;

    const rows = await prisma.memberActivity.findMany({
      where: {
        guildId,
        checkedAt: null,
        joinedAt: { lt: new Date(Date.now() - settings.inactive_after_days * DAY_MS) },
      },
      orderBy: { joinedAt: "asc" },
      take: INACTIVE_BATCH,
    });
    if (rows.length === 0) continue;

    let onboarding: boolean | null = null;

    for (const row of rows) {
      const now = new Date();
      const where = { guildId_userId: { guildId, userId: row.userId } };

      if (row.firstMessageAt || row.firstVoiceAt) {
        await prisma.memberActivity.update({ where, data: { checkedAt: now } });
        continue;
      }

      const member =
        guild.members.cache.get(row.userId) ??
        (await guild.members.fetch(row.userId).catch(() => null));
      if (!member) {
        // Left the server: nothing to say about them here.
        await prisma.memberActivity.update({ where, data: { checkedAt: now } });
        continue;
      }

      if (onboarding === null) {
        onboarding = await guild
          .fetchOnboarding()
          .then((value) => value.enabled)
          .catch(() => false);
      }
      const skippedOnboarding = onboarding && !member.flags.has(GuildMemberFlags.StartedOnboarding);

      await prisma.memberActivity.update({
        where,
        data: { checkedAt: now, inactiveAt: now, noOnboardingAt: skippedOnboarding ? now : null },
      });

      const known = await prisma.scraperAccount.findUnique({
        where: { userId: row.userId },
        select: { userId: true },
      });
      if (!known) continue;

      const account = await storeSignals(snapshotOf(member.user), [
        inactiveSignal(row.userId, guildId),
        ...(skippedOnboarding ? [onboardingSignal(row.userId, guildId)] : []),
      ]);
      await alertFor(client, guildId, account);
    }
  }
}

/** Take expired evidence off the scores. */
async function recountExpired(): Promise<void> {
  const now = new Date();
  const expired = await prisma.scraperEvidence.findMany({
    where: { expiresAt: { gt: expiryCursor, lte: now } },
    select: { userId: true, expiresAt: true },
    orderBy: { expiresAt: "asc" },
    take: EXPIRY_BATCH,
  });

  for (const userId of new Set(expired.map((item) => item.userId))) {
    await recompute(userId);
  }

  expiryCursor =
    expired.length < EXPIRY_BATCH ? now : (expired[expired.length - 1].expiresAt ?? now);
}

/** Beacon hits are kept this long. */
const BEACON_HIT_DAYS = 180;

/**
 * Accounts of the database that share an avatar form a group (`avatar:<hash>`), so an administrator
 * sees them together. A batch group (`cohort:`) is not overwritten. Once one of them is confirmed, the
 * others get the shared-avatar evidence they would have got had they joined after it.
 */
async function groupByAvatar(): Promise<void> {
  const shared = await prisma.scraperAccount.groupBy({
    by: ["avatarHash"],
    where: { avatarHash: { not: null } },
    having: { userId: { _count: { gt: 1 } } },
  });

  for (const { avatarHash } of shared) {
    if (!avatarHash) continue;
    await prisma.scraperAccount.updateMany({
      where: {
        avatarHash,
        OR: [{ clusterId: null }, { clusterId: { startsWith: "avatar:" } }],
      },
      data: { clusterId: `avatar:${avatarHash}` },
    });

    const members = await prisma.scraperAccount.findMany({
      where: { avatarHash },
      select: { userId: true, username: true, status: true, accountCreatedAt: true },
    });
    const confirmed = members.find((member) => member.status === "confirmed");
    if (!confirmed) continue;

    for (const member of members) {
      if (member.status === "confirmed") continue;
      await storeSignals(
        {
          id: member.userId,
          username: member.username,
          avatar: avatarHash,
          flags: null,
          createdAt: member.accountCreatedAt,
          bot: false,
        },
        [
          {
            kind: "shared_avatar",
            weight: SCRAPER_WEIGHTS.shared_avatar,
            guildId: null,
            automatic: true,
            data: { match: confirmed.userId },
            dedupeKey: `shared_avatar:${member.userId}:${avatarHash}`,
          },
        ],
      );
    }
  }
}

/** Forget what no longer matters. */
async function cleanUp(): Promise<void> {
  const now = Date.now();
  const retention = new Date(now - RETENTION_DAYS * DAY_MS);

  await prisma.scraperAccount.deleteMany({
    where: {
      status: { in: ["suspected", "cleared"] },
      score: 0,
      lastSeenAt: { lt: retention },
      appeals: { none: { status: "pending" } },
    },
  });
  await prisma.scraperEvidence.deleteMany({ where: { expiresAt: { lt: retention } } });
  await prisma.scraperBeaconHit.deleteMany({
    where: { createdAt: { lt: new Date(now - BEACON_HIT_DAYS * DAY_MS) } },
  });
  await prisma.memberActivity.deleteMany({
    where: {
      OR: [
        { checkedAt: { lt: new Date(now - ACTIVITY_CHECKED_DAYS * DAY_MS) } },
        { joinedAt: { lt: new Date(now - ACTIVITY_MAX_DAYS * DAY_MS) } },
      ],
    },
  });
}

let running = false;
let passes = 0;

/** One pass of the background work. Overlapping passes are skipped. */
export async function runAntiScraperPass(client: Client): Promise<void> {
  if (running) return;
  running = true;
  passes += 1;

  try {
    await checkInactive(client).catch((error) =>
      console.error("[AntiScraper] Inactivity check failed:", error),
    );
    await notifyOwners(client).catch((error) =>
      console.error("[AntiScraper] Notifying the owners failed:", error),
    );
    await recountExpired().catch((error) =>
      console.error("[AntiScraper] Recounting expired evidence failed:", error),
    );
    // Clean-up is cheap but not urgent: once an hour.
    if (passes % 6 === 1) {
      await cleanUp().catch((error) => console.error("[AntiScraper] Clean-up failed:", error));
      await groupByAvatar().catch((error) =>
        console.error("[AntiScraper] Grouping by avatar failed:", error),
      );
    }
  } finally {
    running = false;
  }
}
