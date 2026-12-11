import type { Quest } from "@prisma/client";
import { prisma } from "../../database/prisma";
import type { Prisma } from "@prisma/client";
import { normalizeTransferSettings } from "../../types/helpers/TransferSchema";
import {
  normalizeQuestSettings,
  type QuestSettings,
  type QuestType,
} from "../../types/helpers/QuestSchema";
import { creditWallet } from "../wallet";
import {
  availableQuestTypes,
  dayKey,
  drawQuests,
  nextResetMs,
  streakBefore,
  streakBonusFor,
  type QuestFeatures,
} from "./rules";

/** The settings of a server together with what else it has switched on. */
export interface QuestGuildInfo {
  settings: QuestSettings;
  features: QuestFeatures;
}

/** The columns `readQuestInfo` and the tracker's cache need. */
export const QUEST_GUILD_SELECT = {
  id: true,
  questSettings: true,
  transferSettings: true,
  levelsEnabled: true,
  workEnabled: true,
  timelyEnabled: true,
  dailyEnabled: true,
  weeklyEnabled: true,
} as const;

export function questInfoFromRow(row: {
  questSettings: unknown;
  transferSettings: unknown;
  levelsEnabled: boolean;
  workEnabled: boolean;
  timelyEnabled: boolean;
  dailyEnabled: boolean;
  weeklyEnabled: boolean;
}): QuestGuildInfo {
  return {
    settings: normalizeQuestSettings(row.questSettings),
    features: {
      levels: row.levelsEnabled,
      work: row.workEnabled,
      claim: row.timelyEnabled || row.dailyEnabled || row.weeklyEnabled,
      transfers: normalizeTransferSettings(row.transferSettings).enabled,
    },
  };
}

export async function readQuestInfo(guildId: string): Promise<QuestGuildInfo> {
  const row = await prisma.guild.findUnique({ where: { id: guildId }, select: QUEST_GUILD_SELECT });
  return questInfoFromRow(
    row ?? {
      questSettings: {},
      transferSettings: {},
      levelsEnabled: false,
      workEnabled: false,
      timelyEnabled: false,
      dailyEnabled: false,
      weeklyEnabled: false,
    },
  );
}

export async function writeQuestSettings(guildId: string, settings: QuestSettings): Promise<void> {
  await prisma.guild.upsert({
    where: { id: guildId },
    update: { questSettings: settings as any },
    create: { id: guildId, questSettings: settings as any },
  });
}

/**
 * Create the quests of a member's current day if they are not there yet and say which day it is.
 * The quests come from a seed, so two calls at once make the same rows and `skipDuplicates`
 * keeps the second one from failing.
 */
export async function ensureQuestDay(
  guildId: string,
  userId: string,
  info: QuestGuildInfo,
  now = Date.now(),
): Promise<string> {
  const { settings, features } = info;
  const day = dayKey(now, settings.utc_offset);
  const drawn = drawQuests(
    `${guildId}:${userId}:${day}`,
    availableQuestTypes(settings, features),
    settings,
  );
  if (drawn.length === 0) return day;

  await prisma.$transaction([
    prisma.questDay.createMany({
      data: [{ guildId, userId, day, bonus: settings.bonus }],
      skipDuplicates: true,
    }),
    prisma.quest.createMany({
      data: drawn.map((quest) => ({ guildId, userId, day, ...quest })),
      skipDuplicates: true,
    }),
  ]);
  return day;
}

type Db = Pick<typeof prisma, "questDay">;

/** Days in a row that ended on the day before `today` with the bonus of the whole day paid out. */
export async function getStreak(
  db: Db | Prisma.TransactionClient,
  guildId: string,
  userId: string,
  today: string,
): Promise<number> {
  const rows = await db.questDay.findMany({
    where: { guildId, userId, bonusClaimedAt: { not: null }, day: { lt: today } },
    orderBy: { day: "desc" },
    take: 366,
    select: { day: true },
  });
  return streakBefore(
    rows.map((row) => row.day),
    today,
  );
}

export interface QuestDayView {
  day: string;
  quests: Quest[];
  bonus: number;
  bonusClaimed: boolean;
  /** Days in a row before today on which the whole day was finished. */
  streak: number;
  /** When the next quests appear, in milliseconds. */
  resetsAt: number;
}

/** The quests of today, created on the first look. */
export async function getQuestDay(
  guildId: string,
  userId: string,
  info: QuestGuildInfo,
  now = Date.now(),
): Promise<QuestDayView> {
  const day = await ensureQuestDay(guildId, userId, info, now);
  const [quests, questDay, streak] = await Promise.all([
    prisma.quest.findMany({ where: { guildId, userId, day }, orderBy: { slot: "asc" } }),
    prisma.questDay.findUnique({ where: { guildId_userId_day: { guildId, userId, day } } }),
    getStreak(prisma, guildId, userId, day),
  ]);

  return {
    day,
    quests,
    bonus: questDay?.bonus ?? info.settings.bonus,
    bonusClaimed: questDay?.bonusClaimedAt != null,
    streak,
    resetsAt: nextResetMs(now, info.settings.utc_offset),
  };
}

/** Count progress for the quests of a type, never past the target. One statement, no race. */
export async function addQuestProgress(
  guildId: string,
  userId: string,
  day: string,
  type: QuestType,
  amount: number,
): Promise<void> {
  if (amount <= 0) return;
  await prisma.$executeRaw`
    UPDATE "Quest"
    SET "progress" = LEAST("target", "progress" + ${amount}::integer)
    WHERE "guildId" = ${guildId} AND "userId" = ${userId} AND "day" = ${day}
      AND "type" = ${type} AND "progress" < "target"`;
}

export type ClaimResult =
  | {
      ok: true;
      claimed: number;
      reward: number;
      bonus: number;
      streak: number;
      streakBonus: number;
    }
  | { ok: false; error: "nothing" | "overflow" };

class ClaimOverflow extends Error {}

/**
 * Pay out every finished quest of today and, when that was the last one, the bonus for the whole
 * day. Marking a quest claimed and paying for it are one transaction, and the marking is a
 * conditional `UPDATE ... RETURNING`: pressing the button twice at once pays once.
 */
export async function claimQuests(
  guildId: string,
  userId: string,
  info: QuestGuildInfo,
  now = Date.now(),
): Promise<ClaimResult> {
  const day = dayKey(now, info.settings.utc_offset);

  return prisma
    .$transaction(async (tx): Promise<ClaimResult> => {
      const rows = await tx.$queryRaw<{ reward: number }[]>`
        UPDATE "Quest"
        SET "claimedAt" = now()
        WHERE "guildId" = ${guildId} AND "userId" = ${userId} AND "day" = ${day}
          AND "claimedAt" IS NULL AND "progress" >= "target"
        RETURNING "reward"`;

      const total = await tx.quest.count({ where: { guildId, userId, day } });
      const open = await tx.quest.count({ where: { guildId, userId, day, claimedAt: null } });

      let bonus = 0;
      let streak = 0;
      let streakBonus = 0;
      if (total > 0 && open === 0) {
        const bonusRows = await tx.$queryRaw<{ bonus: number }[]>`
          UPDATE "QuestDay"
          SET "bonusClaimedAt" = now()
          WHERE "guildId" = ${guildId} AND "userId" = ${userId} AND "day" = ${day}
            AND "bonusClaimedAt" IS NULL
          RETURNING "bonus"`;
        bonus = bonusRows[0]?.bonus ?? 0;
        if (bonusRows.length > 0) {
          streak = await getStreak(tx, guildId, userId, day);
          streakBonus = streakBonusFor(bonus, streak, info.settings);
        }
      }

      const reward = rows.reduce((sum, row) => sum + row.reward, 0);
      if (rows.length === 0 && bonus === 0) return { ok: false, error: "nothing" };

      const payout = reward + bonus + streakBonus;
      if (payout > 0 && !(await creditWallet(tx, guildId, userId, payout))) {
        throw new ClaimOverflow();
      }
      return { ok: true, claimed: rows.length, reward, bonus, streak, streakBonus };
    })
    .catch((error) => {
      if (error instanceof ClaimOverflow) return { ok: false, error: "overflow" } as ClaimResult;
      throw error;
    });
}
