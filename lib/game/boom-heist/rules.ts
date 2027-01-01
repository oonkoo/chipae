import { z } from "zod";
import type { MoveContext, Transition } from "@/lib/game/module";
import {
  BOARD_WIDTH,
  BOOM_HEIST_CONFIG as CONFIG,
  CELL_COUNT,
  HOMES,
  openingMap,
} from "@/lib/game/data/boom-heist";

// Boom Heist rules (design/gdd/boom-heist-core.md). Pure: no DB, no I/O, no
// clock, no RNG of its own — see MoveContext.
//
// A turn has two halves. Everyone *plans* in secret (a path, and maybe a
// bomb); once nobody is left to wait for, the turn *resolves* for all seats at
// once. `resolveTurn` is that second half, and it records what happened in
// `state.last` so clients can play it back.

const cellSchema = z.number().int().min(0).max(CELL_COUNT - 1);
const countSchema = z.number().int().min(0);

const planSchema = z.object({
  bomb: z.boolean(),
  path: z.array(cellSchema).max(CONFIG.stepsPerTurn),
});
export type Plan = z.infer<typeof planSchema>;

const playerSchema = z.object({
  id: z.string(),
  home: cellSchema,
  cell: cellSchema,
  /** Carried loot: lost when the vault seals. */
  bag: countSchema,
  /** Loot safe in the van: this is the score. */
  van: countSchema,
  /** Blasted last turn, so sitting this one out. */
  stunned: z.boolean(),
  quit: z.boolean(),
  /** Secret until the turn resolves. */
  plan: planSchema.nullable(),
});
export type Player = z.infer<typeof playerSchema>;

const bombSchema = z.object({
  cell: cellSchema,
  ownerId: z.string(),
  /** Turns left, counting the current one. 1 = blows at the end of this turn. */
  fuse: z.number().int().min(1),
});
export type Bomb = z.infer<typeof bombSchema>;

const lootSchema = z.object({ cell: cellSchema, value: z.number().int().min(1) });

/** What happened in one resolved turn — public, and enough to animate it. */
const turnLogSchema = z.object({
  turn: z.number().int().min(1),
  bombs: z.array(z.object({ cell: cellSchema, ownerId: z.string() })),
  walks: z.array(z.object({ id: z.string(), path: z.array(cellSchema) })),
  /** `step` 0 = before anyone moved, 1 = after the first step, and so on. */
  grabs: z.array(z.object({ step: countSchema, id: z.string(), cell: cellSchema, value: countSchema })),
  banks: z.array(z.object({ step: countSchema, id: z.string(), value: countSchema })),
  pickpockets: z.array(z.object({ id: z.string(), fromId: z.string(), value: countSchema })),
  /** Cells that caught fire; empty when nothing blew up. */
  blast: z.array(cellSchema),
  broken: z.array(z.object({ cell: cellSchema, kind: z.enum(["c", "w"]) })),
  hits: z.array(z.object({ id: z.string(), dropped: countSchema })),
});
export type TurnLog = z.infer<typeof turnLogSchema>;

const stateSchema = z.object({
  /** Moves on every applied change, so clients can key effects on it. */
  version: countSchema,
  turn: z.number().int().min(1),
  terrain: z.array(z.enum([".", "P", "c", "w"])).length(CELL_COUNT),
  loot: z.array(lootSchema),
  bombs: z.array(bombSchema),
  players: z.array(playerSchema).min(1),
  turnExpiresAt: z.number(),
  last: turnLogSchema.nullable(),
  winnerId: z.string().nullable(),
  /** Finishing order, frozen at the end because ties are broken by a coin toss. */
  placements: z.array(z.string()).nullable(),
});
export type BoomState = z.infer<typeof stateSchema>;

export const boomMoveSchema = planSchema.extend({
  kind: z.literal("plan"),
  /** The turn this was planned for, so a late plan can't land on the next one. */
  turn: z.number().int().min(1),
});
export type BoomMove = z.infer<typeof boomMoveSchema>;

export function parseState(raw: unknown): BoomState | null {
  const parsed = stateSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Opening position. Corners are dealt in seat order. */
export function dealGame(memberIds: string[], now: number): BoomState {
  return {
    version: 0,
    turn: 1,
    ...openingMap(),
    bombs: [],
    players: memberIds.map((id, seat) => ({
      id,
      home: HOMES[seat % HOMES.length],
      cell: HOMES[seat % HOMES.length],
      bag: 0,
      van: 0,
      stunned: false,
      quit: false,
      plan: null,
    })),
    turnExpiresAt: now + CONFIG.firstTurnMs,
    last: null,
    winnerId: null,
    placements: null,
  };
}

// ─── Geometry ────────────────────────────────────────────────────────────────

/** The cell one step away, or null off the edge of the board. */
function step(cell: number, dx: number, dy: number, distance = 1): number | null {
  const x = (cell % BOARD_WIDTH) + dx * distance;
  const y = Math.floor(cell / BOARD_WIDTH) + dy * distance;
  return x < 0 || y < 0 || x >= BOARD_WIDTH || y >= BOARD_WIDTH ? null : y * BOARD_WIDTH + x;
}

const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

export function neighbours(cell: number): number[] {
  return DIRECTIONS.map(([dx, dy]) => step(cell, dx, dy)).filter((c): c is number => c !== null);
}

/** The public facts movement and blasts depend on — state and view both fit. */
export type Board = Pick<BoomState, "terrain" | "bombs">;

export function isOpen(board: Board, cell: number): boolean {
  return board.terrain[cell] === "." && !board.bombs.some((b) => b.cell === cell);
}

/**
 * Shortest path to every reachable cell, nearest first; the path leaves out the
 * starting cell. `order` arranges equally good next steps (the CPU shuffles
 * them, or every CPU would lean the same way and some corners would win more).
 */
export function pathsFrom(
  board: Board,
  from: number,
  order: (cells: number[]) => number[] = (cells) => cells
): Map<number, number[]> {
  const paths = new Map<number, number[]>([[from, []]]);
  // A Map iterates entries added during the loop, which makes it the queue too.
  for (const [cell, path] of paths) {
    for (const next of order(neighbours(cell))) {
      if (!paths.has(next) && isOpen(board, next)) paths.set(next, [...path, next]);
    }
  }
  return paths;
}

/** Cells one bomb burns. Pillars stop it; the first crate or wall absorbs it. */
export function blastCells(terrain: BoomState["terrain"], cell: number): number[] {
  const cells = [cell];
  for (const [dx, dy] of DIRECTIONS) {
    for (let distance = 1; distance <= CONFIG.bombRange; distance++) {
      const next = step(cell, dx, dy, distance);
      if (next === null || terrain[next] === "P") break;
      cells.push(next);
      if (terrain[next] !== ".") break;
    }
  }
  return cells;
}

/** Bombs going off this turn, including ones set off by another blast. */
function explodingBombs(board: Board): Bomb[] {
  const going = board.bombs.filter((b) => b.fuse === 1);
  // Grows while it is being walked: each bomb may set off more.
  for (const bomb of going) {
    const burnt = new Set(blastCells(board.terrain, bomb.cell));
    for (const other of board.bombs) {
      if (burnt.has(other.cell) && !going.includes(other)) going.push(other);
    }
  }
  return going;
}

/** Every cell that burns at the end of this turn, as far as anyone can see. */
export function dangerCells(board: Board): Set<number> {
  return new Set(explodingBombs(board).flatMap((b) => blastCells(board.terrain, b.cell)));
}

// ─── Planning ────────────────────────────────────────────────────────────────

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Why this plan is illegal, or null if it's fine. */
export function planError(state: BoomState, player: Player, plan: Plan): string | null {
  if (player.stunned && (plan.bomb || plan.path.length > 0)) {
    return "You're dazed — you sit this turn out";
  }
  if (plan.bomb && state.bombs.some((b) => b.ownerId === player.id)) {
    return "Your last bomb hasn't gone off yet";
  }
  if (plan.bomb && state.bombs.some((b) => b.cell === player.cell)) {
    return "There's already a bomb here";
  }
  if (plan.path.length > CONFIG.stepsPerTurn) return "That's too far for one turn";
  let at = player.cell;
  for (const cell of plan.path) {
    if (!neighbours(at).includes(cell)) return "You can only walk one tile at a time";
    const ownBomb = plan.bomb && cell === player.cell;
    if (!isOpen(state, cell) || ownBomb) return "Something's in the way";
    at = cell;
  }
  return null;
}

/** Seats still to plan this turn. */
export function unplanned(state: BoomState): Player[] {
  return state.winnerId ? [] : state.players.filter((p) => !p.quit && !p.plan);
}

/** A full turn from now, after the table was paused. */
export function restartClock(state: BoomState, now: number): BoomState {
  return { ...state, version: state.version + 1, turnExpiresAt: now + CONFIG.turnMs };
}

/** Supplied by the module, so the rules don't depend on how CPUs think. */
export type Planner = (state: BoomState, memberId: string, ctx: MoveContext) => Plan;

const STAY: Plan = { bomb: false, path: [] };

/**
 * Lock in one seat's plan, then resolve the turn if nobody is left to wait for.
 *
 * Connected humans may plan in any order, and change their mind while the
 * table waits. CPUs plan only when asked as the seat on the clock; the rest of
 * them are filled in the moment the last human locks in.
 */
export function applyPlan(
  state: BoomState,
  memberId: string,
  move: BoomMove,
  ctx: MoveContext,
  planner: Planner
): Transition<BoomState> {
  if (state.winnerId) return fail("The heist is over");
  const player = state.players.find((p) => p.id === memberId);
  if (!player || player.quit) return fail("You're not in this heist");
  if (move.turn !== state.turn) return fail("That turn has already played out");
  const isHuman = ctx.humans?.includes(memberId) ?? false;
  if (!isHuman && unplanned(state)[0]?.id !== memberId) return fail("It's not your turn to plan");
  const plan: Plan = { bomb: move.bomb, path: move.path };
  const error = planError(state, player, plan);
  if (error) return fail(error);

  const next = structuredClone(state);
  next.version++;
  next.players.find((p) => p.id === memberId)!.plan = plan;
  settle(next, ctx, planner);
  return { ok: true, state: next };
}

/** Leave the heist. The bag is dropped where they stood; the van drives off. */
export function applyQuit(
  state: BoomState,
  memberId: string,
  ctx: MoveContext,
  planner: Planner
): Transition<BoomState> {
  const player = state.players.find((p) => p.id === memberId);
  if (!player || player.quit) return fail("You're not in this heist");
  const next = structuredClone(state);
  const leaver = next.players.find((p) => p.id === memberId)!;
  next.version++;
  if (!next.winnerId) {
    dropLoot(next, leaver.cell, leaver.bag);
    leaver.bag = 0;
  }
  leaver.quit = true;
  leaver.plan = null;
  if (next.winnerId) return { ok: true, state: next };

  const left = next.players.filter((p) => !p.quit);
  if (left.length <= 1) {
    finish(next, ctx);
  } else if (left.some((p) => ctx.humans?.includes(p.id))) {
    // The table may only have been waiting for the one who left.
    settle(next, ctx, planner);
  }
  return { ok: true, state: next };
}

/** Resolve as many turns as are ready. More than one only if all are dazed. */
function settle(state: BoomState, ctx: MoveContext, planner: Planner): void {
  while (!state.winnerId) {
    const waiting = unplanned(state);
    const humans = waiting.filter((p) => ctx.humans?.includes(p.id));
    if (humans.length > 0 && ctx.now < state.turnExpiresAt) return;
    for (const player of waiting) {
      // Someone who ran out of time stands still; they aren't played for.
      player.plan = humans.includes(player) ? STAY : planner(state, player.id, ctx);
    }
    resolveTurn(state, ctx);
    if (unplanned(state).length > 0) return;
  }
}

// ─── Resolution ──────────────────────────────────────────────────────────────

function dropLoot(state: BoomState, cell: number, value: number): void {
  if (value <= 0) return;
  const pile = state.loot.find((l) => l.cell === cell);
  if (pile) pile.value += value;
  else state.loot.push({ cell, value });
}

/** Play out every plan at once. Mutates the draft. */
function resolveTurn(state: BoomState, ctx: MoveContext): void {
  const log: TurnLog = {
    turn: state.turn, bombs: [], walks: [], grabs: [], banks: [],
    pickpockets: [], blast: [], broken: [], hits: [],
  };
  const live = state.players.filter((p) => !p.quit);
  const plans = new Map(live.map((p) => [p.id, p.plan ?? STAY]));

  // Ties go to the lighter bag, then to a coin toss made fresh each turn.
  const toss = new Map(live.map((p) => [p.id, ctx.random()]));
  const byNeed = (a: Player, b: Player) => a.bag - b.bag || toss.get(a.id)! - toss.get(b.id)!;

  const visit = (player: Player, at: number) => {
    const index = state.loot.findIndex((l) => l.cell === player.cell);
    if (index >= 0) {
      const [{ value }] = state.loot.splice(index, 1);
      player.bag += value;
      log.grabs.push({ step: at, id: player.id, cell: player.cell, value });
    }
    if (player.bag > 0 && player.cell === player.home) {
      log.banks.push({ step: at, id: player.id, value: player.bag });
      player.van += player.bag;
      player.bag = 0;
    }
  };

  // 1. Bombs go down.
  for (const player of live) {
    if (!plans.get(player.id)!.bomb) continue;
    state.bombs.push({ cell: player.cell, ownerId: player.id, fuse: CONFIG.bombFuseTurns });
    log.bombs.push({ cell: player.cell, ownerId: player.id });
  }

  // 2. Standing still picks up what's underfoot; then everyone walks in step.
  for (const player of [...live].sort(byNeed)) {
    if (!player.stunned && plans.get(player.id)!.path.length === 0) visit(player, 0);
  }
  for (let i = 0; i < CONFIG.stepsPerTurn; i++) {
    const moved = live.filter((p) => plans.get(p.id)!.path[i] !== undefined);
    for (const player of moved) player.cell = plans.get(player.id)!.path[i];
    for (const player of moved.sort(byNeed)) visit(player, i + 1);
  }
  for (const player of live) {
    const { path } = plans.get(player.id)!;
    if (path.length > 0) log.walks.push({ id: player.id, path });
  }

  // 3. Ending on a richer thief's tile picks their pocket.
  for (const thief of [...live].sort(byNeed)) {
    if (thief.stunned) continue;
    const mark = live
      .filter((p) => p !== thief && p.cell === thief.cell && p.bag > thief.bag)
      .sort((a, b) => b.bag - a.bag)[0];
    if (!mark) continue;
    const value = Math.min(CONFIG.pickpocketMax, mark.bag);
    mark.bag -= value;
    thief.bag += value;
    log.pickpockets.push({ id: thief.id, fromId: mark.id, value });
  }

  // 4. Bombs go off. Anyone already dazed is spared, so nobody is stun-locked.
  const going = explodingBombs(state);
  const burnt = new Set(going.flatMap((b) => blastCells(state.terrain, b.cell)));
  log.blast = [...burnt];
  state.bombs = state.bombs
    .filter((b) => !going.includes(b))
    .map((b) => ({ ...b, fuse: b.fuse - 1 }));
  for (const cell of burnt) {
    const kind = state.terrain[cell];
    if (kind !== "c" && kind !== "w") continue;
    state.terrain[cell] = ".";
    log.broken.push({ cell, kind });
    if (kind === "c" && ctx.random() < CONFIG.crateCoinChance) {
      dropLoot(state, cell, CONFIG.crateCoinValue);
    }
  }
  for (const player of live) {
    const hit = !player.stunned && burnt.has(player.cell);
    player.stunned = hit;
    if (!hit) continue;
    const dropped = Math.ceil(player.bag * CONFIG.blastDropShare);
    player.bag -= dropped;
    dropLoot(state, player.cell, dropped);
    log.hits.push({ id: player.id, dropped });
  }

  state.last = log;
  const nothingLeft =
    state.loot.length === 0 &&
    live.every((p) => p.bag === 0) &&
    !state.terrain.includes("c");
  if (state.turn >= CONFIG.turns || nothingLeft) {
    finish(state, ctx);
    return;
  }
  state.turn++;
  state.turnExpiresAt = ctx.now + CONFIG.turnMs + CONFIG.playbackMs;
  // A dazed seat has nothing to decide, so the table never waits for one.
  for (const player of live) player.plan = player.stunned ? STAY : null;
}

/** Van first, then the bag they nearly got out, then a coin toss. */
function finish(state: BoomState, ctx: MoveContext): void {
  const ranked = state.players.map((p) => ({ p, toss: ctx.random() }));
  ranked.sort(
    (a, b) =>
      Number(a.p.quit) - Number(b.p.quit) ||
      b.p.van - a.p.van ||
      b.p.bag - a.p.bag ||
      a.toss - b.toss
  );
  for (const player of state.players) player.plan = null;
  state.placements = ranked.map(({ p }) => p.id);
  state.winnerId = state.placements[0];
}

/** Finishing order, or the order it would be if the vault sealed now. */
export function standingsOrder(state: BoomState): Player[] {
  const { placements } = state;
  return [...state.players].sort(
    (a, b) =>
      // Quitting after the finish doesn't rewrite the result.
      (placements ? placements.indexOf(a.id) - placements.indexOf(b.id) : 0) ||
      Number(a.quit) - Number(b.quit) ||
      b.van - a.van ||
      b.bag - a.bag
  );
}

// ─── View ────────────────────────────────────────────────────────────────────

/** What one seat may know: everything on the board, but only their own plan. */
export function viewFor(state: BoomState, memberId: string | null) {
  const you = state.players.find((p) => p.id === memberId);
  return {
    version: state.version,
    turn: state.turn,
    turns: CONFIG.turns as number,
    terrain: state.terrain,
    loot: state.loot,
    bombs: state.bombs,
    seats: state.players.map((p) => ({
      memberId: p.id,
      home: p.home,
      cell: p.cell,
      bag: p.bag,
      van: p.van,
      stunned: p.stunned,
      quit: p.quit,
      /** That they've locked in is public; what they chose is not. */
      ready: p.plan !== null,
    })),
    turnExpiresAt: state.turnExpiresAt,
    last: state.last,
    winnerId: state.winnerId,
    you: you && !you.quit ? { memberId: you.id, plan: you.plan } : null,
  };
}
export type BoomView = ReturnType<typeof viewFor>;
