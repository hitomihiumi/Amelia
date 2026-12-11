import { MarriageCard } from "../../src/helpers/canvas/MarriageCard";
import { defaultDisplayOptions } from "../../src/types/helpers";

const out = process.argv[2] ?? "marriageCard.png";
const avatar = process.argv[3] ?? "https://i.pinimg.com/736x/2d/d4/46/2dd446aad6d78e6f549a8d6572f0aa1d.jpg";

new MarriageCard({
  left: { avatar, name: "Dispersion", username: "hitomihiumi" },
  right: { avatar, name: "Mayari", username: "dime0w" },
  labels: {
    title: "Married",
    since: "Since",
    sinceValue: "11 December 2026",
    togetherValue: "1y 2mo 3d",
    next: "Next milestone: 500 days",
    nextValue: "412 / 500",
  },
  progress: (412 - 365) / (730 - 365),
  displayOptions: { ...defaultDisplayOptions.profile, color: null, bio: null, icons: [] },
})
  .render()
  .then((buffer) => {
    require("fs").writeFileSync(out, buffer);
    process.exit(0);
  });
