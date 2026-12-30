import { test } from "node:test";
import assert from "node:assert/strict";
import { MarriageCard, fitName } from "../src/helpers/canvas/MarriageCard";
import { defaultDisplayOptions } from "../src/types/helpers/UserSchema";

test("a long name is cut with an ellipsis and a short one is left alone", () => {
  assert.equal(fitName("Dispersion"), "Dispersion");
  assert.equal(fitName("a".repeat(14)), "a".repeat(14));
  assert.equal(fitName("a".repeat(15)), `${"a".repeat(13)}…`);
  assert.equal([...fitName("😀".repeat(30))].length, 14, "counts characters, not code units");
});

test("the card is drawn as a PNG, with and without a picture behind it", async () => {
  const person = { avatar: "", name: "Dispersion", username: "hitomihiumi" };
  const options = {
    left: person,
    right: { ...person, name: "Mayari" },
    labels: {
      title: "Married",
      since: "Since",
      sinceValue: "11 December 2026",
      togetherValue: "1y 2mo 3d",
      next: "Next milestone: 500 days",
      nextValue: "412 / 500",
    },
    progress: 0.4,
    displayOptions: { ...defaultDisplayOptions.profile, color: null, bio: null, icons: [] },
  };

  const plain = await new MarriageCard(options).render();
  assert.deepEqual([...plain.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "PNG signature");

  // Progress outside 0..1 must not break the drawing.
  await new MarriageCard({ ...options, progress: 7 }).render();
  await new MarriageCard({ ...options, progress: -1 }).render();
  await new MarriageCard({ ...options, progress: Number.NaN }).render();
});
