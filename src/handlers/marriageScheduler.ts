import type { Client } from "discord.js";
import { prisma } from "../database";
import {
  announceMarriage,
  isFreshMilestone,
  pendingMilestone,
  recordMilestone,
  togetherFor,
} from "../helpers/marriage";
import { t } from "../i18n/helpers";
import { normalizeMarriageSettings } from "../types/helpers/MarriageSchema";

/** Milestones are whole days, so once an hour is plenty. */
const TICK_MS = 60 * 60_000;
const FIRST_RUN_MS = 2 * 60_000;

/**
 * Congratulates couples on their milestones (a week, a month, 100 days, half a year, every
 * year). It only looks at servers that have marriages on and a channel for announcements.
 * A milestone is recorded in the database first (`recordMilestone`, one conditional UPDATE), so a
 * restart or two running checks never congratulate twice.
 */
module.exports = (client: Client) => {
  client.once("clientReady", () => {
    const run = () =>
      checkMilestones(client).catch((error) =>
        console.error("[Marriage] Failed to check the milestones:", error),
      );

    setTimeout(run, FIRST_RUN_MS).unref();
    setInterval(run, TICK_MS);
  });
};

async function checkMilestones(client: Client): Promise<void> {
  const guilds = await prisma.guild.findMany({
    where: { marriageSettings: { path: ["enabled"], equals: true } },
    select: { id: true, marriageSettings: true, language: true },
  });

  const now = new Date();

  for (const row of guilds) {
    const settings = normalizeMarriageSettings(row.marriageSettings);
    const guild = client.guilds.cache.get(row.id);
    if (!guild) continue;

    const marriages = await prisma.marriage.findMany({
      where: { guildId: row.id },
      include: { members: true },
    });

    for (const marriage of marriages) {
      const days = togetherFor(marriage.marriedAt, now).totalDays;
      const milestone = pendingMilestone(days, marriage.lastMilestone);
      if (milestone === null) continue;

      // Without a channel nothing is announced, but the milestone is still passed: turning the
      // announcements on later must not bring back every old anniversary.
      if (!(await recordMilestone(marriage.id, milestone))) continue;
      if (!settings.announce_channel || !isFreshMilestone(days, milestone)) continue;

      const ids = marriage.members.map((member) => member.userId);
      const [first, second = first] = ids;

      await announceMarriage(client, guild, settings, row.language, {
        title: t(client, row.language, "marriage.milestone.title"),
        description: t(
          client,
          row.language,
          "marriage.milestone.text",
          `<@${first}>`,
          `<@${second}>`,
          milestone,
        ),
        content: `<@${first}> <@${second}>`,
      });
    }
  }
}
