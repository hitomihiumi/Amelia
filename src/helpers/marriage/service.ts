import { Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma";
import {
  normalizeMarriageSettings,
  type MarriageSettings,
} from "../../types/helpers/MarriageSchema";
import { debitWallet, ensureUserRow } from "../wallet";

export async function readMarriageSettings(guildId: string): Promise<MarriageSettings> {
  const row = await prisma.guild.findUnique({
    where: { id: guildId },
    select: { marriageSettings: true },
  });
  return normalizeMarriageSettings(row?.marriageSettings);
}

export async function writeMarriageSettings(
  guildId: string,
  settings: MarriageSettings,
): Promise<void> {
  await prisma.guild.upsert({
    where: { id: guildId },
    update: { marriageSettings: settings as any },
    create: { id: guildId, marriageSettings: settings as any },
  });
}

export interface MarriageInfo {
  id: string;
  marriedAt: Date;
  lastMilestone: number;
  /** Both spouses, in no particular order. */
  userIds: string[];
}

/** The marriage a member is in on a server, or `null`. */
export async function findMarriage(guildId: string, userId: string): Promise<MarriageInfo | null> {
  const member = await prisma.marriageMember.findUnique({
    where: { guildId_userId: { guildId, userId } },
    include: { marriage: { include: { members: true } } },
  });
  if (!member) return null;
  return toInfo(member.marriage);
}

function toInfo(marriage: {
  id: string;
  marriedAt: Date;
  lastMilestone: number;
  members: { userId: string }[];
}): MarriageInfo {
  return {
    id: marriage.id,
    marriedAt: marriage.marriedAt,
    lastMilestone: marriage.lastMilestone,
    userIds: marriage.members.map((member) => member.userId),
  };
}

/** The other spouse. */
export function partnerOf(marriage: MarriageInfo, userId: string): string | null {
  return marriage.userIds.find((id) => id !== userId) ?? null;
}

export type MarryResult =
  | { ok: true; marriage: MarriageInfo }
  | { ok: false; error: "proposer_married" | "target_married" | "insufficient" };

class AlreadyMarried extends Error {}
class NotEnough extends Error {}

/**
 * Marry two members. The price is taken from the one who proposed in the same transaction as the
 * marriage is written, and a member can only be in one marriage per server because
 * `MarriageMember` is unique on (server, member): a second wedding at the same time fails on the
 * database, not on a check that two requests could both pass.
 */
export async function createMarriage(input: {
  guildId: string;
  proposerId: string;
  targetId: string;
  cost: number;
}): Promise<MarryResult> {
  const { guildId, proposerId, targetId, cost } = input;

  try {
    const marriage = await prisma.$transaction(async (tx) => {
      await ensureUserRow(tx, guildId, proposerId);
      if (!(await debitWallet(tx, guildId, proposerId, cost))) throw new NotEnough();

      return tx.marriage.create({
        data: {
          guildId,
          members: {
            create: [
              { guildId, userId: proposerId },
              { guildId, userId: targetId },
            ],
          },
        },
        include: { members: true },
      });
    });
    return { ok: true, marriage: toInfo(marriage) };
  } catch (error) {
    if (error instanceof NotEnough) return { ok: false, error: "insufficient" };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const married = await prisma.marriageMember.findMany({
        where: { guildId, userId: { in: [proposerId, targetId] } },
        select: { userId: true },
      });
      const proposerMarried = married.some((member) => member.userId === proposerId);
      return { ok: false, error: proposerMarried ? "proposer_married" : "target_married" };
    }
    throw error;
  }
}

export type DivorceResult =
  | { ok: true; marriage: MarriageInfo }
  | { ok: false; error: "not_married" | "insufficient" };

/** End the marriage of a member; the fee is paid by the one who files, in the same transaction. */
export async function divorce(input: {
  guildId: string;
  userId: string;
  cost: number;
}): Promise<DivorceResult> {
  const { guildId, userId, cost } = input;

  try {
    return await prisma.$transaction(async (tx): Promise<DivorceResult> => {
      const member = await tx.marriageMember.findUnique({
        where: { guildId_userId: { guildId, userId } },
        include: { marriage: { include: { members: true } } },
      });
      if (!member) return { ok: false, error: "not_married" };

      if (!(await debitWallet(tx, guildId, userId, cost))) throw new NotEnough();

      const { count } = await tx.marriage.deleteMany({ where: { id: member.marriageId } });
      // Someone else ended it between the read and the delete.
      if (count === 0) return { ok: false, error: "not_married" };
      return { ok: true, marriage: toInfo(member.marriage) };
    });
  } catch (error) {
    if (error instanceof NotEnough) return { ok: false, error: "insufficient" };
    throw error;
  }
}

/** End the marriage of a member who left the server; there is no fee. */
export async function endMarriageOfLeaver(
  guildId: string,
  userId: string,
): Promise<MarriageInfo | null> {
  const marriage = await findMarriage(guildId, userId);
  if (!marriage) return null;
  const { count } = await prisma.marriage.deleteMany({ where: { id: marriage.id } });
  return count > 0 ? marriage : null;
}

/** Remember that a milestone was announced. `false` when another run got there first. */
export async function recordMilestone(marriageId: string, milestone: number): Promise<boolean> {
  const { count } = await prisma.marriage.updateMany({
    where: { id: marriageId, lastMilestone: { lt: milestone } },
    data: { lastMilestone: milestone },
  });
  return count === 1;
}
