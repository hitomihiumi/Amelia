import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actionOutcomes,
  continuationTargets,
  findEntryTrigger,
  randomBranchCount,
} from "../src/helpers/custom/scenarioFlow";
import type { ScenarioCustom } from "../src/types/helpers/Action";

function scenario(partial: Partial<ScenarioCustom>): ScenarioCustom {
  return {
    id: "s1",
    name: "Scenario",
    enabled: true,
    trigger: { type: "button", componentId: "btn" },
    steps: [],
    ...partial,
  };
}

test("a role toggle ends as added or removed", () => {
  assert.deepEqual(actionOutcomes({ type: "toggle_role", roleId: "1" }), ["added", "removed"]);
});

test("a random step has one outcome per branch, within the limits", () => {
  assert.deepEqual(actionOutcomes({ type: "random", branches: 3 }), ["1", "2", "3"]);
  assert.equal(randomBranchCount({ branches: 1 }), 2);
  assert.equal(randomBranchCount({ branches: 99 }), 5);
  assert.equal(randomBranchCount({}), 2);
});

test("other actions have no outcomes", () => {
  assert.deepEqual(actionOutcomes({ type: "reply", content: "hi" }), []);
});

test("outcome links and extra trigger starts are never fallen into", () => {
  const targets = continuationTargets(
    scenario({
      steps: [
        { id: "a", order: 0, action: { type: "toggle_role" }, onOutcome: { added: "b" } },
        { id: "b", order: 1, action: { type: "reply" } },
        { id: "c", order: 2, action: { type: "reply" } },
      ],
      extraTriggers: [{ id: "t", type: "modal_submit", componentId: "m", stepId: "c" }],
    }),
  );
  assert.deepEqual([...targets].sort(), ["b", "c"]);
});

test("an extra trigger finds its scenario and start step", () => {
  const scenarios = [
    scenario({
      id: "off",
      enabled: false,
      extraTriggers: [{ id: "x", type: "button", componentId: "b2", stepId: "a" }],
      steps: [{ id: "a", order: 0, action: { type: "reply" } }],
    }),
    scenario({
      id: "on",
      steps: [{ id: "a", order: 0, action: { type: "reply" } }],
      extraTriggers: [
        { id: "gone", type: "button", componentId: "b2", stepId: "deleted" },
        { id: "ok", type: "button", componentId: "b2", stepId: "a" },
      ],
    }),
  ];
  const found = findEntryTrigger(scenarios, "button", "b2");
  assert.equal(found?.scenario.id, "on");
  assert.equal(found?.trigger.id, "ok");
  assert.equal(findEntryTrigger(scenarios, "modal_submit", "b2"), undefined);
});
