import { describe, expect, it } from "vitest";
import type { MoveContext } from "@/lib/game/module";
import {
  BOARD_WIDTH,
  BOOM_HEIST_CONFIG as CONFIG,
  HOMES,
} from "@/lib/game/data/boom-heist";
import { boomHeistModule as game } from "@/lib/game/boom-heist/module";
import {
  blastCells,
  dangerCells,
  dealGame,
  pathsFrom,
  type BoomState,
  type Plan,
} from "@/lib/game/boom-heist/rules";

// Boom Heist rules (design/gdd/boom-heist-core.md > Acceptance Criteria).

const NOW = 1_760_000_000_000;
const A = "ana";
const B = "ben";
const C = "cleo";
const D = "dev";
const at = (x: number, y: number) => y * BOARD_WIDTH + x;

function seeded(seed: number): () => number {
  let value = seed;
  return () => (value = (value * 1664525 + 1013904223) % 4294967296) / 4294967296;
}

const ctx = (humans: string[], over: Partial<MoveContext> = {}): MoveContext => ({
  random: seeded(1), now: NOW, humans, ...over,
});

/** An empty room, so a test sees only what it sets up. */
function room(ids = [A, B], set: (s: BoomState) => void = () => {}): BoomState {
  const state = dealGame(ids, NOW);
  state.terrain = state.terrain.map(() => ".");
  // Far from everyone: keeps the "nothing left to steal" ending away.
  state.loot = [{ cell: at(5, 5), value: 1 }];
  set(state);
  return state;
}

const seat = (s: BoomState, id: string) => s.players.find((p) => p.id === id)!;

/** Every listed seat is human; the turn resolves once all have planned. */
function play(state: BoomState, plans: Record<string, Partial<Plan>>, over: Partial<MoveContext> = {}) {
  const ids = Object.keys(plans);
  const context = ctx(ids, over);
  for (const id of ids) {
    const result = game.apply(
      state, id, { kind: "plan", turn: state.turn, bomb: false, path: [], ...plans[id] }, context
    );
    if (!result.ok) throw new Error(result.error);
    state = result.state;
  }
  return state;
}

describe("the map", () => {
  it("gives every corner the same start", () => {
    const state = dealGame([A, B, C, D], NOW);
    const shape = HOMES.map((home) =>
      [...pathsFrom(state, home).values()].map((p) => p.length).join()
    );
    expect(new Set(shape).size).toBe(1);
  });

  it("starts with the vault closed", () => {
    const state = dealGame([A, B], NOW);
    expect(pathsFrom(state, HOMES[0]).has(at(5, 5))).toBe(false);
  });

  it("starts two players diagonally opposite", () => {
    expect(HOMES.slice(0, 2)).toEqual([at(0, 10), at(10, 0)]);
  });
});

describe("planning", () => {
  it("waits for every human, in any order", () => {
    const state = room();
    const move = { kind: "plan" as const, turn: 1, bomb: false, path: [] };
    const first = game.apply(state, B, move, ctx([A, B]));
    expect(first.ok && first.state.turn).toBe(1);
    const second = first.ok && game.apply(first.state, A, move, ctx([A, B]));
    expect(second && second.ok && second.state.turn).toBe(2);
  });

  it("lets a human change their plan while the table waits", () => {
    const context = ctx([A, B]);
    const plan = (path: number[]) => ({ kind: "plan" as const, turn: 1, bomb: false, path });
    const first = game.apply(room(), A, plan([at(0, 9)]), context);
    const second = first.ok && game.apply(first.state, A, plan([at(1, 10)]), context);
    expect(second && second.ok && seat(second.state, A).plan?.path).toEqual([at(1, 10)]);
  });

  it("never shows a rival's plan, only that they're ready", () => {
    const result = game.apply(
      room(), A, { kind: "plan", turn: 1, bomb: true, path: [at(0, 9)] }, ctx([A, B])
    );
    if (!result.ok) throw new Error(result.error);
    const view = game.viewFor(result.state, B);
    expect(view.seats.find((s) => s.memberId === A)?.ready).toBe(true);
    expect(JSON.stringify(view)).not.toContain('"path"');
    expect(view.bombs).toEqual([]);
    expect(game.viewFor(result.state, A).you?.plan?.path).toEqual([at(0, 9)]);
  });

  it("fills CPU plans as soon as the last human locks in", () => {
    const result = game.apply(
      room([A, B, C]), A, { kind: "plan", turn: 1, bomb: false, path: [] }, ctx([A])
    );
    expect(result.ok && result.state.turn).toBe(2);
  });

  it.each([
    ["a jump", { path: [at(0, 8)] }, /one tile/],
    ["a wall", { path: [at(1, 10)] }, /in the way/],
    ["a late plan", { turn: 2 }, /already played/],
    ["stepping back onto your own bomb", { bomb: true, path: [at(0, 9), at(0, 10)] }, /in the way/],
  ])("refuses %s", (_, over, error) => {
    const state = room([A, B], (s) => { s.terrain[at(1, 10)] = "c"; });
    const result = game.apply(
      state, A, { kind: "plan", turn: 1, bomb: false, path: [], ...over }, ctx([A, B])
    );
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(error) });
  });

  it("allows one live bomb each", () => {
    const state = room([A, B], (s) => { s.bombs = [{ cell: at(5, 8), ownerId: A, fuse: 2 }]; });
    expect(() => play(state, { [A]: { bomb: true }, [B]: {} })).toThrow(/hasn't gone off/);
  });
});

describe("the turn clock", () => {
  it("stands a timed-out human still and plays the turn", () => {
    const state = room([A, B, C]);
    const late = ctx([A, B], { now: state.turnExpiresAt });
    expect(game.turnExpired!(state, state.turnExpiresAt - 1)).toBe(false);
    expect(game.turnExpired!(state, state.turnExpiresAt)).toBe(true);
    const move = game.botMove(state, A, late)!;
    expect(move.path).toEqual([]);
    const result = game.apply(state, A, move, late);
    expect(result.ok && result.state.turn).toBe(2);
    expect(result.ok && seat(result.state, B).cell).toBe(seat(state, B).cell);
  });
});

describe("loot", () => {
  it("is banked only on your own corner", () => {
    const state = room([A, B], (s) => {
      seat(s, A).cell = at(0, 8);
      s.loot.push({ cell: at(0, 9), value: 3 });
    });
    const next = play(state, { [A]: { path: [at(0, 9), at(0, 10)] }, [B]: {} });
    expect(seat(next, A)).toMatchObject({ bag: 0, van: 3 });
    expect(next.last?.banks).toEqual([{ step: 2, id: A, value: 3 }]);
  });

  it("goes to the lighter bag when two arrive together", () => {
    const state = room([A, B], (s) => {
      Object.assign(seat(s, A), { cell: at(3, 5), bag: 2 });
      seat(s, B).cell = at(7, 5);
      s.loot = [{ cell: at(5, 5), value: 8 }];
    });
    const next = play(state, {
      [A]: { path: [at(4, 5), at(5, 5)] },
      [B]: { path: [at(6, 5), at(5, 5)] },
    });
    expect(next.last?.grabs).toEqual([{ step: 2, id: B, cell: at(5, 5), value: 8 }]);
    // ...and sharing the tile then lets the poorer one pick a pocket.
    expect(next.last?.pickpockets).toEqual([{ id: A, fromId: B, value: 2 }]);
    expect(seat(next, A).bag).toBe(4);
  });
});

describe("bombs", () => {
  it("blow at the end of the turn they're laid, sparing whoever got clear", () => {
    const state = play(room(), {
      [A]: { bomb: true, path: [at(0, 9), at(0, 8), at(0, 7)] },
      [B]: {},
    });
    expect(state.last?.bombs).toEqual([{ cell: at(0, 10), ownerId: A }]);
    expect(state.last?.blast).toContain(at(0, 10));
    expect(state.bombs).toEqual([]);
    expect(seat(state, A).stunned).toBe(false);
  });

  it("catch the thief who laid one and didn't get clear", () => {
    const state = play(room(), { [A]: { bomb: true, path: [at(0, 9)] }, [B]: {} });
    expect(state.last?.hits).toEqual([{ id: A, dropped: 0 }]);
  });

  it("catch a rival who walks into one they couldn't see", () => {
    const state = room([A, B], (s) => {
      seat(s, A).cell = at(5, 5);
      Object.assign(seat(s, B), { cell: at(8, 5), bag: 4 });
    });
    const next = play(state, {
      [A]: { bomb: true, path: [at(5, 4), at(4, 4)] },
      [B]: { path: [at(7, 5)] },
    });
    expect(next.last?.hits).toEqual([{ id: B, dropped: 2 }]);
  });

  it("are stopped by pillars and absorbed by the first wall", () => {
    const { terrain } = room([A, B], (s) => {
      s.terrain[at(6, 5)] = "P";
      s.terrain[at(4, 5)] = "w";
    });
    expect(blastCells(terrain, at(5, 5)).sort((a, b) => a - b)).toEqual(
      [at(5, 3), at(5, 4), at(4, 5), at(5, 5), at(5, 6), at(5, 7)]
    );
  });

  it("set each other off", () => {
    const state = room([A, B], (s) => {
      s.bombs = [
        { cell: at(5, 5), ownerId: A, fuse: 1 },
        { cell: at(7, 5), ownerId: B, fuse: 2 },
      ];
    });
    expect(dangerCells(state).has(at(9, 5))).toBe(true);
  });

  it("spill half the bag and cost the next turn, but never stun-lock", () => {
    const state = room([A, B], (s) => {
      Object.assign(seat(s, A), { cell: at(3, 3), bag: 5 });
      s.bombs = [{ cell: at(3, 3), ownerId: B, fuse: 1 }];
    });
    const hit = play(state, { [A]: {}, [B]: {} });
    expect(seat(hit, A)).toMatchObject({ bag: 2, stunned: true });
    expect(hit.loot).toContainEqual({ cell: at(3, 3), value: 3 });
    expect(hit.last?.hits).toEqual([{ id: A, dropped: 3 }]);

    // Dazed seats are ready already, so the table waits only for the other.
    hit.bombs = [{ cell: at(3, 3), ownerId: B, fuse: 1 }];
    const after = game.apply(hit, B, { kind: "plan", turn: 2, bomb: false, path: [] }, ctx([A, B]));
    expect(after.ok && after.state.turn).toBe(3);
    expect(after.ok && seat(after.state, A)).toMatchObject({ bag: 2, stunned: false });
  });

  it("carry on when the whole table is dazed", () => {
    const state = room([A, B], (s) => {
      seat(s, A).cell = seat(s, B).cell = at(3, 3);
      s.bombs = [{ cell: at(3, 3), ownerId: B, fuse: 1 }];
    });
    const next = play(state, { [A]: {}, [B]: {} });
    expect(next.turn).toBe(3);
    expect(game.currentMemberId(next)).not.toBeNull();
  });
});

describe("the end", () => {
  it("counts the van and not the bag", () => {
    const state = room([A, B], (s) => {
      s.turn = CONFIG.turns;
      seat(s, A).van = 2;
      Object.assign(seat(s, B), { cell: at(3, 3), van: 1, bag: 20 });
    });
    const next = play(state, { [A]: {}, [B]: {} });
    expect(next.winnerId).toBe(A);
    expect(game.standings(next).map((s) => s.memberId)).toEqual([A, B]);
    expect(game.currentMemberId(next)).toBeNull();
  });

  it("hands a two-player heist to whoever stays", () => {
    const result = game.quit(room(), A, ctx([A, B]));
    expect(result.ok && result.state.winnerId).toBe(B);
  });

  it("doesn't leave the table waiting for someone who quit", () => {
    const planned = game.apply(
      room([A, B, C]), A, { kind: "plan", turn: 1, bomb: false, path: [] }, ctx([A, B, C])
    );
    const withB = planned.ok && game.apply(
      planned.state, B, { kind: "plan", turn: 1, bomb: false, path: [] }, ctx([A, B, C])
    );
    const result = withB && withB.ok && game.quit(withB.state, C, ctx([A, B, C]));
    expect(result && result.ok && result.state.turn).toBe(2);
  });
});

describe("match shape over 400 seeded CPU matches", () => {
  const ids = [A, B, C, D];
  const matches = Array.from({ length: 400 }, (_, seed) => {
    const c: MoveContext = { random: seeded(seed * 7919 + 1), now: NOW };
    let state = game.deal(ids, c);
    let cracked = 0;
    while (!state.winnerId) {
      const id = game.currentMemberId(state)!;
      const result = game.apply(state, id, game.botMove(state, id, c)!, c);
      if (!result.ok) throw new Error(result.error);
      state = result.state;
      if (!cracked && state.last?.broken.some((b) => b.kind === "w")) cracked = state.last.turn;
    }
    return { state, cracked };
  });
  const share = (n: number) => n / matches.length;

  it("always cracks the vault with time to rob it", () => {
    expect(Math.max(...matches.map((m) => m.cracked))).toBeLessThanOrEqual(6);
    expect(Math.min(...matches.map((m) => m.cracked))).toBeGreaterThan(0);
  });

  it("gets real loot home", () => {
    const winning = matches.map((m) => seat(m.state, m.state.winnerId!).van);
    expect(winning.reduce((a, b) => a + b) / winning.length).toBeGreaterThan(8);
  });

  it("favours no corner", () => {
    for (const id of ids) {
      const wins = share(matches.filter((m) => m.state.winnerId === id).length);
      expect(wins).toBeGreaterThan(0.18);
      expect(wins).toBeLessThan(0.32);
    }
  });
});
