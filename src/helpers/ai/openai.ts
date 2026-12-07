import axios, { type AxiosError } from "axios";
import {
  AI_API_BASE,
  AI_MAX_OUTPUT_TOKENS,
  AI_REASONING_CHAT,
  AI_REQUEST_TIMEOUT_MS,
  type AiModel,
  type ReasoningEffort,
} from "./config";
import { parseJson } from "./json";
import type { ToolCall, ToolDeclaration } from "./tools/types";

/** An image sent along with a turn, base64 encoded. */
export interface AiImage {
  mimeType: string;
  data: string;
}

/** One turn of the conversation sent to the model. */
export interface AiTurn {
  role: "user" | "model";
  text: string;
  /** Pictures of the turn. Only the newest user turn carries any. */
  images?: AiImage[];
  /** Text sent with the turn but never kept in memory, such as the contents of attached files. */
  extra?: string;
}

/**
 * One round of tool use that already happened in this request: what the model asked for and what
 * the tools answered. It is sent back so the model can go on from there.
 */
export interface ToolExchange {
  /** The items the model produced in that round, exactly as the API returned them. */
  modelContent: unknown;
  responses: { call: ToolCall; response: Record<string, unknown> }[];
}

export interface GenerateOptions {
  maxOutputTokens?: number;
  /** Only sent when set: reasoning models may refuse it. */
  temperature?: number;
  /** How much to think. Defaults to the chat setting. */
  reasoning?: ReasoningEffort;
  /** Functions the model may call instead of answering. */
  tools?: ToolDeclaration[];
  /** Earlier rounds of this request, oldest first. */
  exchanges?: ToolExchange[];
}

export interface GenerateResult {
  text: string;
  /** Tokens the request used, prompt and answer together. */
  totalTokens: number;
  /** The model could not take the images, so it answered without seeing them. */
  imagesDropped: boolean;
  /** Functions the model wants run before it answers. Empty when the text is the answer. */
  calls: ToolCall[];
  /** The model's items as the API returned them, to send back with the results of the calls. */
  modelContent: unknown;
  /** Tools were asked for, but the model does not take them: it answered without. */
  toolsDropped: boolean;
}

export type AiFailure =
  /** 429: the key's quota is spent. */
  | { kind: "quota"; retryAfter: number }
  /** The model refused to answer (safety filter, empty answer). */
  | { kind: "blocked" }
  /** Network error, timeout or a 5xx: worth a pause. */
  | { kind: "unavailable"; status: number | null }
  /** Bad key or a request the API rejects: asking again will not help. */
  | { kind: "fatal"; status: number | null; message: string };

export class AiError extends Error {
  constructor(public failure: AiFailure) {
    super(`AI request failed: ${failure.kind}`);
  }
}

/** Behaviour of the API learned from its errors. It lasts until the bot restarts. */
const quirks = {
  /** The model rejected `temperature`. */
  noTemperature: new Set<string>(),
  /** The model rejected the `reasoning` setting. */
  noReasoning: new Set<string>(),
  /** The model rejected pictures; they are left out and the question says so. */
  noImages: new Set<string>(),
  /** The model rejected function declarations; it only chats. */
  noTools: new Set<string>(),
  /** The API did not give back reasoning items for a stateless request. */
  noEncryptedReasoning: new Set<string>(),
};

/** Whether the model is known to refuse tools, so the prompt does not promise them. */
export function modelTakesTools(model: AiModel): boolean {
  return !quirks.noTools.has(model.id);
}

/** Added to the question when the pictures had to be left out, so the answer does not pretend. */
const IMAGES_DROPPED_NOTE =
  "\n(The image or images of this message could not be processed and you cannot see them. Say so instead of guessing what they show.)";

/**
 * The conversation should start with the user and alternate.
 * Neighbouring turns of the same role are merged, and a leading model turn is dropped.
 */
export function normalizeTurns(turns: AiTurn[]): AiTurn[] {
  const merged: AiTurn[] = [];
  for (const turn of turns) {
    if (!turn.text.trim()) continue;
    const last = merged[merged.length - 1];
    if (last && last.role === turn.role) {
      last.text += `\n${turn.text}`;
      if (turn.images?.length) last.images = [...(last.images ?? []), ...turn.images];
      if (turn.extra) last.extra = last.extra ? `${last.extra}\n\n${turn.extra}` : turn.extra;
    } else {
      merged.push({ ...turn });
    }
  }
  while (merged.length > 0 && merged[0].role !== "user") merged.shift();
  return merged;
}

/**
 * The tools are written with upper case type names (`OBJECT`, `STRING`). The Responses API wants
 * plain JSON Schema, which writes them in lower case.
 */
export function toJsonSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toJsonSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    out[key] =
      key === "type" && typeof value === "string" ? value.toLowerCase() : toJsonSchema(value);
  }
  return out;
}

type Item = Record<string, unknown>;

function buildBody(model: AiModel, system: string, turns: AiTurn[], options: GenerateOptions) {
  const dropImages = quirks.noImages.has(model.id);
  const useTools = Boolean(options.tools?.length) && !quirks.noTools.has(model.id);
  const normalized = normalizeTurns(turns);
  const hadImages = normalized.some((turn) => turn.images?.length);

  const input: Item[] = normalized.map((turn, index) => {
    if (turn.role === "model") {
      return {
        role: "assistant",
        content: [{ type: "output_text", text: turn.text }],
      };
    }
    const note =
      dropImages && hadImages && index === normalized.length - 1 ? IMAGES_DROPPED_NOTE : "";
    return {
      role: "user",
      content: [
        { type: "input_text", text: turn.text + (turn.extra ? `\n\n${turn.extra}` : "") + note },
        ...(dropImages
          ? []
          : (turn.images ?? []).map((image) => ({
              type: "input_image",
              image_url: `data:${image.mimeType};base64,${image.data}`,
            }))),
      ],
    };
  });

  if (useTools) {
    for (const exchange of options.exchanges ?? []) {
      // What the model produced goes back untouched, its own reasoning included.
      input.push(...(exchange.modelContent as Item[]));
      for (const { call, response } of exchange.responses) {
        input.push({
          type: "function_call_output",
          call_id: call.id ?? call.name,
          output: JSON.stringify(response),
        });
      }
    }
  }

  const body: Record<string, unknown> = {
    model: model.id,
    instructions: system,
    input,
    max_output_tokens: Math.max(16, options.maxOutputTokens ?? AI_MAX_OUTPUT_TOKENS),
    // Nothing of a conversation is kept at the API; the bot sends what it needs each time.
    store: false,
  };
  if (!quirks.noReasoning.has(model.id)) {
    body.reasoning = { effort: options.reasoning ?? AI_REASONING_CHAT };
    if (useTools && !quirks.noEncryptedReasoning.has(model.id)) {
      body.include = ["reasoning.encrypted_content"];
    }
  }
  if (options.temperature !== undefined && !quirks.noTemperature.has(model.id)) {
    body.temperature = options.temperature;
  }
  if (useTools) {
    body.tools = options.tools?.map((tool) => ({
      type: "function",
      name: tool.name,
      description: tool.description,
      parameters: toJsonSchema(tool.parameters),
      strict: false,
    }));
    body.tool_choice = "auto";
  }
  return body;
}

function retryAfterSeconds(error: AxiosError): number {
  const headers = error.response?.headers ?? {};
  const header = Number(headers["retry-after"]);
  if (Number.isFinite(header) && header > 0) return header;

  // "x-ratelimit-reset-requests: 1s" or "6m0s": the time until the limit has room again.
  for (const name of ["x-ratelimit-reset-requests", "x-ratelimit-reset-tokens"]) {
    const value = String(headers[name] ?? "");
    const match = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+)ms)?$/.exec(value);
    if (match && value) {
      const seconds =
        Number(match[1] ?? 0) * 3600 +
        Number(match[2] ?? 0) * 60 +
        Number(match[3] ?? 0) +
        Number(match[4] ?? 0) / 1000;
      if (seconds > 0) return Math.ceil(seconds);
    }
  }
  return 30;
}

function errorMessage(error: AxiosError): string {
  return String((error.response?.data as any)?.error?.message ?? error.message ?? "");
}

function errorParam(error: AxiosError): string {
  return String((error.response?.data as any)?.error?.param ?? "");
}

/** A 429 can also mean the account has no credit left, which waiting a minute will not fix. */
function isOutOfCredit(error: AxiosError): boolean {
  const code = String((error.response?.data as any)?.error?.code ?? "");
  return code === "insufficient_quota";
}

/** Put the items of a response back together: the answer, the calls and the tokens used. */
export function readResponse(data: any): {
  text: string;
  calls: ToolCall[];
  items: Item[];
  totalTokens: number;
  refused: boolean;
} {
  const items: Item[] = Array.isArray(data?.output) ? data.output : [];
  let text = "";
  let refused = false;
  const calls: ToolCall[] = [];

  for (const item of items) {
    if (item?.type === "message" && Array.isArray(item.content)) {
      for (const part of item.content as Item[]) {
        if (part?.type === "output_text" && typeof part.text === "string") text += part.text;
        else if (part?.type === "refusal") refused = true;
      }
    } else if (item?.type === "function_call" && typeof item.name === "string") {
      let args: Record<string, unknown> = {};
      try {
        const parsed = parseJson(String(item.arguments ?? "{}"));
        if (parsed && typeof parsed === "object") args = parsed as Record<string, unknown>;
      } catch {
        // Arguments that are not JSON reach the tool as empty and it answers with its own error.
      }
      calls.push({
        name: item.name,
        args,
        id: String(item.call_id ?? item.id ?? item.name),
      });
    }
  }

  const usage = data?.usage ?? {};
  const totalTokens =
    Number(usage.total_tokens) ||
    Number(usage.input_tokens ?? 0) + Number(usage.output_tokens ?? 0);

  return { text: text.trim(), calls, items, totalTokens, refused };
}

/**
 * Ask the model for the next reply of the conversation.
 * Throws an {@link AiError} that says what kind of failure it was.
 */
export async function generate(
  model: AiModel,
  system: string,
  turns: AiTurn[],
  options: GenerateOptions = {},
): Promise<GenerateResult> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new AiError({ kind: "fatal", status: null, message: "No API key" });

  const wantsTools = Boolean(options.tools?.length);

  // A few retries, one for each thing the API may reject: a sampling setting, the reasoning
  // setting, pictures, tools.
  for (let attempt = 0; attempt < 6; attempt++) {
    const body = buildBody(model, system, turns, options);

    try {
      const { data } = await axios.post(`${AI_API_BASE}/responses`, body, {
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        timeout: AI_REQUEST_TIMEOUT_MS,
        // Ids in the arguments of a call must survive as written, see `parseJson`.
        transformResponse: (raw) => {
          if (typeof raw !== "string") return raw;
          try {
            return JSON.parse(raw);
          } catch {
            return raw;
          }
        },
      });

      const read = readResponse(data);
      const toolsDropped = wantsTools && quirks.noTools.has(model.id);
      const calls = toolsDropped ? [] : read.calls;

      if (!read.text && calls.length === 0) throw new AiError({ kind: "blocked" });

      return {
        text: read.text,
        totalTokens: read.totalTokens,
        imagesDropped: quirks.noImages.has(model.id) && turns.some((turn) => turn.images?.length),
        calls,
        modelContent: read.items,
        toolsDropped,
      };
    } catch (error) {
      if (error instanceof AiError) throw error;
      if (!axios.isAxiosError(error)) throw error;

      const status = error.response?.status ?? null;
      const message = errorMessage(error);
      const param = errorParam(error);

      if (status === 429) {
        if (isOutOfCredit(error)) {
          // Waiting will not bring credit back; the log says so, and the member is told it is unavailable.
          console.error(`[AI] The OpenAI account is out of credit: ${message}`.red);
          throw new AiError({ kind: "unavailable", status });
        }
        throw new AiError({ kind: "quota", retryAfter: retryAfterSeconds(error) });
      }

      if (status === 400) {
        const mentions = (pattern: RegExp) => pattern.test(`${param} ${message}`);

        if (
          options.temperature !== undefined &&
          mentions(/temperature/i) &&
          !quirks.noTemperature.has(model.id)
        ) {
          quirks.noTemperature.add(model.id);
          continue;
        }
        if (mentions(/encrypted_content|include/i) && !quirks.noEncryptedReasoning.has(model.id)) {
          quirks.noEncryptedReasoning.add(model.id);
          continue;
        }
        if (mentions(/reasoning/i) && !quirks.noReasoning.has(model.id)) {
          quirks.noReasoning.add(model.id);
          continue;
        }
        if (wantsTools && mentions(/function|tool/i) && !quirks.noTools.has(model.id)) {
          // Either the model has no function calling or it refuses our declarations. The bot
          // goes on as a plain chat, and the log says why the tools are gone.
          console.warn(
            `[AI] ${model.id} does not accept tools, continuing without: ${message}`.yellow,
          );
          quirks.noTools.add(model.id);
          continue;
        }
        if (
          mentions(/image|mime|media|vision|multimodal/i) &&
          turns.some((turn) => turn.images?.length) &&
          !quirks.noImages.has(model.id)
        ) {
          quirks.noImages.add(model.id);
          continue;
        }
      }

      // 5xx, timeouts and dropped connections are the service's problem, not the request's.
      if (status === null || status >= 500 || status === 408) {
        throw new AiError({ kind: "unavailable", status });
      }

      throw new AiError({ kind: "fatal", status, message });
    }
  }

  throw new AiError({ kind: "fatal", status: 400, message: "Request was rejected" });
}
