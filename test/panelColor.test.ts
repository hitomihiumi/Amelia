import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parsePanelColor } from "../src/helpers/panelColor";

describe("parsePanelColor", () => {
  test("reads a stored hex colour", () => {
    assert.equal(parsePanelColor("#5865F2"), 0x5865f2);
    assert.equal(parsePanelColor("#000000"), 0);
  });

  test("treats everything else as not set", () => {
    for (const value of [null, undefined, "", "5865f2", "#fff", "red"]) {
      assert.equal(parsePanelColor(value), null);
    }
  });
});
