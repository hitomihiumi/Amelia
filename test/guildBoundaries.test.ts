/**
 * What the bot does for one server stays on that server, and an anonymous report stays anonymous.
 * Discord and the database are replaced by small stand-ins.
 */
import { afterEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { DiscordAPIError, WebhookClient } from "discord.js";
import { prisma } from "../src/database/prisma";
import { AuditLogger } from "../src/helpers/audit/AuditLogger";
import { ScenarioRunner } from "../src/helpers/custom/ScenarioRunner";
import { findGuildChannel } from "../src/helpers/guildChannel";
import { ModerationService } from "../src/helpers/moderation/ModerationService";

const HOME = "100000000000000001";
const OTHER = "100000000000000002";
const OWN = "400000000000000001";
const FOREIGN = "500000000000000001";
const UNCACHED_FOREIGN = "500000000000000002";
const GONE = "500000000000000003";
const DOWN = "500000000000000004";

const apiError = (code: number, status: number) =>
  new DiscordAPIError({ code, message: "x" }, code, status, "GET", "/channels", {});

/** A server with one channel; every other id answers the way discord.js does. */
function world() {
  const sent: string[] = [];
  const channel = (id: string, guildId: string) => ({
    id,
    guildId,
    isDMBased: () => false,
    isTextBased: () => true,
    isThread: () => false,
    send: async () => void sent.push(id),
  });
  const channels = new Map([
    [OWN, channel(OWN, HOME)],
    [FOREIGN, channel(FOREIGN, OTHER)],
  ]);
  const client: any = {
    channels: { cache: channels, fetch: async (id: string) => channels.get(id) ?? null },
    user: { username: "Amelia", displayAvatarURL: () => "https://example.com/a.png" },
    holder: {
      colors: { info: 1, default: 2, success: 3, error: 4 },
      i18n: { get: () => ({ t: (key: string) => key }) },
    },
  };
  const guild: any = {
    id: HOME,
    client,
    members: { me: null },
    channels: {
      fetch: async (id: string) => {
        if (id === OWN) return channels.get(OWN);
        if (id === GONE) throw apiError(10003, 404);
        if (id === DOWN) throw new Error("connect timeout");
        throw Object.assign(new Error("unowned"), { code: "GuildChannelUnowned" });
      },
    },
  };
  return { client, guild, sent };
}

/** An instance without its constructor, which would connect to Redis. */
const bare = <T>(type: { prototype: T }, fields: object): T =>
  Object.assign(Object.create(type.prototype as object), fields);

afterEach(() => mock.restoreAll());

test("a channel id is own, foreign, missing or unknown", async () => {
  const { guild } = world();
  const status = async (id: string) => (await findGuildChannel(guild, id)).status;
  assert.equal(await status(OWN), "own");
  assert.equal(await status(FOREIGN), "foreign");
  assert.equal(await status(UNCACHED_FOREIGN), "foreign");
  assert.equal(await status(GONE), "missing");
  assert.equal(await status(DOWN), "unknown");
});

test("a scenario sends to its own server only", async () => {
  const { client, guild, sent } = world();
  const run = (channelId?: string) => {
    const runner = new (ScenarioRunner as any)(
      { id: "s", steps: [] },
      { client, interaction: { guild, channelId: OWN }, guildWrapper: {}, visitedSteps: new Set() },
    );
    return runner.actionSendMessage({ type: "send_message", content: "hi", channelId });
  };

  assert.deepEqual(await run(OWN), { success: true });
  assert.deepEqual(await run(), { success: true });
  assert.deepEqual(sent, [OWN, OWN]);

  for (const id of [FOREIGN, UNCACHED_FOREIGN, GONE, DOWN]) {
    assert.equal((await run(id)).success, false);
  }
  assert.deepEqual(sent, [OWN, OWN]);
});

test("a stored log webhook is used, kept or removed by whose channel it is", async () => {
  const { client, guild } = world();
  const sent: string[] = [];
  const removed: string[] = [];
  const rows: string[] = [];
  mock.method(WebhookClient.prototype, "send", async function (this: WebhookClient) {
    sent.push(this.id);
  });
  mock.method(WebhookClient.prototype, "delete", async function (this: WebhookClient) {
    removed.push(this.id);
  });
  const table = {
    findUnique: async ({ where }: any) => ({
      webhookId: where.guildId_channelId.channelId,
      token: "t",
    }),
    deleteMany: async ({ where }: any) => void rows.push(where.channelId),
  };
  const original = Object.getOwnPropertyDescriptor(prisma, "guildWebhook");
  Object.defineProperty(prisma, "guildWebhook", { value: table, configurable: true });

  try {
    for (const channel of [OWN, FOREIGN, UNCACHED_FOREIGN, GONE, DOWN]) {
      const settings = { enabled: true, channel, events: {}, categories: {} };
      const logger = bare(AuditLogger, {
        client,
        discordGuild: guild,
        settings: async () => settings,
      });
      await logger.log("member_join", { header: "x" });
    }
  } finally {
    if (original) Object.defineProperty(prisma, "guildWebhook", original);
    else delete (prisma as any).guildWebhook;
  }

  assert.deepEqual(sent, [OWN]);
  assert.deepEqual(removed, [FOREIGN, UNCACHED_FOREIGN]);
  assert.deepEqual(rows, [FOREIGN, UNCACHED_FOREIGN, GONE]);
});

test("the author of an anonymous report is hidden at every status", async () => {
  const { client, guild } = world();
  const AUTHOR = "200000000000000002";
  const shown = async (anonymous: boolean, kind: string, status: string) => {
    const own = kind === "appeal" ? "moderation.forms.appeal" : "moderation.forms.report";
    const settings = {
      get: async (path: string) => ({ allow_anonymous: path === own ? anonymous : !anonymous }),
    };
    const service = bare(ModerationService, { client, discordGuild: guild, guild: settings });
    const embed = await service.buildSubmissionEmbed(
      { kind, status, number: 1, authorId: AUTHOR, createdAt: new Date(0), answers: [] } as any,
      "en",
    );
    return JSON.stringify(embed.toJSON()).includes(AUTHOR);
  };

  for (const kind of ["report", "appeal"]) {
    for (const status of ["pending", "in_review", "approved", "rejected"]) {
      assert.equal(await shown(true, kind, status), false);
      assert.equal(await shown(false, kind, status), true);
    }
  }
});
