import { AttachmentBuilder, type Client, EmbedBuilder } from "discord.js";
import type { BossFight } from "@prisma/client";
import { t } from "../../i18n/helpers";
import { isBossTier, type BossTier } from "../../types/helpers/BossSchema";
import { BossCard, TIER_COLORS } from "../canvas/BossCard";
import { itemName } from "../rpg/panel";
import { money } from "../money";
import { BOSS, hpBar } from "./rules";
import type { FeedEntry } from "./tracker";
import type { PaidReward } from "./service";

const tr = (client: Client, lang: string, key: string, ...args: Array<string | number>) =>
  t(client, lang, key as any, ...args);

export const TIER_EMOJI: Record<BossTier, string> = { light: "🟢", medium: "🟠", heavy: "🔴" };

/** `3h 20m left` for a card, which cannot show a live timer. */
export function timeLeftText(
  client: Client,
  lang: string,
  endsAt: number,
  now = Date.now(),
): string {
  const minutes = Math.max(0, Math.ceil((endsAt - now) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours > 0
    ? tr(client, lang, "boss.card.left_hm", hours, minutes % 60)
    : tr(client, lang, "boss.card.left_m", minutes);
}

export function tierOf(fight: Pick<BossFight, "tier">): BossTier {
  return isBossTier(fight.tier) ? fight.tier : "light";
}

/** The built-in key of a fight (for the emblem), or the generic golem for a custom boss. */
export function emblemOf(fight: Pick<BossFight, "bossKey">): string {
  return fight.bossKey.startsWith("def:") ? "golem" : fight.bossKey;
}

export interface FightView {
  fight: BossFight;
  top: Array<{ userId: string; damage: number }>;
  names: Map<string, string>;
  participants: number;
  feed: FeedEntry[];
  emoji: string;
  /** The picture of a custom boss. */
  image?: Buffer | null;
}

const num = (value: number) => value.toLocaleString();
const percent = (hp: number, maxHp: number) => Math.round((hp / Math.max(1, maxHp)) * 100);

/** The message of a fight: an embed and the card. The card is skipped when it cannot be drawn. */
export async function fightMessage(client: Client, lang: string, view: FightView) {
  const { fight } = view;
  const tier = tierOf(fight);
  const active = fight.status === "active";
  const endsAt = fight.endsAt.getTime();

  const statusText = active
    ? timeLeftText(client, lang, endsAt)
    : tr(
        client,
        lang,
        fight.status === "won"
          ? "boss.card.defeated"
          : fight.status === "escaped"
            ? "boss.card.fled"
            : "boss.card.stopped",
      );
  const hpText = `${num(fight.hp)} / ${num(fight.maxHp)} · ${percent(fight.hp, fight.maxHp)}%`;

  const embed = new EmbedBuilder()
    .setColor(TIER_COLORS[tier].b as `#${string}`)
    .setTitle(`${TIER_EMOJI[tier]} ${fight.name}`)
    .setDescription(
      [
        `\`${hpBar(fight.hp, fight.maxHp)}\` **${hpText}**`,
        active
          ? tr(client, lang, "boss.embed.leaves", `<t:${Math.floor(endsAt / 1000)}:R>`)
          : `**${statusText}**`,
      ].join("\n"),
    );

  const nameOf = (userId: string) => view.names.get(userId) ?? `<@${userId}>`;
  embed.addFields({
    name: tr(client, lang, "boss.embed.top"),
    value:
      view.top.length > 0
        ? view.top
            .slice(0, BOSS.topSize)
            .map((row, i) => `${i + 1}. <@${row.userId}> — **${num(row.damage)}**`)
            .join("\n")
        : tr(client, lang, "boss.embed.nobody"),
  });

  if (active && view.feed.length > 0) {
    embed.addFields({
      name: tr(client, lang, "boss.embed.feed"),
      value: view.feed
        .slice(-BOSS.feedSize)
        .reverse()
        .map((hit) =>
          tr(
            client,
            lang,
            hit.crit ? "boss.embed.feed_crit" : "boss.embed.feed_hit",
            `<@${hit.userId}>`,
            num(hit.damage),
          ),
        )
        .join("\n"),
    });
  }

  embed.addFields({
    name: tr(client, lang, "boss.embed.pool"),
    value: money(view.emoji, fight.pool),
    inline: true,
  });
  embed.setFooter({ text: tr(client, lang, "boss.embed.participants", view.participants) });

  const files: AttachmentBuilder[] = [];
  try {
    const buffer = await new BossCard({
      tier,
      emblem: emblemOf(fight),
      image: view.image ?? null,
      name: fight.name,
      tierLabel: tr(client, lang, `boss.tiers.${tier}`),
      hp: fight.hp,
      maxHp: fight.maxHp,
      hpText,
      statusText,
      top: view.top
        .slice(0, 3)
        .map((row) => ({ name: nameOf(row.userId), damage: num(row.damage) })),
      emptyText: tr(client, lang, "boss.card.empty"),
    }).render();
    files.push(new AttachmentBuilder(buffer, { name: "boss.png" }));
    embed.setImage("attachment://boss.png");
  } catch (error) {
    console.error("[Boss] Could not draw the card:", error);
  }

  return { embeds: [embed], files, attachments: [] as never[] };
}

/** What a fight came to, for the channel: who got what. */
export function resultEmbed(
  client: Client,
  lang: string,
  fight: BossFight,
  rewards: PaidReward[],
  extra: { emoji: string; paid: number; roleText: string | null },
): EmbedBuilder {
  const won = fight.status === "won";
  const embed = new EmbedBuilder()
    .setColor(
      won
        ? (client.holder.colors.success as `#${string}`)
        : (client.holder.colors.default as `#${string}`),
    )
    .setTitle(tr(client, lang, won ? "boss.result.won" : "boss.result.escaped", fight.name))
    .setDescription(
      [
        tr(client, lang, won ? "boss.result.won_text" : "boss.result.escaped_text"),
        won && fight.lastHitUserId
          ? tr(client, lang, "boss.result.last_hit", `<@${fight.lastHitUserId}>`)
          : null,
      ]
        .filter(Boolean)
        .join("\n"),
    );

  if (rewards.length > 0) {
    const lines = rewards.slice(0, 10).map((reward, i) => {
      const parts = [`${money(extra.emoji, reward.coins)}`];
      if (reward.shards)
        parts.push(`${reward.shards} ${tr(client, lang, "rpg.materials.shards").toLowerCase()}`);
      if (reward.cores)
        parts.push(`${reward.cores} ${tr(client, lang, "rpg.materials.cores").toLowerCase()}`);
      if (reward.itemKey) parts.push(`**${itemName(client, lang, reward.itemKey)}**`);
      parts.push(`${reward.xp} XP`);
      return `${i + 1}. <@${reward.userId}> — ${num(reward.damage)}\n-# ${parts.join(" · ")}`;
    });
    embed.addFields({
      name: tr(client, lang, "boss.embed.top"),
      value: lines.join("\n").slice(0, 1024),
    });
    if (rewards.length > 10) {
      embed.addFields({
        name: "​",
        value: tr(client, lang, "boss.result.more", rewards.length - 10),
      });
    }
  } else {
    embed.addFields({
      name: tr(client, lang, "boss.embed.top"),
      value: tr(client, lang, "boss.result.none"),
    });
  }

  if (extra.roleText)
    embed.addFields({ name: tr(client, lang, "boss.result.role"), value: extra.roleText });
  embed.addFields({
    name: tr(client, lang, "boss.result.paid"),
    value: money(extra.emoji, extra.paid),
    inline: true,
  });
  return embed;
}
