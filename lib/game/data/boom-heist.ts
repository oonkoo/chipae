// Tuning knobs and the map for Boom Heist (design/gdd/boom-heist-core.md).
// Gameplay values live here, never inline in logic code.

export const BOOM_HEIST_CONFIG = {
  gameType: "boom-heist",
  minPlayers: 2,
  /** One van per corner — a fifth seat has nowhere fair to start. */
  maxPlayers: 4,
  /** The vault seals at the end of this turn; loot still in a bag is lost. */
  turns: 14,
  stepsPerTurn: 3,
  /** Turns a bomb survives: 2 = it blows at the end of the turn after it's laid. */
  bombFuseTurns: 2,
  /** Cells a blast reaches in each direction. */
  bombRange: 2,
  /** Share of a blasted thief's bag that spills, rounded up. */
  blastDropShare: 0.5,
  /** Most loot one pickpocket can take. */
  pickpocketMax: 2,
  crateCoinChance: 0.6,
  crateCoinValue: 1,
  /** Turn clock. The first turn is longer: people are reading the board. */
  turnMs: 30_000,
  firstTurnMs: 60_000,
  /** Added to the clock so watching the last turn play out costs no thinking time. */
  playbackMs: 3_500,
  /** Client-side pacing when only CPUs are left to plan. */
  botDelayMsMin: 800,
  botDelayMsMax: 1_600,
  /** Spreads out the clients that all see the same deadline pass. */
  turnJitterMaxMs: 1_000,
} as const;

/** How CPUs weigh things. Judgement, not rules — safe to tune freely. */
export const BOOM_HEIST_BOT = {
  /** Head home once carrying this much. */
  bankAt: 6,
  /** Spare turns to leave for the trip home. */
  homeMarginTurns: 1,
  /** A rival carrying this much is worth a bomb. */
  ambushBag: 4,
  ambushRange: 2,
  ambushChance: 0.5,
  /** Small loot further than this isn't worth delaying the vault for. */
  smallLootRange: 3,
  /** Loot worth crossing the map for. */
  bigLootValue: 3,
} as const;

export const BOARD_WIDTH = 11;
export const CELL_COUNT = BOARD_WIDTH * BOARD_WIDTH;

/**
 * One quarter of the map, centre lines included. It is mirrored both ways, so
 * every corner starts from exactly the same position.
 *
 *   .  floor     P  pillar (indestructible)    c  crate    w  vault wall
 *   1, 3, 8      floor with loot worth that much
 */
const QUARTER = [
  ".....1",
  ".P.P.c",
  "..1c..",
  ".PcPww",
  "...w33",
  "1c.w38",
] as const;

export type Terrain = "." | "P" | "c" | "w";

const fold = (n: number) => (n >= QUARTER.length ? BOARD_WIDTH - 1 - n : n);

/** The opening board: terrain as one character per cell, and the loot on it. */
export function openingMap(): {
  terrain: Terrain[];
  loot: { cell: number; value: number }[];
} {
  const terrain: Terrain[] = [];
  const loot: { cell: number; value: number }[] = [];
  for (let cell = 0; cell < CELL_COUNT; cell++) {
    const mark = QUARTER[fold(Math.floor(cell / BOARD_WIDTH))][fold(cell % BOARD_WIDTH)];
    const value = Number(mark);
    if (value > 0) loot.push({ cell, value });
    terrain.push(value > 0 ? "." : (mark as Terrain));
  }
  return { terrain, loot };
}

const last = BOARD_WIDTH - 1;
/** Van corners in seat order. Two players start diagonally opposite. */
export const HOMES: readonly number[] = [
  last * BOARD_WIDTH,
  last,
  last * BOARD_WIDTH + last,
  0,
];
