import { z } from "zod";
import type {
  GameModule,
  MoveContext,
  Standing,
  Transition,
} from "@/lib/game/module";
import { NUNO_CONFIG } from "@/lib/game/data/nuno";
import {
  NUNO_COLORS,
  applyDraw,
  applyPass,
  applyPlay,
  applyQuit,
  applyUnoCall,
  chooseAwayMove,
  chooseBotMove,
  currentPlayer,
  dealGame,
  parseState,
  restartClock,
  stampClock,
  turnHasExpired,
  viewFor,
  type NunoState,
  type NunoView,
} from "@/lib/game/nuno/rules";

// Nuno as a platform game module (ADR-0005). This file is an adapter and
// nothing more — every rule still lives in rules.ts, which stays free of
// platform concepts and is what tests/nuno-rules.test.ts exercises.

/** The wire format for a Nuno move. Clients send this; the server parses it. */
export const nunoMoveSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("play"),
    cardId: z.string().min(1).max(64),
    chosenColor: z.enum(NUNO_COLORS).optional(),
    declareUno: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("draw") }),
  z.object({ kind: z.literal("pass") }),
  z.object({ kind: z.literal("callUno") }),
]);
export type NunoMove = z.infer<typeof nunoMoveSchema>;

/** Placements once the hand is over; live seats rank by cards left. */
function standings(state: NunoState): Standing[] {
  const order = state.placements
    ? state.placements.map((p) => p.memberId)
    : // Mid-hand (an abandoned game): fewest cards ranks highest, and
      // anyone who quit drops below everyone still holding cards.
      [...state.players]
        .sort((a, b) => {
          if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
          return a.hand.length - b.hand.length;
        })
        .map((p) => p.id);

  return order.map((memberId) => {
    const placement = state.placements?.find((p) => p.memberId === memberId);
    const seat = state.players.find((p) => p.id === memberId);
    const cardsLeft = placement?.cardsLeft ?? seat?.hand.length ?? 0;
    const eliminated = placement?.eliminated ?? seat?.eliminated ?? false;
    return {
      memberId,
      detail: eliminated
        ? "quit"
        : cardsLeft === 0
          ? "went out"
          : `${cardsLeft} ${cardsLeft === 1 ? "card" : "cards"} left`,
      eliminated,
    };
  });
}

function applyMove(
  state: NunoState,
  memberId: string,
  move: NunoMove,
  ctx: MoveContext
): Transition<NunoState> {
  switch (move.kind) {
    case "play":
      return applyPlay(
        state,
        memberId,
        move.cardId,
        { chosenColor: move.chosenColor, declareUno: move.declareUno === true },
        // ctx.random is not optional in any of these: a penalty or a +4 can
        // empty the deck, which reshuffles the discard pile mid-move, and
        // that shuffle must come from the injected RNG or seeded replays
        // diverge (ADR-0005 Amendment 1).
        ctx.random
      );
    case "draw":
      return applyDraw(state, memberId, ctx.random);
    case "pass":
      return applyPass(state, memberId);
    case "callUno":
      return applyUnoCall(state, memberId);
  }
}

/** The rules know nothing of time; the clock is stamped on here. */
function clocked(
  before: NunoState,
  result: Transition<NunoState>,
  now: number
): Transition<NunoState> {
  return result.ok
    ? { ok: true, state: stampClock(before, result.state, now) }
    : result;
}

export const nunoModule: GameModule<NunoState, NunoView, NunoMove> = {
  id: NUNO_CONFIG.gameType,
  moveSchema: nunoMoveSchema,
  parseState,
  deal: (memberIds, ctx) =>
    stampClock(null, dealGame(memberIds, ctx.random), ctx.now),
  viewFor,

  apply: (state, memberId, move, ctx) =>
    clocked(state, applyMove(state, memberId, move, ctx), ctx.now),

  quit: (state, memberId, ctx) =>
    clocked(state, applyQuit(state, memberId), ctx.now),

  botMove(state, memberId, ctx) {
    if (state.winnerId) return null;
    if (currentPlayer(state).id !== memberId) return null;
    // A person who isn't there gets the careful version, not the CPU.
    const move = ctx.humans?.includes(memberId)
      ? chooseAwayMove(state, ctx.random)
      : chooseBotMove(state, ctx.random);
    // Neither forgets to call it.
    return move.kind === "play" ? { ...move, declareUno: true } : move;
  },

  currentMemberId: (state) =>
    state.winnerId ? null : (currentPlayer(state)?.id ?? null),

  winnerId: (state) => state.winnerId,

  standings,

  turnExpired: turnHasExpired,
  restartClock,
};
