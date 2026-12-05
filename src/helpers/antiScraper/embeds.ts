import { type Client, EmbedBuilder, type User } from "discord.js";
import { t } from "../../i18n/helpers";
import { type AntiScraperSettings, scraperLevel } from "../../types/helpers/AntiScraperSchema";
import { LEVEL_COLORS } from "./alerts";
import { draftScore, evidenceCounts, profileSignals } from "./signals";
import { type AccountWithEvidence, snapshotOf } from "./AntiScraperService";

const MAX_EVIDENCE_LINES = 10;

const unix = (date: Date) => Math.floor(date.getTime() / 1000);

function kindLabel(client: Client, lang: string, kind: string): string {
  return t(client, lang, `anti_scraper.kinds.${kind}` as any);
}

/** What `/antiscraper check` shows about one account. */
export function checkEmbed(
  client: Client,
  lang: string,
  user: User,
  account: AccountWithEvidence | null,
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(t(client, lang, "anti_scraper.check.title", user.username))
    .setThumbnail(user.displayAvatarURL({ size: 128 }))
    .setFooter({ text: user.id });

  if (!account) {
    // Not in the database: only what the profile itself says, nothing is stored.
    const signals = profileSignals(snapshotOf(user), new Date());
    const score = draftScore(signals);
    const level = scraperLevel(null, score);
    const lines = signals.map((signal) => `• ${kindLabel(client, lang, signal.kind)}`);

    return embed
      .setColor(LEVEL_COLORS[level])
      .setDescription(t(client, lang, "anti_scraper.check.not_found"))
      .addFields(
        {
          name: t(client, lang, "anti_scraper.check.level"),
          value: t(client, lang, `anti_scraper.levels.${level}` as any),
          inline: true,
        },
        { name: t(client, lang, "anti_scraper.check.score"), value: String(score), inline: true },
        {
          name: t(client, lang, "anti_scraper.check.created"),
          value: `<t:${unix(new Date(user.createdTimestamp))}:R>`,
          inline: true,
        },
        {
          name: t(client, lang, "anti_scraper.check.live"),
          value: lines.join("\n") || t(client, lang, "anti_scraper.check.none"),
        },
      );
  }

  const now = new Date();
  const level = scraperLevel(account.status, account.score);
  const counting = account.evidence.filter((item) => evidenceCounts(item, now, account.clearedAt));
  const lines = counting
    .slice(0, MAX_EVIDENCE_LINES)
    .map((item) =>
      t(
        client,
        lang,
        "anti_scraper.check.evidence_entry",
        kindLabel(client, lang, item.kind),
        String(unix(item.createdAt)),
      ),
    );
  if (counting.length > MAX_EVIDENCE_LINES) {
    lines.push(
      t(client, lang, "anti_scraper.check.more", String(counting.length - MAX_EVIDENCE_LINES)),
    );
  }

  embed.setColor(LEVEL_COLORS[level]).addFields(
    {
      name: t(client, lang, "anti_scraper.check.level"),
      value: t(client, lang, `anti_scraper.levels.${level}` as any),
      inline: true,
    },
    {
      name: t(client, lang, "anti_scraper.check.score"),
      value: String(account.score),
      inline: true,
    },
    {
      name: t(client, lang, "anti_scraper.check.guilds"),
      value: String(account.guildsSeen),
      inline: true,
    },
    {
      name: t(client, lang, "anti_scraper.check.created"),
      value: `<t:${unix(account.accountCreatedAt)}:R>`,
      inline: true,
    },
    {
      name: t(client, lang, "anti_scraper.check.first_seen"),
      value: `<t:${unix(account.firstSeenAt)}:R>`,
      inline: true,
    },
    {
      name: t(client, lang, "anti_scraper.check.last_seen"),
      value: `<t:${unix(account.lastSeenAt)}:R>`,
      inline: true,
    },
    {
      name: t(client, lang, "anti_scraper.check.evidence"),
      value: (lines.join("\n") || t(client, lang, "anti_scraper.check.none")).slice(0, 1024),
    },
  );

  if (account.reviewedAt && account.reviewNote) {
    embed.addFields({
      name: t(client, lang, "anti_scraper.check.review_note"),
      value: account.reviewNote.slice(0, 1024),
    });
  }

  return embed;
}

/** What `/antiscraper settings` shows. */
export function settingsEmbed(
  client: Client,
  lang: string,
  settings: AntiScraperSettings,
): EmbedBuilder {
  const yes = t(client, lang, "anti_scraper.settings.on");
  const no = t(client, lang, "anti_scraper.settings.off");

  return new EmbedBuilder()
    .setColor(settings.enabled ? 0x57f287 : 0x99aab5)
    .setTitle(t(client, lang, "anti_scraper.settings.title"))
    .setDescription(t(client, lang, "anti_scraper.settings.hint"))
    .addFields(
      {
        name: t(client, lang, "anti_scraper.settings.enabled"),
        value: settings.enabled ? yes : no,
        inline: true,
      },
      {
        name: t(client, lang, "anti_scraper.settings.mode"),
        value: t(client, lang, `anti_scraper.modes.${settings.mode}` as any),
        inline: true,
      },
      {
        name: t(client, lang, "anti_scraper.settings.share"),
        value: settings.share_to_global ? yes : no,
        inline: true,
      },
      {
        name: t(client, lang, "anti_scraper.settings.alert_channel"),
        value: settings.alert_channel
          ? `<#${settings.alert_channel}>`
          : t(client, lang, "anti_scraper.settings.log_channel_fallback"),
        inline: true,
      },
      {
        name: t(client, lang, "anti_scraper.settings.threshold"),
        value: String(settings.alert_threshold),
        inline: true,
      },
      {
        name: t(client, lang, "anti_scraper.settings.inactive_days"),
        value: String(settings.inactive_after_days),
        inline: true,
      },
      {
        name: t(client, lang, "anti_scraper.settings.honeypot"),
        value: settings.honeypot
          ? `<#${settings.honeypot.channel_id}>`
          : t(client, lang, "anti_scraper.settings.no_honeypot"),
        inline: true,
      },
    );
}

/**
 * What the owner of an account sees about it (`/user standing`): the level and what it is based on,
 * without the weights and thresholds, the same as the standing page of the website.
 */
export function standingEmbed(
  client: Client,
  lang: string,
  user: User,
  account: AccountWithEvidence | null,
  url: string | null,
): EmbedBuilder {
  const now = new Date();
  const level = account ? scraperLevel(account.status, account.score) : "clear";
  // A record below the first level stays private: it changes nothing for the owner.
  const counting =
    account && level !== "clear" && level !== "cleared"
      ? account.evidence.filter((item) => evidenceCounts(item, now, account.clearedAt))
      : [];

  const lines = counting
    .slice(0, MAX_EVIDENCE_LINES)
    .map((item) =>
      t(
        client,
        lang,
        "anti_scraper.check.evidence_entry",
        kindLabel(client, lang, item.kind),
        String(unix(item.createdAt)),
      ),
    );
  if (counting.length > MAX_EVIDENCE_LINES) {
    lines.push(
      t(client, lang, "anti_scraper.check.more", String(counting.length - MAX_EVIDENCE_LINES)),
    );
  }

  const embed = new EmbedBuilder()
    .setColor(LEVEL_COLORS[level])
    .setTitle(t(client, lang, "anti_scraper.standing.title"))
    .setThumbnail(user.displayAvatarURL({ size: 128 }))
    .addFields(
      {
        name: t(client, lang, "anti_scraper.check.level"),
        value: t(client, lang, `anti_scraper.levels.${level}` as any),
      },
      {
        name: t(client, lang, "anti_scraper.standing.meaning"),
        value: t(client, lang, `anti_scraper.standing.explain.${level}` as any),
      },
    );

  if (lines.length) {
    embed.addFields({
      name: t(client, lang, "anti_scraper.check.reasons"),
      value: lines.join("\n").slice(0, 1024),
    });
  }
  if (url) {
    embed.addFields({ name: t(client, lang, "anti_scraper.standing.link"), value: url });
  }

  return embed;
}
