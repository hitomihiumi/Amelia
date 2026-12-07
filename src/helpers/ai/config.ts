import { DEFAULT_AI_QUOTA, type AiModelQuota } from "../../types/helpers";

/**
 * AI chat runs on one OpenAI model through the Responses API.
 *
 * The model id comes from the environment so a renamed or newer model needs no code change.
 * The quota numbers are the bot's own ceiling, kept at or under what the key really allows.
 * They are edited in the admin panel (see `globalConfig.ts`); the environment only supplies
 * the numbers used until an administrator has saved some.
 */

export interface AiModel {
  /** Model id in the API. */
  id: string;
  label: string;
}

function envInt(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const AI_MODEL: AiModel = {
  id: process.env.AI_MODEL || "gpt-6-luna",
  label: "GPT-6 Luna",
};

/** How much the model thinks before it answers: more is slower and costs more. */
export type ReasoningEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

const EFFORTS: ReasoningEffort[] = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

function envEffort(name: string, fallback: ReasoningEffort): ReasoningEffort {
  const value = (process.env[name] ?? "").trim().toLowerCase() as ReasoningEffort;
  return EFFORTS.includes(value) ? value : fallback;
}

/** Plain chat is quick; files and the administrators' tools get more thought. */
export const AI_REASONING_CHAT = envEffort("AI_REASONING_CHAT", "low");
export const AI_REASONING_TOOLS = envEffort("AI_REASONING_TOOLS", "medium");

/** Quota of the API key, used until the admin panel has saved one. */
export const ENV_QUOTA: AiModelQuota = {
  rpm: envInt("AI_MODEL_RPM", DEFAULT_AI_QUOTA.rpm),
  rpd: envInt("AI_MODEL_RPD", DEFAULT_AI_QUOTA.rpd),
  tpm: envInt("AI_MODEL_TPM", DEFAULT_AI_QUOTA.tpm),
};

export const AI_API_BASE = (process.env.OPENAI_API_BASE || "https://api.openai.com/v1").replace(
  /\/+$/,
  "",
);

/** The AI is off, whatever the server settings say, until a key is set. */
export function isAiConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

/** Seconds before the same member can start another request while one is still running. */
export const AI_BUSY_LOCK_SECONDS = 90;

/** Turns of the conversation kept per channel, and for how long. */
export const AI_MEMORY_TURNS = 12;
export const AI_MEMORY_TTL_SECONDS = 30 * 60;
/** Longest message kept in the conversation memory and sent to the model. */
export const AI_MAX_INPUT_CHARS = 1500;

/**
 * The room for an answer includes the thinking, which is also counted as output, so these are
 * larger than the longest reply that can be shown.
 */
export const AI_MAX_OUTPUT_TOKENS = envInt("AI_MAX_OUTPUT_TOKENS", 1200);
/** A review of attached code needs more room than chat does. */
export const AI_MAX_OUTPUT_TOKENS_CODE = envInt("AI_MAX_OUTPUT_TOKENS_CODE", 2800);
/** Calling a tool takes room too: a whole embed or scenario travels as the arguments of a call. */
export const AI_MAX_OUTPUT_TOKENS_TOOLS = envInt("AI_MAX_OUTPUT_TOKENS_TOOLS", 4000);
/**
 * Requests to the model one message of an administrator may take when it uses tools: every round
 * of calls is a request of its own against the per-minute quota of the key.
 */
export const AI_MAX_TOOL_ROUNDS = envInt("AI_MAX_TOOL_ROUNDS", 6);
export const AI_REQUEST_TIMEOUT_MS = envInt("AI_REQUEST_TIMEOUT_MS", 60000);
