import type { Prisma } from "@prisma/client";
import { newBalanceNumber } from "../database/DBUser";

/** A transaction client, or the plain client: both run the queries below. */
export type DbClient = Prisma.TransactionClient;

/** The column is a 32-bit integer; a balance can never grow past it. */
export const WALLET_MAX = 2_147_483_647;

/** Make sure the member has a row (a member who never used the economy has none yet). */
export async function ensureUserRow(db: DbClient, guildId: string, userId: string): Promise<void> {
  await db.user.upsert({
    where: { userId_guildId: { userId, guildId } },
    update: {},
    create: { userId, guildId, balanceNumber: newBalanceNumber(guildId, userId) },
  });
}

/**
 * Take `amount` from the wallet. One conditional `UPDATE`, so two payments sent at once cannot
 * spend the same coins. Returns `false` (and changes nothing) when the wallet holds less.
 */
export async function debitWallet(
  db: DbClient,
  guildId: string,
  userId: string,
  amount: number,
): Promise<boolean> {
  if (amount <= 0) return true;
  const { count } = await db.user.updateMany({
    where: { guildId, userId, wallet: { gte: amount } },
    data: { wallet: { decrement: amount } },
  });
  return count === 1;
}

/**
 * Put `amount` into the wallet, creating the row when needed. Returns `false` (and changes
 * nothing) when the balance would pass what the column can hold.
 */
export async function creditWallet(
  db: DbClient,
  guildId: string,
  userId: string,
  amount: number,
): Promise<boolean> {
  await ensureUserRow(db, guildId, userId);
  if (amount <= 0) return true;
  const { count } = await db.user.updateMany({
    where: { guildId, userId, wallet: { lte: WALLET_MAX - amount } },
    data: { wallet: { increment: amount } },
  });
  return count === 1;
}
