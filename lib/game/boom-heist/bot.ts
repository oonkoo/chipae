import type { MoveContext } from "@/lib/game/module";
import {
  BOARD_WIDTH,
  BOOM_HEIST_BOT as BOT,
  BOOM_HEIST_CONFIG as CONFIG,
} from "@/lib/game/data/boom-heist";
import {
  blastCells,
  dangerCells,
  neighbours,
  pathsFrom,
  type BoomState,
  type Plan,
} from "@/lib/game/boom-heist/rules";

// The CPU thief (design/gdd/boom-heist-core.md > CPU players). It plans from
// the public board only — it must never read another seat's `plan`, because
// by the time CPUs are asked, the humans have already locked theirs in.

const STAY: Plan = { bomb: false, path: [] };

function distance(a: number, b: number): number {
  return (
    Math.abs((a % BOARD_WIDTH) - (b % BOARD_WIDTH)) +
    Math.abs(Math.floor(a / BOARD_WIDTH) - Math.floor(b / BOARD_WIDTH))
  );
}

export function choosePlan(state: BoomState, memberId: string, ctx: MoveContext): Plan {
  const me = state.players.find((p) => p.id === memberId);
  if (!me || me.stunned) return STAY;

  const shuffle = (cells: number[]) =>
    cells
      .map((cell) => ({ cell, key: ctx.random() }))
      .sort((a, b) => a.key - b.key)
      .map(({ cell }) => cell);
  const paths = pathsFrom(state, me.cell, shuffle);
  const burning = dangerCells(state);
  const hasBomb = state.bombs.some((b) => b.ownerId === me.id);
  const canBomb = !hasBomb && !state.bombs.some((b) => b.cell === me.cell);
  const turnsLeft = CONFIG.turns - state.turn + 1;
  /** Nearest first: pathsFrom walks outward. */
  const near = [...paths].filter(([, path]) => path.length <= CONFIG.stepsPerTurn);

  const safePath = near.find(([cell]) => !burning.has(cell))?.[1] ?? [];

  /** As far along this path as one turn allows, never stopping in a blast. */
  const walk = (path: number[]): Plan => {
    for (let n = Math.min(CONFIG.stepsPerTurn, path.length); n >= 0; n--) {
      const end = n === 0 ? me.cell : path[n - 1];
      if (!burning.has(end)) return { bomb: false, path: path.slice(0, n) };
    }
    return { bomb: false, path: safePath };
  };

  /** Leave a bomb and get clear of it — or null if there's nowhere to go. */
  const bombAndRun = (): Plan | null => {
    if (!canBomb) return null;
    const own = new Set(blastCells(state.terrain, me.cell));
    const exit = near.find(([cell]) => !own.has(cell) && !burning.has(cell));
    return exit ? { bomb: true, path: exit[1] } : null;
  };

  const home = paths.get(me.home);
  if (me.bag > 0 && home) {
    const tripTurns = Math.ceil(home.length / CONFIG.stepsPerTurn);
    if (me.bag >= BOT.bankAt || turnsLeft <= tripTurns + BOT.homeMarginTurns) return walk(home);
  }

  const ambush = state.players.some(
    (p) =>
      p.id !== me.id && !p.quit && p.bag >= BOT.ambushBag &&
      distance(p.cell, me.cell) <= BOT.ambushRange
  );
  if (ambush && ctx.random() < BOT.ambushChance) {
    const plan = bombAndRun();
    if (plan) return plan;
  }

  const worth = (l: { value: number; path: number[] }) => l.value / (l.path.length + 2);
  const best = state.loot
    .flatMap(({ cell, value }) => {
      const path = paths.get(cell);
      return path ? [{ value, path, toss: ctx.random() }] : [];
    })
    .sort((a, b) => worth(b) - worth(a) || a.toss - b.toss)[0];
  if (best && (best.path.length <= BOT.smallLootRange || best.value >= BOT.bigLootValue)) {
    return walk(best.path);
  }

  // A bomb is ticking: stand clear of it rather than wander off.
  if (hasBomb) {
    const ticking = new Set(state.bombs.flatMap((b) => blastCells(state.terrain, b.cell)));
    const clear = near.find(([cell]) => !ticking.has(cell));
    return walk(clear?.[1] ?? []);
  }

  // Nothing worth grabbing in reach, so make a way through to something.
  for (const kind of ["w", "c"] as const) {
    const wall = [...paths].find(([cell]) => neighbours(cell).some((n) => state.terrain[n] === kind));
    if (!wall) continue;
    if (wall[1].length > 0) return walk(wall[1]);
    const plan = bombAndRun();
    if (plan) return plan;
  }

  if (best) return walk(best.path);
  return walk(me.bag > 0 && home ? home : []);
}
