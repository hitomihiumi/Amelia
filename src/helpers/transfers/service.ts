import { prisma } from "../../database/prisma";
import {
  normalizeTransferSettings,
  type TransferSettings,
} from "../../types/helpers/TransferSchema";
import { creditWallet, debitWallet, ensureUserRow } from "../wallet";
import { checkTransfer, type TransferError } from "./rules";

/** The window the daily limit looks back over. */
export const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function readTransferSettings(guildId: string): Promise<TransferSettings> {
  const row = await prisma.guild.findUnique({
    where: { id: guildId },
    select: { transferSettings: true },
  });
  return normalizeTransferSettings(row?.transferSettings);
}

export async function writeTransferSettings(
  guildId: string,
  settings: TransferSettings,
): Promise<void> {
  await prisma.guild.upsert({
    where: { id: guildId },
    update: { transferSettings: settings as any },
    create: { id: guildId, transferSettings: settings as any },
  });
}

export type TransferResult =
  | { ok: true; amount: number; fee: number; received: number; balance: number }
  | { ok: false; error: TransferError | "insufficient" | "overflow"; limit?: number };

/**
 * Move money from one member's wallet to another's.
 *
 * Everything happens in one transaction. The sender is locked first (an advisory lock on their
 * name, so the daily limit cannot be passed by two transfers sent together), the wallet is
 * debited with a conditional `UPDATE` (it cannot go below zero) and the receiver is credited
 * with another (it cannot go past the column). Any refusal leaves both wallets untouched.
 */
export async function transferMoney(input: {
  guildId: string;
  senderId: string;
  targetId: string;
  targetIsBot: boolean;
  amount: number;
  settings: TransferSettings;
  now?: Date;
}): Promise<TransferResult> {
  const { guildId, senderId, targetId, amount, settings } = input;
  const now = input.now ?? new Date();

  return prisma
    .$transaction(async (tx): Promise<TransferResult> => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`transfer:${guildId}:${senderId}`}))`;

      const sent = await tx.transfer.aggregate({
        _sum: { amount: true },
        where: {
          guildId,
          fromId: senderId,
          createdAt: { gte: new Date(now.getTime() - DAILY_WINDOW_MS) },
        },
      });

      const check = checkTransfer({
        settings,
        amount,
        senderId,
        targetId,
        targetIsBot: input.targetIsBot,
        sentToday: sent._sum.amount ?? 0,
      });
      if (!check.ok) return { ok: false, error: check.error, limit: check.limit };

      await ensureUserRow(tx, guildId, senderId);
      if (!(await debitWallet(tx, guildId, senderId, amount))) {
        return { ok: false, error: "insufficient" };
      }
      if (!(await creditWallet(tx, guildId, targetId, check.received))) {
        // Roll the debit back: the receiver cannot hold that much.
        throw new TransferOverflow();
      }

      await tx.transfer.create({
        data: { guildId, fromId: senderId, toId: targetId, amount, fee: check.fee },
      });

      const row = await tx.user.findUnique({
        where: { userId_guildId: { userId: senderId, guildId } },
        select: { wallet: true },
      });

      return {
        ok: true,
        amount,
        fee: check.fee,
        received: check.received,
        balance: row?.wallet ?? 0,
      };
    })
    .catch((error) => {
      if (error instanceof TransferOverflow)
        return { ok: false, error: "overflow" } as TransferResult;
      throw error;
    });
}

class TransferOverflow extends Error {}

/** What a member has sent in the last 24 hours, for `/pay` to show what is left. */
export async function sentInLastDay(guildId: string, userId: string): Promise<number> {
  const sent = await prisma.transfer.aggregate({
    _sum: { amount: true },
    where: { guildId, fromId: userId, createdAt: { gte: new Date(Date.now() - DAILY_WINDOW_MS) } },
  });
  return sent._sum.amount ?? 0;
}
