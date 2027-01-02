import { test } from "node:test";
import assert from "node:assert/strict";
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { buildAuditEmbed, joinLimited } from "../src/helpers/audit/embed";
import {
  channelTypeKey,
  contentBlock,
  isNewAccount,
  permissionFlags,
  permissionKey,
} from "../src/helpers/audit/format";
import { AUDIT_EVENT_KEYS } from "../src/types/helpers/AuditSchema";
import { en } from "../src/i18n/locales/en";
import { ru } from "../src/i18n/locales/ru";
import { uk } from "../src/i18n/locales/uk";

const NOW = new Date("2027-01-02T12:00:00Z");

test("an entry is titled with its event and carries only the fields that have a value", () => {
  const embed = buildAuditEmbed(
    "member_ban",
    {
      title: "Member banned",
      description: "Someone was banned",
      fields: [
        { name: "Moderator", value: null },
        { name: "Reason", value: "spam" },
        { name: "Nothing", value: "" },
        false,
      ],
      footer: "Member ID: 1",
    },
    NOW,
  );

  assert.equal(embed.title, "🔨 Member banned");
  assert.deepEqual(embed.fields, [{ name: "Reason", value: "spam", inline: false }]);
  assert.equal(embed.timestamp, NOW.toISOString());
  assert.equal(embed.author, undefined);
});

test("an entry stays inside the limits Discord rejects a message over", () => {
  const long = "x".repeat(5000);
  const embed = buildAuditEmbed("message_edit", {
    title: long,
    description: long,
    author: { name: long },
    fields: Array.from({ length: 40 }, () => ({ name: long, value: long })),
    footer: long,
  });

  const fields = embed.fields ?? [];
  const total = [
    embed.title ?? "",
    embed.description ?? "",
    embed.author?.name ?? "",
    embed.footer?.text ?? "",
    ...fields.flatMap((field) => [field.name, field.value]),
  ].reduce((sum, text) => sum + text.length, 0);

  assert.ok(total <= 6000, `total is ${total}`);
  assert.ok((embed.title?.length ?? 0) <= 256);
  assert.ok((embed.author?.name.length ?? 0) <= 256);
  assert.ok(fields.every((field) => field.name.length <= 256 && field.value.length <= 1024));
});

test("a long list ends on a whole item and says how many are missing", () => {
  const mentions = Array.from(
    { length: 100 },
    (_, index) => `<@&${100000000000000000n + BigInt(index)}>`,
  );
  const joined = joinLimited(mentions);
  const shown = joined.match(/<@&\d+>/g) ?? [];

  assert.ok(joined.length <= 1024);
  assert.match(joined, /> …\(\+\d+\)$/);
  assert.equal(shown.length + Number(joined.match(/\+(\d+)/)![1]), mentions.length);
  assert.equal(joinLimited(["a", "b"]), "a, b");
});

test("content cannot close the code block it is shown in", () => {
  assert.equal(contentBlock("```rm```").match(/```/g)?.length, 2);
});

test("an account younger than a week counts as new", () => {
  const now = NOW.getTime();
  assert.equal(isNewAccount(now - 6 * 86_400_000, now), true);
  assert.equal(isNewAccount(now - 8 * 86_400_000, now), false);
});

test("every permission has a name in every language", () => {
  const every = Object.values(PermissionFlagsBits).reduce((bits, bit) => bits | bit, 0n);
  const flags = permissionFlags(every);

  assert.equal(flags.length, new Set(Object.values(PermissionFlagsBits)).size);
  for (const locale of [en, ru, uk]) {
    const names = locale.permissions as Record<string, string>;
    const missing = flags.filter((flag) => !names[permissionKey(flag)]);
    assert.deepEqual(missing, []);
  }
});

test("every event and channel type has a name in every language", () => {
  const types = Object.values(ChannelType).filter((type) => typeof type === "number");

  for (const locale of [en, ru, uk]) {
    for (const event of AUDIT_EVENT_KEYS) assert.ok(locale.audit.titles[event], event);
    for (const type of types) {
      const names = locale.audit.channel_types as Record<string, string>;
      assert.ok(names[channelTypeKey(type as ChannelType)], String(type));
    }
  }
});
