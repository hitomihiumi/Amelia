import type { Guild } from "discord.js";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "../../database/prisma";

/**
 * Who is on the server and who is not, kept as `User.leftAt`.
 *
 * Nothing a member earned is ever deleted. A member who left, was kicked or was banned keeps their row,
 * only `leftAt` is set so the boards and rankings skip them, and it is cleared when they come back.
 * The gateway events keep the flag current while the bot runs; `syncGuildMembers` compares the rows with
 * the real member list after a start, which catches whoever left while the bot was off.
 */
type Db = Pick<PrismaClient, "user">;

/** How many ids go into one UPDATE. */
const CHUNK = 1000;

export interface PresencePlan {
  /** In the database as present, not on the server any more. */
  leave: string[];
  /** In the database as gone, on the server again. */
  back: string[];
}

/** What has to change so that the rows match the members that are really there. Pure. */
export function planPresence(
  rows: ReadonlyArray<{ userId: string; leftAt: Date | null }>,
  present: ReadonlySet<string>,
): PresencePlan {
  const plan: PresencePlan = { leave: [], back: [] };
  for (const row of rows) {
    const here = present.has(row.userId);
    if (!here && row.leftAt === null) plan.leave.push(row.userId);
    else if (here && row.leftAt !== null) plan.back.push(row.userId);
  }
  return plan;
}

/**
 * Whether a fetched member list can be believed. A list that is much shorter than the member count
 * (a timeout, a partial answer) would mark half of the server as gone, so it is not applied.
 */
export function isCompleteMemberList(fetched: number, memberCount: number): boolean {
  if (fetched <= 0) return false;
  if (memberCount <= 0) return true;
  return fetched >= Math.floor(memberCount * 0.98);
}

/** The member left (or was kicked or banned). Returns whether a row changed. */
export async function markLeft(
  guildId: string,
  userId: string,
  db: Db = prisma,
  at: Date = new Date(),
): Promise<boolean> {
  const { count } = await db.user.updateMany({
    where: { guildId, userId, leftAt: null },
    data: { leftAt: at },
  });
  return count > 0;
}

/** The member is on the server (again). Returns whether a row changed. */
export async function markPresent(guildId: string, userId: string, db: Db = prisma): Promise<boolean> {
  const { count } = await db.user.updateMany({
    where: { guildId, userId, leftAt: { not: null } },
    data: { leftAt: null },
  });
  return count > 0;
}

async function inChunks(ids: string[], run: (chunk: string[]) => Promise<number>): Promise<number> {
  let total = 0;
  for (let i = 0; i < ids.length; i += CHUNK) total += await run(ids.slice(i, i + CHUNK));
  return total;
}

/** Brings the rows of a server in line with the ids of the members that are there. */
export async function reconcilePresence(
  guildId: string,
  present: ReadonlySet<string>,
  db: Db = prisma,
  at: Date = new Date(),
): Promise<{ left: number; back: number }> {
  const rows = await db.user.findMany({ where: { guildId }, select: { userId: true, leftAt: true } });
  const plan = planPresence(rows, present);

  const left = await inChunks(plan.leave, (userId) =>
    db.user
      .updateMany({ where: { guildId, leftAt: null, userId: { in: userId } }, data: { leftAt: at } })
      .then((r) => r.count),
  );
  const back = await inChunks(plan.back, (userId) =>
    db.user
      .updateMany({ where: { guildId, leftAt: { not: null }, userId: { in: userId } }, data: { leftAt: null } })
      .then((r) => r.count),
  );
  return { left, back };
}

export interface SyncResult {
  left: number;
  back: number;
  /** Why nothing was applied, when that is the case. */
  skipped?: "unavailable" | "incomplete";
}

/** Fetches the real member list of a server and applies it. Never throws on a short list: it skips. */
export async function syncGuildMembers(guild: Guild, db: Db = prisma): Promise<SyncResult> {
  if (!guild.available) return { left: 0, back: 0, skipped: "unavailable" };

  const members = await guild.members.fetch({ time: 180_000 });
  if (!isCompleteMemberList(members.size, guild.memberCount)) {
    return { left: 0, back: 0, skipped: "incomplete" };
  }
  return reconcilePresence(guild.id, new Set(members.keys()), db);
}
