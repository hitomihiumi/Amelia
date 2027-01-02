import { cleanContent, type Client, type Message, PermissionFlagsBits } from "discord.js";
import {
  DEFAULT_AI_LIMITS,
  type AiSettings,
  DEFAULT_AI_SETTINGS,
  normalizeAiOptions,
} from "../../types/helpers";
import { t } from "../../i18n/helpers";
import { Guild } from "../Guild";
import { type AiDenial, checkAccess } from "./access";
import { chat, type AiChatResult } from "./chat";
import { isAiConfigured } from "./config";
import { sanitizeReply, splitReply } from "./format";
import { hasAiAccess } from "./globalConfig";
import { prepareAttachments, usableAttachments } from "./attachments";
import type { AttachmentInfo } from "./images";
import { shouldNotify } from "./limiter";
import { clip, isAiReply, markAiReply } from "./memory";
import { loadPanelColor, panelColor } from "../panelColor";
import { createToolRuntime, mentionNotes, type Plan, planMessage, storePlan } from "./tools";

/** At most this many messages for one answer; the rest is cut. A review of code gets more room. */
const MAX_REPLY_MESSAGES = 2;
const MAX_REPLY_MESSAGES_CODE = 4;
const REPLY_CONTEXT_CHARS = 300;

/** Settings of a server with the defaults filled in, whatever the database holds. */
export function normalizeAiSettings(stored: unknown): AiSettings {
  const raw = (stored ?? {}) as Partial<AiSettings>;
  return {
    ...DEFAULT_AI_SETTINGS,
    ...raw,
    channels: raw.channels ?? [],
    ignore_channels: raw.ignore_channels ?? [],
    roles_allow: raw.roles_allow ?? [],
    roles_deny: raw.roles_deny ?? [],
    limits: { ...DEFAULT_AI_LIMITS, ...(raw.limits ?? {}) },
    options: normalizeAiOptions(raw.options),
  };
}

export async function loadAiSettings(guild: Guild): Promise<AiSettings> {
  return normalizeAiSettings(await guild.get("ai"));
}

/** A relative Discord timestamp, shown in the member's own language and clock. */
function inSeconds(seconds: number): string {
  return `<t:${Math.floor(Date.now() / 1000) + Math.max(1, Math.ceil(seconds))}:R>`;
}

/** The text to tell a member why they got no answer, or null when silence is better. */
export function describeFailure(
  client: Client,
  lang: string,
  result: Exclude<AiChatResult, { ok: true }>,
): string | null {
  switch (result.reason) {
    case "busy":
      return null;
    case "premium":
      return t(client, lang, "ai.premium_required");
    case "rate_limited":
      return t(
        client,
        lang,
        `ai.failure.rate_limited.${result.refusal.scope}`,
        inSeconds(result.refusal.retryAfter),
      );
    case "quota":
      return t(client, lang, "ai.failure.quota");
    case "unavailable":
      return t(client, lang, "ai.failure.unavailable");
    case "blocked":
      return t(client, lang, "ai.failure.blocked");
    default:
      return t(client, lang, "ai.failure.error");
  }
}

/** What to tell a member who is not let in, in the voice of the bot. */
export function describeDenial(client: Client, lang: string, denial: AiDenial): string {
  switch (denial.kind) {
    case "blacklist":
      return t(client, lang, "ai.denied.blacklist");
    case "roles":
      return t(client, lang, "ai.denied.roles");
    case "global":
      return t(client, lang, "ai.denied.global", inSeconds((denial.until - Date.now()) / 1000));
    case "ignoring":
      return t(client, lang, "ai.denied.ignoring", inSeconds((denial.until - Date.now()) / 1000));
  }
}

function inList(list: string[], message: Message): boolean {
  if (list.includes(message.channelId)) return true;
  const parentId = "parentId" in message.channel ? message.channel.parentId : null;
  return Boolean(parentId && list.includes(parentId));
}

/** What the message replies to, for the model to follow the thread of the talk. */
async function replyContext(message: Message) {
  if (!message.reference?.messageId) return null;
  try {
    const target = await message.fetchReference();
    const text = cleanContent(target.content, message.channel).trim();
    const attachments = attachmentsOf(target);
    if (!text && attachments.length === 0) return null;
    return {
      name: target.member?.displayName ?? target.author.displayName,
      text: text ? clip(text, REPLY_CONTEXT_CHARS) : "(an attachment)",
      attachments,
    };
  } catch {
    return null;
  }
}

/** The attachments of a message. */
function attachmentsOf(message: Message): AttachmentInfo[] {
  return [...message.attachments.values()].map((attachment) => ({
    url: attachment.url,
    contentType: attachment.contentType,
    size: attachment.size,
    name: attachment.name,
  }));
}

/**
 * The confirmation that goes under an answer with a plan: an embed with what will change and the
 * two buttons. Returns nothing when the plan could not be kept, and then nothing was promised.
 */
export async function planAttachment(
  client: Client,
  lang: string,
  plan: Plan | null,
  owner: { guildId: string; userId: string; channelId: string },
) {
  if (!plan) return null;
  try {
    const stored = await storePlan(plan, owner);
    const message = planMessage(client, lang, plan, stored, owner.userId);
    await loadPanelColor(owner.guildId);
    message.embeds[0].setColor(panelColor(client, owner.guildId, client.holder.colors.info));
    return message;
  } catch (error) {
    console.error("[AI] Could not keep a plan:".red, error);
    return null;
  }
}

/** The words of an answer; a plan the model sent without a word gets a line of its own. */
export function answerText(client: Client, lang: string, text: string, plan: Plan | null): string {
  return sanitizeReply(text) || (plan ? t(client, lang, "ai.actions.fallback_text") : "");
}

async function react(message: Message, emoji: string) {
  await message.react(emoji).catch(() => null);
}

/**
 * Answer a message with the AI, when it is meant for the bot: a mention, a reply
 * to one of the bot's AI answers, or any message in a chat channel of the server.
 *
 * Returns true when the message was taken as a request to the AI.
 */
export async function handleAiMessage(client: Client, message: Message, guild: Guild) {
  if (!isAiConfigured() || !client.user || !message.guild || !message.member) return false;
  if (!message.channel.isSendable()) return false;

  // This runs for every message of every server: the settings and the language come in one query.
  const [storedAi, lang] = (await guild.getMany(["ai", "settings.language"])) as [unknown, string];
  const settings = normalizeAiSettings(storedAi);
  if (!settings.enabled || inList(settings.ignore_channels, message)) return false;

  const mentioned = message.mentions.has(client.user, {
    ignoreEveryone: true,
    ignoreRoles: true,
    ignoreRepliedUser: true,
  });
  const repliesToAi = Boolean(
    message.reference?.messageId && (await isAiReply(message.reference.messageId)),
  );
  const inChatChannel = inList(settings.channels, message);

  if (!mentioned && !repliesToAi) {
    if (!inChatChannel) return false;
    // In a chat channel people also talk to each other; stay out of those exchanges.
    const others = message.mentions.users.filter((user) => user.id !== client.user?.id);
    if (others.size > 0 || message.reference?.messageId) return false;
  }

  const text = cleanContent(
    message.content.replace(new RegExp(`<@!?${client.user.id}>`, "g"), ""),
    message.channel,
  ).trim();

  // A picture or file without a word is answered when it is addressed to the bot. In a chat
  // channel it is most likely a meme or a file meant for the people there, and every answer
  // costs quota.
  const ownAttachments = usableAttachments(attachmentsOf(message));
  if (!text) {
    const addressed = mentioned || repliesToAi;
    if (ownAttachments.length === 0 || !addressed) return false;
  }

  const me = message.guild.members.me;
  const channel = message.channel;
  const permissions = me && "permissionsFor" in channel ? channel.permissionsFor(me) : null;
  const canSend = channel.isThread()
    ? PermissionFlagsBits.SendMessagesInThreads
    : PermissionFlagsBits.SendMessages;
  if (!permissions?.has(canSend)) return false;

  // Premium ended since the server turned the AI on: stay silent instead of nagging in chat.
  if (!(await hasAiAccess(message.guild.id))) return false;

  // Who is let in: the blacklist, the roles of the server, and whether she is talking to them at all.
  // In chat a member who is not let in gets silence; only `/ai ask` explains.
  if (await checkAccess(message.member, settings)) return true;

  // An administrator may ask for changes; for everyone else the AI stays a chat. The check is
  // made here, on the member who wrote the message, and again when a plan is confirmed.
  const canAct =
    settings.options.actions && message.member.permissions.has(PermissionFlagsBits.Administrator);
  const tools = canAct
    ? createToolRuntime(
        {
          client,
          discordGuild: message.guild,
          guild,
          member: message.member,
          channelId: channel.id,
          lang,
        },
        mentionNotes(message, client.user.id),
      )
    : null;

  // The model can take a while: keep the typing indicator alive until it answers.
  const sendTyping = () => channel.sendTyping().catch(() => null);
  void sendTyping();
  const typing = setInterval(sendTyping, 8000);

  let result: AiChatResult;
  let hadFiles = false;
  try {
    const replyTo = await replyContext(message);

    // Pictures and files of the message, and of the one it replies to ("review this" under a file).
    const prepared = await prepareAttachments(
      [...ownAttachments, ...usableAttachments(replyTo?.attachments ?? [])],
      settings.options,
    );
    hadFiles = prepared.files.length > 0;

    result = await chat({
      guildId: message.guild.id,
      guildName: message.guild.name,
      channelId: channel.id,
      channelName: "name" in channel ? channel.name : null,
      userId: message.author.id,
      userName: message.member.displayName,
      text,
      replyTo: replyTo ? { name: replyTo.name, text: replyTo.text } : null,
      ...prepared,
      lang,
      settings,
      tools,
    });
  } finally {
    clearInterval(typing);
  }

  if (!result.ok) {
    if (result.reason === "premium") return false;

    const notice = describeFailure(client, lang, result);
    if (!notice) {
      await react(message, "⏳");
    } else if (await shouldNotify(`${message.guild.id}:${message.author.id}`)) {
      await message
        .reply({ content: notice, allowedMentions: { parse: [], repliedUser: false } })
        .catch(() => null);
    } else {
      await react(message, "⏳");
    }
    return true;
  }

  const chunks = splitReply(answerText(client, lang, result.text, result.plan)).slice(
    0,
    hadFiles ? MAX_REPLY_MESSAGES_CODE : MAX_REPLY_MESSAGES,
  );
  const options = { allowedMentions: { parse: [], repliedUser: false } } as const;
  // What the AI prepared goes under the last part of the answer, with the buttons to confirm it.
  const confirmation = await planAttachment(client, lang, result.plan, {
    guildId: message.guild.id,
    userId: message.author.id,
    channelId: channel.id,
  });

  const send = (content: string, extra: object): Promise<Message | null> =>
    channel.send({ content, ...options, ...extra }).catch(() => null);

  const sendFirst = async (content: string, extra: object): Promise<Message | null> => {
    try {
      return await message.reply({ content, ...options, ...extra, failIfNotExists: false });
    } catch {
      return send(content, extra);
    }
  };

  for (const [index, chunk] of chunks.entries()) {
    const extra = index === chunks.length - 1 && confirmation ? confirmation : {};
    const sent = index === 0 ? await sendFirst(chunk, extra) : await send(chunk, extra);
    if (sent) await markAiReply(sent.id);
  }

  // Tell the member when something about them was kept, so a note never appears unseen.
  if (result.remembered > 0) await react(message, "🧠");

  // After this answer she stops talking to them: one sign of it, then silence.
  if (result.mood === "ignore") await react(message, "💢");

  return true;
}
