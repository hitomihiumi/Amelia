import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";

type Handler = (
  body: any,
  req: IncomingMessage,
) => { status: number; body: unknown; headers?: Record<string, string> };

let server: Server;
let handler: Handler = () => ({ status: 500, body: {} });
const seen: any[] = [];
let client: typeof import("../src/helpers/ai/openai");
let config: typeof import("../src/helpers/ai/config");

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {};
      seen.push({ url: req.url, auth: req.headers.authorization, body });
      const reply = handler(body, req);
      res.writeHead(reply.status, { "content-type": "application/json", ...(reply.headers ?? {}) });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  // Read when the modules are loaded, so they have to be set first.
  process.env.OPENAI_API_BASE = `http://127.0.0.1:${port}/v1`;
  process.env.OPENAI_API_KEY = "test-key";
  config = await import("../src/helpers/ai/config");
  client = await import("../src/helpers/ai/openai");
});

after(() => {
  server.close();
});

const answer = (text: string, tokens = 42) => ({
  status: 200,
  body: {
    output: [
      { type: "reasoning", id: "rs_1", summary: [] },
      { type: "message", role: "assistant", content: [{ type: "output_text", text }] },
    ],
    usage: { input_tokens: 30, output_tokens: 12, total_tokens: tokens },
  },
});

describe("OpenAI client", () => {
  it("sends the conversation to the Responses API and reads the answer", async () => {
    seen.length = 0;
    handler = () => answer("Hey there.");

    const result = await client.generate(
      config.AI_MODEL,
      "You are Amelia.",
      [
        { role: "user", text: "Hi" },
        { role: "model", text: "Hello" },
        {
          role: "user",
          text: "Look",
          extra: "(file text)",
          images: [{ mimeType: "image/png", data: "AAAA" }],
        },
      ],
      {},
    );

    assert.equal(result.text, "Hey there.");
    assert.equal(result.totalTokens, 42);
    assert.deepEqual(result.calls, []);

    const request = seen[0];
    assert.equal(request.url, "/v1/responses");
    assert.equal(request.auth, "Bearer test-key");
    assert.equal(request.body.model, "gpt-6-luna");
    assert.equal(request.body.instructions, "You are Amelia.");
    assert.equal(request.body.store, false);
    assert.deepEqual(request.body.reasoning, { effort: "low" });
    assert.equal(request.body.temperature, undefined);
    assert.equal(request.body.tools, undefined);

    const [first, second, third] = request.body.input;
    assert.deepEqual(first, { role: "user", content: [{ type: "input_text", text: "Hi" }] });
    assert.deepEqual(second, {
      role: "assistant",
      content: [{ type: "output_text", text: "Hello" }],
    });
    assert.equal(third.content[0].text, "Look\n\n(file text)");
    assert.deepEqual(third.content[1], {
      type: "input_image",
      image_url: "data:image/png;base64,AAAA",
    });
  });

  it("turns tool calls into calls and sends the results back", async () => {
    seen.length = 0;
    const output = [
      { type: "reasoning", id: "rs_2", summary: [], encrypted_content: "xyz" },
      {
        type: "function_call",
        call_id: "call_1",
        name: "find",
        arguments: '{"query":"rules","id":123456789012345678}',
      },
    ];
    handler = (body) =>
      body.input.some((item: any) => item.type === "function_call_output")
        ? answer("Done.")
        : { status: 200, body: { output, usage: { total_tokens: 10 } } };

    const tools = [
      {
        name: "find",
        description: "Look something up",
        parameters: { type: "OBJECT", properties: { query: { type: "STRING" } } },
      },
    ];
    const first = await client.generate(config.AI_MODEL, "sys", [{ role: "user", text: "find" }], {
      tools,
      reasoning: "medium",
    });

    assert.equal(first.text, "");
    assert.equal(first.calls.length, 1);
    assert.equal(first.calls[0].name, "find");
    assert.equal(first.calls[0].id, "call_1");
    // A Discord id too big for a JavaScript number survives as text.
    assert.equal(first.calls[0].args.id, "123456789012345678");

    const body = seen[0].body;
    assert.deepEqual(body.reasoning, { effort: "medium" });
    assert.deepEqual(body.include, ["reasoning.encrypted_content"]);
    assert.equal(body.tool_choice, "auto");
    assert.equal(body.tools[0].type, "function");
    assert.equal(body.tools[0].parameters.type, "object");
    assert.equal(body.tools[0].parameters.properties.query.type, "string");

    const second = await client.generate(config.AI_MODEL, "sys", [{ role: "user", text: "find" }], {
      tools,
      exchanges: [
        {
          modelContent: first.modelContent,
          responses: [{ call: first.calls[0], response: { found: ["#rules"] } }],
        },
      ],
    });
    assert.equal(second.text, "Done.");

    const sent = seen[1].body.input;
    assert.equal(sent[1].type, "reasoning");
    assert.equal(sent[2].type, "function_call");
    assert.deepEqual(sent[3], {
      type: "function_call_output",
      call_id: "call_1",
      output: '{"found":["#rules"]}',
    });
  });

  it("reports a 429 as a quota failure with the delay the API gave", async () => {
    handler = () => ({
      status: 429,
      body: { error: { message: "slow down", code: "rate_limit_exceeded" } },
      headers: { "retry-after": "7" },
    });
    await assert.rejects(
      client.generate(config.AI_MODEL, "sys", [{ role: "user", text: "hi" }]),
      (error: any) => error.failure.kind === "quota" && error.failure.retryAfter === 7,
    );
  });

  it("does not take an empty account for a short wait", async () => {
    handler = () => ({
      status: 429,
      body: { error: { message: "no credit", code: "insufficient_quota" } },
    });
    await assert.rejects(
      client.generate(config.AI_MODEL, "sys", [{ role: "user", text: "hi" }]),
      (error: any) => error.failure.kind === "unavailable",
    );
  });

  it("asks again without a setting the model does not accept", async () => {
    seen.length = 0;
    handler = (body) =>
      body.temperature !== undefined
        ? {
            status: 400,
            body: {
              error: { message: "Unsupported parameter: 'temperature'", param: "temperature" },
            },
          }
        : answer("ok");

    const result = await client.generate(config.AI_MODEL, "sys", [{ role: "user", text: "hi" }], {
      temperature: 0.7,
    });
    assert.equal(result.text, "ok");
    assert.equal(seen.length, 2);
    assert.equal(seen[1].body.temperature, undefined);
  });

  it("calls an answer with no text and no calls blocked", async () => {
    handler = () => ({ status: 200, body: { output: [], usage: {} } });
    await assert.rejects(
      client.generate(config.AI_MODEL, "sys", [{ role: "user", text: "hi" }]),
      (error: any) => error.failure.kind === "blocked",
    );
  });

  it("treats a server error as unavailable and a bad key as fatal", async () => {
    handler = () => ({ status: 503, body: { error: { message: "down" } } });
    await assert.rejects(
      client.generate(config.AI_MODEL, "sys", [{ role: "user", text: "hi" }]),
      (error: any) => error.failure.kind === "unavailable",
    );

    handler = () => ({ status: 401, body: { error: { message: "bad key" } } });
    await assert.rejects(
      client.generate(config.AI_MODEL, "sys", [{ role: "user", text: "hi" }]),
      (error: any) => error.failure.kind === "fatal" && error.failure.status === 401,
    );
  });
});

describe("tool schemas", () => {
  it("are written in lower case for the API", () => {
    assert.deepEqual(
      client.toJsonSchema({
        type: "OBJECT",
        properties: { list: { type: "ARRAY", items: { type: "STRING" } }, n: { type: "INTEGER" } },
        required: ["list"],
      }),
      {
        type: "object",
        properties: { list: { type: "array", items: { type: "string" } }, n: { type: "integer" } },
        required: ["list"],
      },
    );
  });

  it("leave a property that is called `type` alone", () => {
    const out = client.toJsonSchema({
      type: "OBJECT",
      properties: { type: { type: "STRING", description: "Kind" } },
    }) as any;
    assert.equal(out.properties.type.type, "string");
  });
});
