import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DAY_MS,
  GLOBAL_EPISODES,
  GLOBAL_SERVERS,
  needsGlobalIgnore,
} from "../src/helpers/ai/grudgeRules";
import { extractMarkers } from "../src/helpers/ai/memoryText";
import {
  HURT_SECONDS,
  IGNORE_STEPS_SECONDS,
  ignoreSecondsFor,
  levelOf,
  type MoodState,
  stepMood,
} from "../src/helpers/ai/moodRules";
import { rolesAllow } from "../src/helpers/ai/roles";
import { normalizeGlobalConfig } from "../src/types/helpers/AiSchema";

const NOW = 1_800_000_000_000;
const none = { offended: false, forgive: false };
const rude = { offended: true, forgive: false };
const sorry = { offended: false, forgive: true };

describe("mood ladder", () => {
  it("starts at ease and gets hurt by the first offence", () => {
    const first = stepMood(null, rude, NOW, 1);
    assert.equal(first.event, "hurt");
    assert.equal(levelOf(first.state, NOW), "hurt");
    assert.equal(first.state?.hurtUntil, NOW + HURT_SECONDS * 1000);
  });

  it("warns on the second offence and ignores on the third", () => {
    const first = stepMood(null, rude, NOW, 1);
    const second = stepMood(first.state, rude, NOW + 1000, 1);
    assert.equal(second.event, "warned");
    assert.equal(levelOf(second.state, NOW + 1000), "hurt");

    const third = stepMood(second.state, rude, NOW + 2000, 1);
    assert.equal(third.event, "ignore");
    assert.equal(levelOf(third.state, NOW + 2000), "ignoring");
    assert.equal(third.state?.ignoreUntil, NOW + 2000 + IGNORE_STEPS_SECONDS[0] * 1000);
  });

  it("takes only one step per answer", () => {
    // Both markers in one answer: the stricter one wins before it gets here, so one step is all
    // a single answer can move.
    const first = stepMood(null, rude, NOW, 1);
    assert.equal(first.state?.offences, 1);
  });

  it("comes back as hurt, one offence short, when the ignoring is over", () => {
    let state: MoodState | null = null;
    for (let i = 0; i < 3; i++) state = stepMood(state, rude, NOW, 1).state;
    const later = NOW + IGNORE_STEPS_SECONDS[0] * 1000 + 1;
    assert.equal(levelOf(state, later), "hurt");

    const again = stepMood(state, rude, later, 2);
    assert.equal(again.event, "ignore");
    assert.equal(again.state?.ignoreUntil, later + IGNORE_STEPS_SECONDS[1] * 1000);
  });

  it("forgives an apology, but only while she is hurt", () => {
    const hurt = stepMood(null, rude, NOW, 1).state;
    const forgiven = stepMood(hurt, sorry, NOW + 1000, 1);
    assert.equal(forgiven.event, "forgiven");
    assert.equal(forgiven.state, null);

    assert.equal(stepMood(null, sorry, NOW, 1).event, "none");
  });

  it("does nothing while she is ignoring", () => {
    let state: MoodState | null = null;
    for (let i = 0; i < 3; i++) state = stepMood(state, rude, NOW, 1).state;
    assert.equal(stepMood(state, sorry, NOW + 1000, 1).event, "none");
    assert.equal(stepMood(state, rude, NOW + 1000, 1).event, "none");
    assert.equal(levelOf(state, NOW + 1000), "ignoring");
  });

  it("lets being hurt pass by itself", () => {
    const hurt = stepMood(null, rude, NOW, 1).state;
    assert.equal(levelOf(hurt, NOW + HURT_SECONDS * 1000 + 1), "normal");
  });

  it("ignores for longer each time, up to the last step", () => {
    assert.equal(ignoreSecondsFor(1), IGNORE_STEPS_SECONDS[0]);
    assert.equal(ignoreSecondsFor(2), IGNORE_STEPS_SECONDS[1]);
    assert.equal(ignoreSecondsFor(4), IGNORE_STEPS_SECONDS[3]);
    assert.equal(ignoreSecondsFor(40), IGNORE_STEPS_SECONDS[3]);
    assert.equal(ignoreSecondsFor(0), IGNORE_STEPS_SECONDS[0]);
  });
});

describe("mood markers", () => {
  it("are taken out of the answer", () => {
    const parsed = extractMarkers("Fine. [[offended]]");
    assert.equal(parsed.text, "Fine.");
    assert.equal(parsed.offended, true);
    assert.equal(parsed.forgive, false);
  });

  it("accept a reason, which is dropped", () => {
    const parsed = extractMarkers("Okay, thanks. [[forgive: they said sorry]]");
    assert.equal(parsed.text, "Okay, thanks.");
    assert.equal(parsed.forgive, true);
  });

  it("let taking offence beat making up when both are written", () => {
    const parsed = extractMarkers("Hm. [[forgive]] [[offended]]");
    assert.equal(parsed.offended, true);
    assert.equal(parsed.forgive, false);
  });

  it("cut off a marker the token limit left unfinished", () => {
    const parsed = extractMarkers("Hello there. [[offen");
    assert.equal(parsed.text, "Hello there. [[offen");
    const cut = extractMarkers("Hello there. [[offended");
    assert.equal(cut.text, "Hello there.");
  });

  it("keep working next to the memory markers", () => {
    const parsed = extractMarkers("Nice. [[remember: likes cats]] [[forgive]]");
    assert.deepEqual(parsed.remember, ["likes cats"]);
    assert.equal(parsed.forgive, true);
    assert.equal(parsed.text, "Nice.");
  });
});

describe("general ignore", () => {
  const at = (days: number, guildId: string | null) => ({
    guildId,
    createdAt: new Date(NOW - days * DAY_MS),
  });
  const now = new Date(NOW);

  it("needs episodes on enough different servers", () => {
    assert.equal(needsGlobalIgnore([at(1, "a"), at(2, "b")], null, now), false);
    assert.equal(needsGlobalIgnore([at(1, "a"), at(2, "b"), at(3, "c")], null, now), true);
    assert.equal(GLOBAL_SERVERS, 3);
  });

  it("counts many episodes on one server too", () => {
    const six = Array.from({ length: GLOBAL_EPISODES }, (_, i) => at(i + 1, "a"));
    assert.equal(needsGlobalIgnore(six, null, now), true);
    assert.equal(needsGlobalIgnore(six.slice(1), null, now), false);
  });

  it("forgets episodes older than a month", () => {
    assert.equal(needsGlobalIgnore([at(31, "a"), at(32, "b"), at(33, "c")], null, now), false);
  });

  it("counts only the episodes after the last general ignore", () => {
    const old = [at(10, "a"), at(11, "b"), at(12, "c")];
    const last = new Date(NOW - 5 * DAY_MS);
    assert.equal(needsGlobalIgnore(old, last, now), false);
    assert.equal(needsGlobalIgnore([...old, at(1, "d"), at(2, "e"), at(3, "f")], last, now), true);
  });
});

describe("roles of the AI", () => {
  const settings = (roles_allow: string[], roles_deny: string[]) => ({ roles_allow, roles_deny });

  it("let everyone in when nothing is set", () => {
    assert.equal(rolesAllow(settings([], []), [], false), true);
  });

  it("let in only the allowed roles when there are some", () => {
    assert.equal(rolesAllow(settings(["a"], []), ["b"], false), false);
    assert.equal(rolesAllow(settings(["a"], []), ["a", "b"], false), true);
  });

  it("keep out a denied role, and a denial beats an allowance", () => {
    assert.equal(rolesAllow(settings([], ["x"]), ["x"], false), false);
    assert.equal(rolesAllow(settings(["a"], ["x"]), ["a", "x"], false), false);
  });

  it("never stop an administrator", () => {
    assert.equal(rolesAllow(settings(["a"], ["x"]), ["x"], true), true);
  });
});

describe("global configuration", () => {
  it("ignores a quota saved for the earlier models", () => {
    const config = normalizeGlobalConfig({
      quota: {
        "31b": { rpm: 10, rpd: 14400, tpm: 15000 },
        "26b": { rpm: 10, rpd: 14400, tpm: 15000 },
      },
    });
    assert.equal(config.quota.rpm, 1000);
    assert.equal(config.quota.tpm, 1000000);
  });

  it("takes a saved quota that is in range and drops one that is not", () => {
    const config = normalizeGlobalConfig({ quota: { rpm: 300, rpd: 5, tpm: 0 } });
    assert.equal(config.quota.rpm, 300);
    assert.equal(config.quota.rpd, 5);
    assert.equal(config.quota.tpm, 1000000);
  });
});
