import type { BossFight } from "@prisma/client";
import {
  type Client,
  type Guild as DiscordGuild,
  type Message,
  type TextBasedChannel,
} from "discord.js";
import { prisma } from "../../database/prisma";
import { t } from "../../i18n/helpers";
import { Guild } from "../Guild";
import { currencyEmoji } from "../money";
import { normalizeRpgSettings } from "../../types/helpers/RpgSchema";
import { countActive } from "./activity";
import { fightMessage, resultEmbed, tierOf } from "./panel";
import { BOSS, scheduleSlot } from "./rules";
import {
  type BossChoice,
  chooseBoss,
  claimScheduleSlot,
  createFight,
  deleteRoleGrant,
  dueRoleGrants,
  expireDueFights,
  getActiveFight,
  participants,
  payoutFight,
  readBossSettings,
  setFightMessage,
  stopFight,
  topDamage,
  unpaidFights,
} from "./service";
import {
  clearFeed,
  flushBossDamage,
  markDirty,
  recentFeed,
  reloadBossGuilds,
  setCachedFight,
  takeDirty,
} from "./tracker";

/** Whether the boss may run on a server: it needs its own switch and the one of the RPG. */
export async function bossEnabled(guildId: string) {
  const row = await prisma.guild.findUnique({
    where: { id: guildId },
    select: { bossSettings: true, rpgSettings: true, language: true },
  });
  const settings = await readBossSettings(guildId);
  return {
    settings,
    on: settings.enabled && normalizeRpgSettings(row?.rpgSettings).enabled,
    rpgOn: normalizeRpgSettings(row?.rpgSettings).enabled,
    lang: row?.language ?? "en",
  };
}

function textChannel(
  guild: DiscordGuild,
  channelId: string | null,
): (TextBasedChannel & { send: Function }) | null {
  if (!channelId) return null;
  const channel = guild.channels.cache.get(channelId);
  if (!channel || !channel.isTextBased() || !("send" in channel)) return null;
  return channel as any;
}

async function namesOf(
  client: Client,
  guild: DiscordGuild,
  ids: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (const id of ids) {
    const member = guild.members.cache.get(id) ?? (await guild.members.fetch(id).catch(() => null));
    if (member) {
      names.set(id, member.displayName);
      continue;
    }
    const user = await client.users.fetch(id).catch(() => null);
    names.set(id, user ? user.globalName || user.username : id);
  }
  return names;
}

async function customImage(fight: BossFight): Promise<Buffer | null> {
  if (!fight.bossKey.startsWith("def:")) return null;
  const row = await prisma.bossDef
    .findUnique({ where: { id: fight.bossKey.slice(4) }, select: { image: true } })
    .catch(() => null);
  return row?.image ? Buffer.from(row.image) : null;
}

/** The payload of the message of a fight, as it is now. */
async function payloadFor(client: Client, guild: DiscordGuild, lang: string, fight: BossFight) {
  const top = await topDamage(fight.id, BOSS.topSize);
  const names = await namesOf(
    client,
    guild,
    top.slice(0, 3).map((row) => row.userId),
  );
  return fightMessage(client, lang, {
    fight,
    top: top.map((row) => ({ userId: row.userId, damage: row.damage })),
    names,
    participants: await participants(fight.id),
    feed: recentFeed(fight.guildId, BOSS.feedSize),
    emoji: await currencyEmoji(client, new Guild(client, guild)),
    image: await customImage(fight),
  });
}

async function fetchBossMessage(guild: DiscordGuild, fight: BossFight): Promise<Message | null> {
  const channel = textChannel(guild, fight.channelId);
  if (!channel || !fight.messageId) return null;
  return (await (channel as any).messages.fetch(fight.messageId).catch(() => null)) ?? null;
}

const lastEdit = new Map<string, number>();

/** Redraw the message of a fight. A message that is gone is forgotten; the fight goes on. */
export async function refreshBossMessage(client: Client, fightId: string): Promise<void> {
  const fight = await prisma.bossFight.findUnique({ where: { id: fightId } });
  if (!fight) return;
  const guild = client.guilds.cache.get(fight.guildId);
  if (!guild) return;

  lastEdit.set(fight.guildId, Date.now());
  const message = await fetchBossMessage(guild, fight);
  if (!message) {
    if (fight.messageId)
      await prisma.bossFight.update({ where: { id: fight.id }, data: { messageId: null } });
    return;
  }
  const { lang } = await bossEnabled(fight.guildId);
  try {
    await message.edit(await payloadFor(client, guild, lang, fight));
  } catch (error) {
    // A rate limit or a missing right: the next tick tries again.
    console.error("[Boss] Could not edit the message:", error);
  }
}

export type SpawnError = "disabled" | "no_boss" | "no_channel" | "active";

/** Send a boss. Used by `/boss spawn` and by the schedule. */
export async function spawnBoss(
  client: Client,
  guildId: string,
  options: {
    channelId?: string | null;
    wanted?: { builtin?: string | null; custom?: string | null };
    choice?: BossChoice;
  },
): Promise<{ ok: true; fight: BossFight } | { ok: false; error: SpawnError }> {
  const { settings, on, lang } = await bossEnabled(guildId);
  if (!on) return { ok: false, error: "disabled" };

  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { ok: false, error: "no_channel" };
  const channel = textChannel(guild, options.channelId ?? settings.announce_channel);
  if (!channel) return { ok: false, error: "no_channel" };

  if (await getActiveFight(guildId)) return { ok: false, error: "active" };
  const choice = options.choice ?? (await chooseBoss(guildId, settings, options.wanted));
  if (!choice) return { ok: false, error: "no_boss" };

  const name = choice.customName ?? t(client, lang, `boss.builtin.${choice.key}` as any);
  const created = await createFight({
    guildId,
    choice,
    name,
    active: (await countActive(guildId)) ?? BOSS.defaultActive,
    durationHours: settings.duration_hours,
    channelId: channel.id,
  });
  if (!created.ok) return created;

  clearFeed(guildId);
  setCachedFight(
    guildId,
    {
      id: created.fight.id,
      maxHp: created.fight.maxHp,
      endsAt: created.fight.endsAt.getTime(),
      channelId: channel.id,
    },
    settings,
  );

  try {
    const ping = settings.ping_role ? `<@&${settings.ping_role}> ` : "";
    const message = (await channel.send({
      content: `${ping}${t(client, lang, "boss.embed.appeared", created.fight.name)}`,
      allowedMentions: settings.ping_role ? { roles: [settings.ping_role] } : { parse: [] },
      ...(await payloadFor(client, guild, lang, created.fight)),
    })) as Message;
    await setFightMessage(created.fight.id, channel.id, message.id);
  } catch (error) {
    console.error("[Boss] Could not send the boss:", error);
    await stopFight(guildId);
    setCachedFight(guildId, null);
    return { ok: false, error: "no_channel" };
  }

  lastEdit.set(guildId, Date.now());
  return { ok: true, fight: created.fight };
}

/**
 * Round off a fight that has ended: pay it (once: `payoutFight` refuses a second time), redraw
 * its message in its final state, announce the result and give the role. Safe to call again.
 */
export async function concludeFight(client: Client, fightId: string): Promise<void> {
  const fight = await prisma.bossFight.findUnique({ where: { id: fightId } });
  if (!fight || fight.status === "active") return;

  const { settings, lang } = await bossEnabled(fight.guildId);
  setCachedFight(fight.guildId, null);
  clearFeed(fight.guildId);
  const guild = client.guilds.cache.get(fight.guildId);

  if (fight.status === "stopped") {
    if (guild) await refreshBossMessageFinal(client, guild, lang, fight);
    return;
  }

  const result = await payoutFight(fightId, settings);
  if (!result.ok) return;
  if (!guild) return;

  await refreshBossMessageFinal(client, guild, lang, result.fight);

  const channel =
    textChannel(guild, fight.channelId) ?? textChannel(guild, settings.announce_channel);
  const emoji = await currencyEmoji(client, new Guild(client, guild));

  let roleText: string | null = null;
  if (result.roleUserId && settings.role_id) {
    const role = guild.roles.cache.get(settings.role_id);
    const member = role ? await guild.members.fetch(result.roleUserId).catch(() => null) : null;
    if (role && member) {
      try {
        await member.roles.add(role);
        roleText = t(
          client,
          lang,
          "boss.result.role_text",
          `<@${result.roleUserId}>`,
          `<@&${role.id}>`,
          settings.role_days,
        );
      } catch (error) {
        console.error("[Boss] Could not give the role:", error);
      }
    }
  }

  if (!channel) return;
  const won = result.outcome === "won";
  try {
    await channel.send({
      content: won && settings.ping_role ? `<@&${settings.ping_role}>` : undefined,
      embeds: [
        resultEmbed(client, lang, result.fight, result.rewards, {
          emoji,
          paid: result.paid,
          roleText,
        }),
      ],
      allowedMentions: { roles: won && settings.ping_role ? [settings.ping_role] : [], parse: [] },
    });
  } catch (error) {
    console.error("[Boss] Could not announce the result:", error);
  }
}

async function refreshBossMessageFinal(
  client: Client,
  guild: DiscordGuild,
  lang: string,
  fight: BossFight,
) {
  const message = await fetchBossMessage(guild, fight);
  if (!message) return;
  try {
    await message.edit(await payloadFor(client, guild, lang, fight));
  } catch (error) {
    console.error("[Boss] Could not edit the final message:", error);
  }
}

/** The message of a fight as `/boss status` shows it. */
export async function statusPayload(
  client: Client,
  guild: DiscordGuild,
  lang: string,
  fight: BossFight,
) {
  return payloadFor(client, guild, lang, fight);
}

/** End the fight of a server by hand. */
export async function stopBoss(client: Client, guildId: string): Promise<BossFight | null> {
  const fight = await stopFight(guildId);
  if (fight) await concludeFight(client, fight.id);
  return fight;
}

/** Write the damage, finish what it brought down and redraw the messages that are due. */
export async function pump(client: Client): Promise<void> {
  const finished = await flushBossDamage();
  for (const { fightId } of finished) {
    await concludeFight(client, fightId).catch((error) =>
      console.error("[Boss] Could not conclude:", error),
    );
  }

  for (const guildId of takeDirty()) {
    const fight = await getActiveFight(guildId);
    if (!fight) continue;
    const { settings } = await bossEnabled(guildId);
    if (Date.now() - (lastEdit.get(guildId) ?? 0) < settings.update_interval_s * 1000) {
      markDirty(guildId); // not yet: the next pump tries again, the hits do not pile up
      continue;
    }
    await refreshBossMessage(client, fight.id);
  }
}

/** Once a minute: fights that ran out of time, unpaid ones, the schedule and roles to take back. */
export async function tick(client: Client): Promise<void> {
  for (const { id } of await expireDueFights()) {
    await concludeFight(client, id).catch((error) =>
      console.error("[Boss] Could not conclude:", error),
    );
  }
  for (const fight of await unpaidFights()) {
    await concludeFight(client, fight.id).catch((error) =>
      console.error("[Boss] Could not conclude:", error),
    );
  }

  const rows = await prisma.guild.findMany({
    where: {
      AND: [
        { bossSettings: { path: ["enabled"], equals: true } },
        { rpgSettings: { path: ["enabled"], equals: true } },
      ],
    },
    select: { id: true },
  });
  for (const row of rows) {
    if (!client.guilds.cache.has(row.id)) continue;
    const settings = await readBossSettings(row.id);
    const slot = scheduleSlot(Date.now(), settings);
    if (!slot || !settings.announce_channel) continue;
    // One caller takes the slot; a boss that is still alive simply skips it.
    if (!(await claimScheduleSlot(row.id, slot))) continue;
    const result = await spawnBoss(client, row.id, {}).catch((error) => {
      console.error("[Boss] Could not spawn on schedule:", error);
      return null;
    });
    if (result && !result.ok && result.error !== "active") {
      console.error(`[Boss] Scheduled boss of ${row.id} was not sent: ${result.error}`);
    }
  }

  for (const grant of await dueRoleGrants()) {
    const guild = client.guilds.cache.get(grant.guildId);
    if (!guild) {
      await deleteRoleGrant(grant.id);
      continue;
    }
    const member = await guild.members.fetch(grant.userId).catch(() => null);
    if (!member) {
      await deleteRoleGrant(grant.id); // gone from the server: nothing to take back
      continue;
    }
    try {
      if (guild.roles.cache.has(grant.roleId)) await member.roles.remove(grant.roleId);
      await deleteRoleGrant(grant.id);
    } catch (error) {
      console.error("[Boss] Could not take the role back, will retry:", error);
    }
  }
}

export { reloadBossGuilds, tierOf };
