import type { CatalogCreature } from "../../src/core/encounter-builder/catalog";
import {
  emptyState,
  type BuilderState,
  type PartyPick,
} from "../../src/core/encounter-builder/state";

// Four characters at level 3. SRD budget per character at level 3: Low 150, Moderate 225, High 400.
// Party: Low 600, Moderate 900, High 1600. The default aim is high: the window is (900, 1600].
export const party: PartyPick[] = ["A", "B", "C", "D"].map((name) => ({
  name,
  level: 3,
  in: true,
}));

export const catalog: CatalogCreature[] = [
  {
    name: "Bandit",
    path: "b.md",
    cr: 0.125,
    statHp: 11,
    hpRange: { min: 4, max: 18 },
    lairActions: [],
  }, // 25 XP
  {
    name: "Captain",
    path: "c.md",
    cr: 2,
    statHp: 52,
    hpRange: { min: 30, max: 70 },
    lairActions: [],
  }, // 450 XP
  { name: "Guard", path: "g.md", cr: 0.25, lairActions: [] }, // 50 XP
  { name: "Wyrm", path: "w.md", cr: 5, statHp: 100, lairActions: ["Tremor"] }, // 1800 XP, lair CR 6 = 2300
  {
    name: "Homebrew",
    path: "h.md",
    estimate: {
      cr: 1,
      reasoning: [],
      assumptions: [],
      estimate: { cr: 1, reasoning: ["Estimated, not published: CR 1."] },
    }, // CR 1 = 200 XP
    lairActions: [],
  },
];

export const build = (over: Partial<BuilderState> = {}): BuilderState => ({
  ...emptyState(party, null),
  ...over,
});
