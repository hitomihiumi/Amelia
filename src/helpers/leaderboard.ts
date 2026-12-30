import { prisma } from "../database/prisma";

export type LeaderboardSort = "level" | "voice" | "coins";

export interface LeaderboardEntry {
  userId: string;
  level: number;
  xp: number;
  totalXp: number;
  voiceTime: number;
  wallet: number;
  bank: number;
}

/**
 * One page of the server leaderboard. Members who left the server keep their data, but they are
 * neither listed nor counted (`User.leftAt` is set for them).
 */
export async function leaderboardPage(
  guildId: string,
  sortBy: LeaderboardSort,
  page: number,
  limit: number,
  db: Pick<typeof prisma, "user"> = prisma,
): Promise<{ results: LeaderboardEntry[]; total: number }> {
  const where = { guildId, leftAt: null };
  const total = await db.user.count({ where });

  const select = {
    userId: true,
    level: true,
    xp: true,
    totalXp: true,
    voiceTime: true,
    wallet: true,
    bank: true,
  };

  if (sortBy === "coins") {
    // The coins board sorts by wallet + bank, which is not a single column —
    // fetch the guild and rank in memory. Guilds hold hundreds, not millions.
    const rows = await db.user.findMany({ where, select });
    const results = rows
      .sort((a, b) => b.wallet + b.bank - (a.wallet + a.bank))
      .slice(page * limit, page * limit + limit);
    return { results, total };
  }

  const orderBy =
    sortBy === "voice" ? { voiceTime: "desc" as const } : { totalXp: "desc" as const };

  const results = await db.user.findMany({
    where,
    select,
    orderBy,
    skip: page * limit,
    take: limit,
  });

  return { results, total };
}
