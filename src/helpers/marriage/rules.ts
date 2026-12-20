/** Days together at which a marriage is congratulated: a week, a month, ... then every year. */
export const FIXED_MILESTONES = [7, 30, 100, 180, 365] as const;
const YEAR_DAYS = 365;

const DAY_MS = 86_400_000;

export interface Together {
  years: number;
  months: number;
  days: number;
  /** The whole days between the two moments. */
  totalDays: number;
}

/** `date` plus `months` whole months; a day that the target month lacks becomes its last day. */
function addMonths(date: Date, months: number): Date {
  const first = new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth() + months,
      1,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
    ),
  );
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  first.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return first;
}

/**
 * How long a marriage lasts: whole calendar years, months and days, plus the total in days.
 * Months are counted from the wedding day (31 January + 1 month is the end of February), so the
 * leftover days are never negative.
 */
export function togetherFor(from: Date, to: Date): Together {
  if (to.getTime() <= from.getTime()) return { years: 0, months: 0, days: 0, totalDays: 0 };

  const totalDays = Math.floor((to.getTime() - from.getTime()) / DAY_MS);

  let wholeMonths =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  while (wholeMonths > 0 && addMonths(from, wholeMonths).getTime() > to.getTime()) wholeMonths -= 1;

  const days = Math.floor((to.getTime() - addMonths(from, wholeMonths).getTime()) / DAY_MS);
  return { years: Math.floor(wholeMonths / 12), months: wholeMonths % 12, days, totalDays };
}

/** Every milestone up to `maxDays`, in order. */
export function milestonesUpTo(maxDays: number): number[] {
  const list: number[] = FIXED_MILESTONES.filter((days) => days <= maxDays);
  for (let days = 2 * YEAR_DAYS; days <= maxDays; days += YEAR_DAYS) list.push(days);
  return list;
}

/** The first milestone after `days` of marriage. */
export function nextMilestone(days: number): number {
  const fixed = FIXED_MILESTONES.find((milestone) => milestone > days);
  if (fixed) return fixed;
  return (Math.floor(days / YEAR_DAYS) + 1) * YEAR_DAYS;
}

/** The last milestone reached after `days` of marriage (`0` before the first one). */
export function previousMilestone(days: number): number {
  const list = milestonesUpTo(days);
  return list.length > 0 ? list[list.length - 1] : 0;
}

/** How far a couple is from one milestone to the next, from 0 to 1. */
export function milestoneProgress(days: number): number {
  const from = previousMilestone(days);
  const to = nextMilestone(days);
  return Math.min(1, Math.max(0, (days - from) / (to - from)));
}

/**
 * The milestone to announce now: the latest one reached that was not announced yet, or `null`.
 * Several reached at once (the bot was off for a while) collapse into the latest.
 */
export function pendingMilestone(totalDays: number, lastMilestone: number): number | null {
  const reached = milestonesUpTo(totalDays);
  const latest = reached[reached.length - 1];
  return latest !== undefined && latest > lastMilestone ? latest : null;
}

/** A milestone is worth announcing only while it is fresh; an old one is recorded silently. */
export function isFreshMilestone(totalDays: number, milestone: number, graceDays = 1): boolean {
  return totalDays - milestone <= graceDays;
}

export type ProposalError = "self" | "bot" | "proposer_married" | "target_married";

/** What can be refused about a proposal before anything is written. */
export function checkProposal(input: {
  proposerId: string;
  targetId: string;
  targetIsBot: boolean;
  proposerMarried: boolean;
  targetMarried: boolean;
}): ProposalError | null {
  if (input.proposerId === input.targetId) return "self";
  if (input.targetIsBot) return "bot";
  if (input.proposerMarried) return "proposer_married";
  if (input.targetMarried) return "target_married";
  return null;
}
