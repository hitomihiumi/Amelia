import { randomBytes } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  type Client,
  type Guild as DiscordGuild,
  EmbedBuilder,
  type GuildMember,
  OverwriteType,
  PermissionsBitField,
} from "discord.js";
import { prisma } from "../../database";
import { t } from "../../i18n/helpers";
import {
  type HoneypotSettings,
  SCRAPER_WEIGHTS,
  scraperLevel,
} from "../../types/helpers/AntiScraperSchema";
import { Guild } from "../Guild";
import { isModerator } from "../moderation/checks";
import {
  type AccountWithEvidence,
  countingKinds,
  findAccount,
  snapshotOf,
  storeSignals,
} from "./AntiScraperService";
import { alertGuild } from "./alerts";
import { draftScore, profileSignals, type SignalDraft } from "./signals";
import {
  antiScraperSettings,
  cachedAntiScraperSettings,
  readAntiScraperSettings,
  writeAntiScraperSettings,
} from "./settings";

/** Custom id of the bait button (routed by `components/buttons/scraper_honeypot.ts`). */
export const HONEYPOT_BUTTON = "I_scraper:honeypot";
export const HONEYPOT_EMOJI = "🎉";

export type HoneypotAction = "reaction" | "button" | "message";

export type HoneypotSetupError = "disabled" | "permissions" | "exists";

/** Permissions the bot needs to make the trap and keep the bait clean. */
const BOT_PERMISSIONS = [
  PermissionsBitField.Flags.ManageChannels,
  PermissionsBitField.Flags.ManageRoles,
  PermissionsBitField.Flags.ManageMessages,
  PermissionsBitField.Flags.AddReactions,
  PermissionsBitField.Flags.EmbedLinks,
];

function beaconUrl(token: string): string | null {
  const base = process.env.DASHBOARD_URL;
  return base ? `${base.replace(/\/$/, "")}/c/${token}` : null;
}

/**
 * Make the trap: a channel at the bottom of the server with a bait that looks like a giveaway.
 * People are told in the topic and under the bait not to touch it; self-bots that join giveaways
 * on their own do not read. Members of `hideRoleId` (for example the role given after verification)
 * do not see the channel at all, which keeps real members out of it.
 */
export async function setupHoneypot(
  client: Client,
  guild: DiscordGuild,
  options: { name: string | null; hideRoleId: string | null; lang: string },
): Promise<{ ok: true; honeypot: HoneypotSettings } | { ok: false; error: HoneypotSetupError }> {
  const settings = await readAntiScraperSettings(guild.id);
  if (!settings.enabled) return { ok: false, error: "disabled" };
  if (settings.honeypot && guild.channels.cache.has(settings.honeypot.channel_id)) {
    return { ok: false, error: "exists" };
  }

  const me = guild.members.me;
  if (!me || !me.permissions.has(BOT_PERMISSIONS)) return { ok: false, error: "permissions" };

  const { lang } = options;
  const flags = PermissionsBitField.Flags;
  const channel = await guild.channels.create({
    name: options.name?.trim() || t(client, lang, "anti_scraper.honeypot.channel_name"),
    type: ChannelType.GuildText,
    topic: t(client, lang, "anti_scraper.honeypot.topic"),
    position: guild.channels.cache.size,
    permissionOverwrites: [
      {
        id: guild.roles.everyone.id,
        type: OverwriteType.Role,
        allow: [flags.ViewChannel, flags.ReadMessageHistory, flags.AddReactions],
        deny: [
          flags.SendMessages,
          flags.CreatePublicThreads,
          flags.CreatePrivateThreads,
          flags.SendMessagesInThreads,
        ],
      },
      ...(options.hideRoleId
        ? [{ id: options.hideRoleId, type: OverwriteType.Role, deny: [flags.ViewChannel] }]
        : []),
      {
        id: me.id,
        type: OverwriteType.Member,
        allow: [
          flags.ViewChannel,
          flags.SendMessages,
          flags.EmbedLinks,
          flags.AddReactions,
          flags.ManageMessages,
          flags.ReadMessageHistory,
        ],
      },
    ],
    reason: "Anti-scraper trap",
  });

  const token = process.env.DASHBOARD_URL ? randomBytes(12).toString("base64url") : null;
  const url = token ? beaconUrl(token) : null;

  const embed = new EmbedBuilder()
    .setColor(0xf47fff)
    .setTitle(t(client, lang, "anti_scraper.honeypot.bait_title"))
    .setDescription(
      [
        t(client, lang, "anti_scraper.honeypot.bait_text", HONEYPOT_EMOJI),
        url ? t(client, lang, "anti_scraper.honeypot.bait_rules", url) : null,
      ]
        .filter(Boolean)
        .join("\n\n"),
    )
    .setFooter({ text: t(client, lang, "anti_scraper.honeypot.bait_footer") });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(HONEYPOT_BUTTON)
      .setStyle(ButtonStyle.Primary)
      .setEmoji(HONEYPOT_EMOJI)
      .setLabel(t(client, lang, "anti_scraper.honeypot.button")),
  );

  const message = await channel.send({ embeds: [embed], components: [row] });
  await message.react(HONEYPOT_EMOJI).catch(() => null);

  if (token) {
    await prisma.scraperBeacon.create({
      data: { id: token, guildId: guild.id, channelId: channel.id },
    });
  }

  const honeypot: HoneypotSettings = {
    channel_id: channel.id,
    message_id: message.id,
    beacon: token,
    created_at: new Date().toISOString(),
  };
  await writeAntiScraperSettings(guild.id, { ...settings, honeypot });
  return { ok: true, honeypot };
}

/** Remove the trap channel. The beacon and its hits stay, for the record. */
export async function removeHoneypot(guild: DiscordGuild): Promise<boolean> {
  const settings = await readAntiScraperSettings(guild.id);
  if (!settings.honeypot) return false;

  const channel = guild.channels.cache.get(settings.honeypot.channel_id);
  await channel?.delete("Anti-scraper trap removed").catch(() => null);
  await writeAntiScraperSettings(guild.id, { ...settings, honeypot: null });
  return true;
}

/** The trap of a server, while the protection is on. */
export function honeypotOf(guildId: string): HoneypotSettings | null {
  return cachedAntiScraperSettings(guildId)?.honeypot ?? null;
}

/**
 * Someone touched the bait. Moderators testing the trap are ignored. The evidence is stored when the
 * server shares; either way the moderators are alerted (alert mode), whatever their threshold: a
 * trap is the strongest thing a single server can see.
 */
export async function handleHoneypotTrigger(
  client: Client,
  member: GuildMember,
  action: HoneypotAction,
): Promise<void> {
  if (member.user.bot) return;

  const settings = await antiScraperSettings(member.guild.id);
  if (!settings?.honeypot) return;
  if (await isModerator(new Guild(client, member.guild), member)) return;

  const signal: SignalDraft = {
    kind: "honeypot",
    weight: SCRAPER_WEIGHTS.honeypot,
    guildId: member.guild.id,
    automatic: true,
    data: { action },
    dedupeKey: `honeypot:${member.id}:${member.guild.id}`,
  };

  const now = new Date();
  const snapshot = snapshotOf(member.user);
  const signals = [signal, ...profileSignals(snapshot, now)];

  let account: AccountWithEvidence | null;
  if (settings.share_to_global) {
    account = await storeSignals(snapshot, signals);
  } else {
    account = await findAccount(member.id);
  }

  const view = account
    ? { score: account.score, status: account.status, kinds: countingKinds(account, now) }
    : {
        score: draftScore(signals, now),
        status: null,
        kinds: [...new Set(signals.map((item) => item.kind))],
      };
  // Without sharing the stored score does not hold the trap: count it in.
  if (account && !settings.share_to_global) {
    view.score += SCRAPER_WEIGHTS.honeypot;
    if (!view.kinds.includes("honeypot")) view.kinds.unshift("honeypot");
  }

  await alertGuild(client, member.guild.id, member.id, view, {
    force: true,
    tag: `honeypot:${scraperLevel(view.status, view.score)}`,
  });
}

/** The reply a person gets after pressing the bait button: the truth, in case they are a person. */
export function honeypotReply(client: Client, lang: string): string {
  return t(client, lang, "anti_scraper.honeypot.reply");
}
