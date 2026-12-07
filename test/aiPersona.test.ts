import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildSystemPrompt } from "../src/helpers/ai/persona";

const base = {
  guildName: "Test Server",
  channelName: "general",
  languageName: "Russian",
  speakerName: "Dana",
  now: new Date("2026-12-08T12:00:00Z"),
};

describe("system prompt", () => {
  it("starts with Amelia's own personality and ends with the hard rules", () => {
    const prompt = buildSystemPrompt(base);
    assert.ok(prompt.startsWith("You are Amelia"));
    assert.ok(prompt.includes("Test Server"));
    assert.ok(prompt.trimEnd().includes("Rules that always apply"));
    assert.ok(prompt.lastIndexOf("Rules that always apply") > prompt.indexOf("Situation:"));
  });

  it("has no place for instructions of a server", () => {
    assert.ok(
      !buildSystemPrompt({ ...base, longTermMemory: true }).includes("Additional instructions"),
    );
  });

  it("leaves out feelings when the server has moods switched off", () => {
    const prompt = buildSystemPrompt({ ...base, moods: false, hurt: { offences: 1 } });
    assert.ok(!prompt.includes("[[offended]]"));
    assert.ok(!prompt.includes("You are hurt by"));
  });

  it("explains the markers when moods are on, and says nothing of being hurt at ease", () => {
    const prompt = buildSystemPrompt({ ...base, moods: true });
    assert.ok(prompt.includes("[[offended]]"));
    assert.ok(prompt.includes("[[forgive]]"));
    assert.ok(!prompt.includes("You are hurt by"));
  });

  it("tells the bot who it is hurt by and warns on the last step", () => {
    const hurt = buildSystemPrompt({ ...base, moods: true, hurt: { offences: 1 } });
    assert.ok(hurt.includes("You are hurt by Dana"));
    assert.ok(!hurt.includes("last warning"));

    const last = buildSystemPrompt({ ...base, moods: true, hurt: { offences: 2 } });
    assert.ok(last.includes("last warning"));
  });

  it("keeps the hard rules after everything else", () => {
    const prompt = buildSystemPrompt({
      ...base,
      moods: true,
      hurt: { offences: 2 },
      longTermMemory: true,
    });
    const rules = prompt.indexOf("Rules that always apply");
    assert.ok(rules > prompt.indexOf("You are hurt by"));
    assert.ok(rules > prompt.indexOf("Long-term memory:"));
  });
});
