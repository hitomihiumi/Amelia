import {
  APIEmbed,
  Client,
  Guild as DiscordGuild,
  GuildAuditLogsEntry,
  AuditLogEvent,
  PartialUser,
  PermissionsBitField,
  User,
  WebhookClient,
} from "discord.js";
import { prisma } from "../../database";
import { Guild } from "../Guild";
import { findGuildChannel } from "../guildChannel";
import {
  AuditEventKey,
  AuditSettings,
  resolveAuditChannel,
  resolveAuditEvent,
} from "../../types/helpers";
import { t } from "../../i18n/helpers";
import type { TranslationKey, TranslationSchema } from "../../types/i18n/TranslationSchema";
import { AuditEmbedInput, AuditField, buildAuditEmbed } from "./embed";

/** Webhook clients live as long as the process; one per channel. */
const webhookCache = new Map<string, WebhookClient>();

/** Serializes sends per channel so bursts of events do not hit the rate limit. */
const channelQueue = new Map<string, Promise<unknown>>();

/**
 * Reasons for deletions the bot itself performed, so `messageDelete` can say
 * "Auto moderation: Links" instead of leaving the field empty.
 */
const deletionReasons = new Map<string, { reason: string; expires: number }>();
const DELETION_REASON_TTL = 15_000;

/** What `ignore_channels`, `ignore_roles` and `ignore_bots` are matched against. */
export interface AuditFilter {
  /** Channel the event happened in — checked against the ignore list. */
  sourceChannelId?: string | null;
  /** Subject of the event — checked against the ignored roles and bots. */
  subject?: { bot?: boolean; roleIds?: string[] } | null;
}

/** An entry without its title, which follows from the event. */
export type AuditPayload = Omit<AuditEmbedInput, "title"> & AuditFilter;

export type AuditFieldKey = keyof TranslationSchema["audit"]["fields"];

export type AuditFooterKey = keyof TranslationSchema["audit"]["footer"];

/** Translation helpers bound to the language of the server. */
export interface AuditWords {
  t(key: TranslationKey, ...args: any[]): string;
  /** A field named after `audit.fields.<key>`; inline unless said otherwise. */
  field(key: AuditFieldKey, value: string | null | undefined, inline?: boolean): AuditField;
  /** The ids an entry is about, for its footer. */
  ids(ids: Partial<Record<AuditFooterKey, string>>): string;
}

/**
 * Audit log writer.
 *
 * Entries are delivered through channel webhooks: they are cheap, keep the log
 * visually separate from the bot's own messages and survive restarts because the
 * credentials are stored in `GuildWebhook`.
 */
export class AuditLogger {
  public client: Client;
  public discordGuild: DiscordGuild;
  public guild: Guild;

  constructor(client: Client, discordGuild: DiscordGuild) {
    this.client = client;
    this.discordGuild = discordGuild;
    this.guild = new Guild(client, discordGuild);
  }

  /** Remember why the bot deleted a message (auto moderation, purge). */
  public static markDeletion(messageId: string, reason: string): void {
    deletionReasons.set(messageId, { reason, expires: Date.now() + DELETION_REASON_TTL });

    // Opportunistic cleanup keeps the map from growing on busy servers.
    for (const [id, entry] of deletionReasons) {
      if (entry.expires < Date.now()) deletionReasons.delete(id);
    }
  }

  /** Consume the stored reason for a deletion, if there is one. */
  public static takeDeletionReason(messageId: string): string | null {
    const entry = deletionReasons.get(messageId);
    if (!entry) return null;

    deletionReasons.delete(messageId);
    return entry.expires >= Date.now() ? entry.reason : null;
  }

  /** One logger serves one event, so both are read from the database once. */
  private cachedSettings?: Promise<AuditSettings>;
  private cachedLanguage?: Promise<string>;

  public settings(): Promise<AuditSettings> {
    this.cachedSettings ??= this.guild.get("audit") as Promise<AuditSettings>;
    return this.cachedSettings;
  }

  public language(): Promise<string> {
    this.cachedLanguage ??= this.guild.get("settings.language") as Promise<string>;
    return this.cachedLanguage;
  }

  public async words(): Promise<AuditWords> {
    const lang = await this.language();
    const translate = (key: TranslationKey, ...args: any[]) => t(this.client, lang, key, ...args);

    return {
      t: translate,
      field: (key, value, inline = true) => ({
        name: translate(`audit.fields.${key}` as TranslationKey),
        value,
        inline,
      }),
      ids: (ids) =>
        Object.entries(ids)
          .map(([key, id]) => translate(`audit.footer.${key}` as TranslationKey, id))
          .join(" • "),
    };
  }

  /** The channel an entry goes to, or `null` when it is switched off or ignored. */
  private async channelFor(event: AuditEventKey, filter: AuditFilter): Promise<string | null> {
    const settings = await this.settings();
    if (!settings?.enabled) return null;
    if (!resolveAuditEvent(settings.events, event).enabled) return null;

    if (filter.sourceChannelId && settings.ignore_channels?.includes(filter.sourceChannelId)) {
      return null;
    }
    if (settings.ignore_bots && filter.subject?.bot) return null;
    if (
      filter.subject?.roleIds?.length &&
      settings.ignore_roles?.some((role) => filter.subject!.roleIds!.includes(role))
    ) {
      return null;
    }

    return resolveAuditChannel(settings, event);
  }

  /**
   * Whether an entry would be posted. Handlers ask before gathering what goes
   * into it, which can mean requests to Discord.
   */
  public async wants(event: AuditEventKey, filter: AuditFilter = {}): Promise<boolean> {
    try {
      return (await this.channelFor(event, filter)) !== null;
    } catch (error) {
      console.error(`[Audit] Failed to read the settings for ${event}:`, error);
      return false;
    }
  }

  /**
   * Post an entry. Silently does nothing when the log, the event or the target
   * is filtered out — callers do not have to check anything themselves.
   */
  public async log(event: AuditEventKey, payload: AuditPayload): Promise<void> {
    try {
      const channelId = await this.channelFor(event, payload);
      if (!channelId) return;

      const words = await this.words();
      const embed = buildAuditEmbed(event, {
        author: {
          name: this.discordGuild.name,
          icon_url: this.discordGuild.iconURL({ size: 128 }) ?? undefined,
        },
        ...payload,
        title: words.t(`audit.titles.${event}` as TranslationKey),
      });

      await this.enqueue(channelId, await this.settings(), embed);
    } catch (error) {
      console.error(`[Audit] Failed to log ${event}:`, error);
    }
  }

  /** Keep one in-flight request per channel. */
  private async enqueue(
    channelId: string,
    settings: AuditSettings,
    embed: APIEmbed,
  ): Promise<void> {
    const previous = channelQueue.get(channelId) ?? Promise.resolve();

    const next = previous
      .catch(() => undefined)
      .then(() => this.deliver(channelId, settings, embed));

    channelQueue.set(channelId, next);
    await next;
  }

  private async deliver(
    channelId: string,
    settings: AuditSettings,
    embed: APIEmbed,
  ): Promise<void> {
    const webhook = await this.resolveWebhook(channelId, settings);
    if (!webhook) return;

    const payload = {
      embeds: [embed],
      username: settings.webhook?.name || this.client.user?.username,
      avatarURL: settings.webhook?.avatar || this.client.user?.displayAvatarURL(),
      allowedMentions: { parse: [] as never[] },
    };

    try {
      await webhook.send(payload);
    } catch (error: any) {
      // The webhook was deleted in Discord — drop it and try once with a new one.
      if (error?.code === 10015 || error?.status === 401 || error?.status === 404) {
        await this.forgetWebhook(channelId);

        const recreated = await this.resolveWebhook(channelId, settings);
        if (recreated) await recreated.send(payload).catch(() => null);
        return;
      }

      throw error;
    }
  }

  private cacheKey(channelId: string): string {
    return `${this.discordGuild.id}:${channelId}`;
  }

  /** Existing webhook for the channel, or a freshly created one. */
  private async resolveWebhook(
    channelId: string,
    settings: AuditSettings,
  ): Promise<WebhookClient | null> {
    const cached = webhookCache.get(this.cacheKey(channelId));
    if (cached) return cached;

    const stored = await prisma.guildWebhook.findUnique({
      where: { guildId_channelId: { guildId: this.discordGuild.id, channelId } },
    });

    if (stored) {
      const client = new WebhookClient({ id: stored.webhookId, token: stored.token });

      // A webhook posts without asking whose channel it is, so the channel is checked before the
      // first use. Without a clear answer the entry is skipped and the webhook is kept.
      const { status } = await findGuildChannel(this.discordGuild, channelId);
      if (status === "foreign") {
        await client.delete("Audit log of another server").catch(() => null);
      }
      if (status === "foreign" || status === "missing") await this.forgetWebhook(channelId);
      if (status !== "own") return null;

      webhookCache.set(this.cacheKey(channelId), client);
      return client;
    }

    return await this.createWebhook(channelId, settings);
  }

  private async createWebhook(
    channelId: string,
    settings: AuditSettings,
  ): Promise<WebhookClient | null> {
    const channel = await this.discordGuild.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || channel.isThread()) return null;

    const me = this.discordGuild.members.me;
    if (!me?.permissionsIn(channel).has(PermissionsBitField.Flags.ManageWebhooks)) {
      console.error(`[Audit] Missing Manage Webhooks in #${channel.name}`);
      return null;
    }

    try {
      const webhook = await channel.createWebhook({
        name: settings.webhook?.name || this.client.user?.username || "Audit log",
        avatar: settings.webhook?.avatar || this.client.user?.displayAvatarURL(),
        reason: "Audit log",
      });

      if (!webhook.token) return null;

      await prisma.guildWebhook.upsert({
        where: { guildId_channelId: { guildId: this.discordGuild.id, channelId } },
        update: { webhookId: webhook.id, token: webhook.token },
        create: {
          guildId: this.discordGuild.id,
          channelId,
          webhookId: webhook.id,
          token: webhook.token,
        },
      });

      const client = new WebhookClient({ id: webhook.id, token: webhook.token });
      webhookCache.set(this.cacheKey(channelId), client);
      return client;
    } catch (error) {
      console.error("[Audit] Failed to create a webhook:", error);
      return null;
    }
  }

  private async forgetWebhook(channelId: string): Promise<void> {
    webhookCache.delete(this.cacheKey(channelId));

    await prisma.guildWebhook
      .deleteMany({ where: { guildId: this.discordGuild.id, channelId } })
      .catch(() => null);
  }

  /**
   * Who performed an action and why, taken from the Discord audit log.
   * Returns `null` when the bot cannot read it or nothing recent matches.
   */
  public async fetchExecutor(
    type: AuditLogEvent,
    targetId: string,
  ): Promise<{ executor: User | PartialUser | null; reason: string | null } | null> {
    const me = this.discordGuild.members.me;
    if (!me?.permissions.has(PermissionsBitField.Flags.ViewAuditLog)) return null;

    try {
      const logs = await this.discordGuild.fetchAuditLogs({ type, limit: 5 });

      const entry = logs.entries.find(
        (candidate: GuildAuditLogsEntry) =>
          (candidate.target as { id?: string } | null)?.id === targetId &&
          Date.now() - candidate.createdTimestamp < 10_000,
      );

      if (!entry) return null;

      return { executor: entry.executor ?? null, reason: entry.reason ?? null };
    } catch {
      return null;
    }
  }
}
