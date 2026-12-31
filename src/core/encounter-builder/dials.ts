import type { Band } from "../encounters/types";
import type { CatalogCreature } from "./catalog";
import { nextCrXp, readBuild, type BuildRead } from "./read";
import type { BuilderState, Condition, MonsterLine } from "./state";

export type DialKind = "numbers" | "hp" | "terrain" | "lair";

export interface Snapshot {
  totalXp: number;
  band: Band;
  enemyCount: number;
  totalHp?: number;
}

/** A suggested change with its effect worked out. It never applies itself: `next` is a copy. */
export interface Dial {
  id: string;
  kind: DialKind;
  title: string;
  change: string;
  before: Snapshot;
  after: Snapshot;
  driversAdded: string[];
  driversCleared: string[];
  onTarget: boolean;
  next: BuilderState;
}

interface Candidate {
  id: string;
  kind: DialKind;
  title: string;
  change: string;
  next: BuilderState;
  /** Which way the change pushes: used to filter by where the fight stands. */
  push: "harder" | "easier" | "either";
}

const COVER_TEXT = "+2 AC and Dexterity saving throws (SRD 5.2.1)";
const NO_XP_CHANGE = "XP and the band do not change.";

function snapshot(read: BuildRead): Snapshot {
  const s: Snapshot = {
    totalXp: read.rating.totalXp,
    band: read.rating.band,
    enemyCount: read.enemyCount,
  };
  if (read.totalHp !== undefined) s.totalHp = read.totalHp;
  return s;
}

// The XP total is already in the before and after lines, so its driver is left out.
const summaries = (read: BuildRead) =>
  read.rating.drivers.filter((d) => d.id !== "xp-vs-budget").map((d) => d.summary);

const withMonsters = (s: BuilderState, monsters: MonsterLine[]): BuilderState => ({
  ...s,
  monsters,
});

const replaceLine = (s: BuilderState, i: number, line: MonsterLine): BuilderState =>
  withMonsters(
    s,
    s.monsters.map((m, at) => (at === i ? line : { ...m })),
  );

const copyLines = (s: BuilderState): MonsterLine[] => s.monsters.map((m) => ({ ...m }));

export { nextCrXp };

function hasCondition(s: BuilderState, name: string): boolean {
  return s.conditions.some((c) => c.name.trim().toLowerCase() === name.toLowerCase());
}

function candidates(
  state: BuilderState,
  catalog: readonly CatalogCreature[],
  read: BuildRead,
): Candidate[] {
  const out: Candidate[] = [];
  const known = (i: number) => read.lines[i]?.from !== "unknown" && read.lines[i] !== undefined;

  // Numbers: one more or one fewer of a creature with known XP.
  state.monsters.forEach((m, i) => {
    const line = read.lines[i];
    if (!line || !known(i)) return;
    if (m.count < 99) {
      out.push({
        id: `numbers:more:${m.name}`,
        kind: "numbers",
        title: `Add one ${line.name}`,
        change: `${line.name}: ${line.count} becomes ${line.count + 1}, ${line.xpEach ?? 0} XP more.`,
        next: replaceLine(state, i, { ...m, count: line.count + 1 }),
        push: "harder",
      });
    }
    if (line.count > 1) {
      out.push({
        id: `numbers:fewer:${m.name}`,
        kind: "numbers",
        title: `Take away one ${line.name}`,
        change: `${line.name}: ${line.count} becomes ${line.count - 1}, ${line.xpEach ?? 0} XP less.`,
        next: replaceLine(state, i, { ...m, count: line.count - 1 }),
        push: "easier",
      });
    } else if (state.monsters.length > 1) {
      out.push({
        id: `numbers:fewer:${m.name}`,
        kind: "numbers",
        title: `Take out ${line.name}`,
        change: `${line.name} leaves the fight, ${line.xpEach ?? 0} XP less.`,
        next: withMonsters(
          state,
          copyLines(state).filter((_, at) => at !== i),
        ),
        push: "easier",
      });
    }
  });

  // Numbers: a vault creature that is not in the fight yet.
  const present = new Set(state.monsters.map((m) => m.name.trim().toLowerCase()));
  for (const c of catalog) {
    // Two notes can share a name: the builder uses the first, so offer it once.
    if (present.has(c.name.toLowerCase())) continue;
    present.add(c.name.toLowerCase());
    out.push({
      id: `numbers:add:${c.name}`,
      kind: "numbers",
      title: `Add one ${c.name}`,
      change: `${c.name} joins the fight.`,
      next: withMonsters(state, [...copyLines(state), { name: c.name, count: 1 }]),
      push: "harder",
    });
  }

  // HP: halfway from the stat block to the hit dice maximum or minimum.
  state.monsters.forEach((m, i) => {
    const c = read.lines[i]?.creature;
    if (!c || c.statHp === undefined) return;
    const current = m.hp ?? c.statHp;
    if (c.hpRange) {
      const targets = [
        ["tougher", c.hpRange.max],
        ["frailer", c.hpRange.min],
      ] as const;
      for (const [dir, limit] of targets) {
        const hp = Math.round((c.statHp + limit) / 2);
        // A homebrew stat block can sit outside its own hit dice: keep the word honest.
        if (dir === "tougher" ? hp <= current : hp >= current) continue;
        out.push({
          id: `hp:${dir}:${m.name}`,
          kind: "hp",
          title: dir === "tougher" ? `Make ${c.name} tougher` : `Make ${c.name} frailer`,
          change: `HP for each ${c.name} goes from ${current} to ${hp}, halfway from the stat block's ${c.statHp} to the hit dice ${dir === "tougher" ? "maximum" : "minimum"} of ${limit}. ${NO_XP_CHANGE}`,
          next: replaceLine(state, i, { ...m, hp }),
          push: dir === "tougher" ? "harder" : "easier",
        });
      }
    }
    if (m.hp !== undefined && m.hp !== c.statHp) {
      const { hp: _drop, ...rest } = m;
      void _drop;
      out.push({
        id: `hp:reset:${m.name}`,
        kind: "hp",
        title: `Back to the stat block HP for ${c.name}`,
        change: `HP for each ${c.name} goes from ${m.hp} back to ${c.statHp}. ${NO_XP_CHANGE}`,
        next: replaceLine(state, i, rest),
        push: "either",
      });
    }
  });

  // Terrain: an entry the DM can edit or remove. XP does not change.
  const addCondition = (
    id: string,
    push: Candidate["push"],
    title: string,
    c: Condition,
    change: string,
  ) => {
    if (hasCondition(state, title)) return;
    out.push({
      id,
      kind: "terrain",
      title,
      change,
      next: { ...state, conditions: [...state.conditions.map((x) => ({ ...x })), c] },
      push,
    });
  };
  addCondition(
    "terrain:cover-monsters",
    "harder",
    "Half cover for the monsters",
    {
      name: "Half cover for the monsters",
      text: `Half cover gives ${COVER_TEXT}.`,
      favours: "monsters",
    },
    `Adds half cover for the monsters: ${COVER_TEXT}. XP does not change.`,
  );
  addCondition(
    "terrain:cover-party",
    "easier",
    "Half cover for the characters",
    {
      name: "Half cover for the characters",
      text: `Half cover gives ${COVER_TEXT}.`,
      favours: "party",
    },
    `Adds half cover for the characters: ${COVER_TEXT}. XP does not change.`,
  );
  addCondition(
    "terrain:difficult",
    "either",
    "Difficult terrain",
    { name: "Difficult terrain", text: "Moving through it costs extra movement.", favours: "both" },
    "Adds difficult terrain, which slows everyone. XP does not change.",
  );

  // Lair: one CR step higher, as SRD lair stat blocks count it.
  state.monsters.forEach((m, i) => {
    const line = read.lines[i];
    const c = line?.creature;
    if (!line || !c || c.lairActions.length === 0) return;
    if (m.inLair) {
      const { inLair: _a, lairXp: _b, ...rest } = m;
      void _a;
      void _b;
      out.push({
        id: `lair:${m.name}`,
        kind: "lair",
        title: `Fight ${c.name} outside its lair`,
        change: `${c.name} is counted at its normal XP again.`,
        next: replaceLine(state, i, rest),
        push: "either",
      });
    } else if (line.cr !== undefined && known(i)) {
      const xp = nextCrXp(line.cr);
      // A lair never lowers the XP: with no higher figure there is nothing to offer.
      if (xp === undefined || line.xpEach === undefined || xp <= line.xpEach) return;
      out.push({
        id: `lair:${m.name}`,
        kind: "lair",
        title: `Fight ${c.name} in its lair`,
        change: `${c.name} fights in its lair and counts one CR step higher, as SRD lair stat blocks do: ${line.xpEach ?? 0} XP each becomes ${xp}.`,
        next: replaceLine(state, i, { ...m, inLair: true }),
        push: "either",
      });
    }
  });
  return out;
}

/**
 * Up to `max` suggested changes, each worked out by applying it to a copy and rating again.
 * Under target: changes that make it harder without passing the top of the window. Over: changes
 * that make it easier. On target: changes that stay on target. The state is never mutated.
 */
export function suggestDials(
  state: BuilderState,
  catalog: readonly CatalogCreature[],
  max = 6,
): Dial[] {
  const before = readBuild(state, catalog);
  const { target } = before;
  if (!target || before.rating.party.size === 0) return [];
  const mode = before.offTarget < 0 ? "under" : before.offTarget > 0 ? "over" : "on";
  const onWindow = (xp: number) => xp > target.above && xp <= target.upTo;

  interface Scored {
    dial: Dial;
    candidate: Candidate;
    rank: [number, number, number];
  }
  const scored: Scored[] = [];
  const noFight = state.monsters.length === 0;
  candidates(state, catalog, before).forEach((candidate, order) => {
    // With nobody to fight, only a creature to add is a change worth showing.
    if (noFight && candidate.kind !== "numbers") return;
    const after = readBuild(candidate.next, catalog);
    const xp = after.rating.totalXp;
    const xp0 = before.rating.totalXp;
    if (candidate.id.startsWith("numbers:add:")) {
      const added = after.lines[after.lines.length - 1];
      if (!added || added.from === "unknown") return;
    }
    const changesXp = candidate.kind === "numbers" || candidate.kind === "lair";
    if (changesXp) {
      if (mode === "under" && !(xp > xp0 && xp <= target.upTo)) return;
      if (mode === "over" && !(xp < xp0)) return;
      if (mode === "on" && !onWindow(xp)) return;
    } else if (candidate.kind === "hp") {
      if (candidate.push === "harder" && mode === "over") return;
      if (candidate.push === "easier" && mode === "under") return;
    } else if (candidate.kind === "terrain") {
      if (candidate.push === "harder" && mode === "over") return;
      if (candidate.push === "easier" && mode === "under") return;
      if (candidate.id === "terrain:difficult" && mode !== "on") return;
    }
    const was = new Set(summaries(before));
    const now = new Set(summaries(after));
    const dial: Dial = {
      id: candidate.id,
      kind: candidate.kind,
      title: candidate.title,
      change: candidate.change,
      before: snapshot(before),
      after: snapshot(after),
      driversAdded: [...now].filter((s) => !was.has(s)),
      driversCleared: [...was].filter((s) => !now.has(s)),
      // With an unknown XP the total is a minimum, so no change can promise the target.
      onTarget: onWindow(xp) && xp !== before.rating.totalXp && after.rating.complete,
      next: candidate.next,
    };
    const distance = Math.abs(after.offTarget);
    scored.push({ dial, candidate, rank: [onWindow(xp) ? 0 : 1, distance, order] });
  });

  const byRank = (a: Scored, b: Scored) =>
    a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2];
  scored.sort(byRank);

  // At most two vault creatures to add, so the list is not all "add a creature".
  let adds = 0;
  const pool = scored.filter((s) => {
    if (!s.dial.id.startsWith("numbers:add:")) return true;
    adds++;
    return adds <= 2;
  });

  const picked = new Set<Scored>();
  for (const kind of ["numbers", "hp", "terrain", "lair"] as const) {
    const best = pool.find((s) => s.dial.kind === kind);
    if (best && picked.size < max) picked.add(best);
  }
  for (const s of pool) if (picked.size < max) picked.add(s);
  return [...picked].sort(byRank).map((s) => s.dial);
}
