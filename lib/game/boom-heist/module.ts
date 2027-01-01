import type { GameModule, Standing } from "@/lib/game/module";
import { BOOM_HEIST_CONFIG } from "@/lib/game/data/boom-heist";
import { choosePlan } from "@/lib/game/boom-heist/bot";
import {
  applyPlan,
  applyQuit,
  boomMoveSchema,
  dealGame,
  parseState,
  restartClock,
  standingsOrder,
  unplanned,
  viewFor,
  type BoomMove,
  type BoomState,
  type BoomView,
} from "@/lib/game/boom-heist/rules";

// Boom Heist as a platform game module (ADR-0005). An adapter and nothing
// more — every rule lives in rules.ts.

function standings(state: BoomState): Standing[] {
  return standingsOrder(state).map((p) => ({
    memberId: p.id,
    detail: p.quit ? "Walked away" : `${p.van} loot in the van`,
    eliminated: p.quit,
  }));
}

export const boomHeistModule: GameModule<BoomState, BoomView, BoomMove> = {
  id: BOOM_HEIST_CONFIG.gameType,
  moveSchema: boomMoveSchema,
  parseState,
  deal: (memberIds, ctx) => dealGame(memberIds, ctx.now),
  viewFor,
  apply: (state, memberId, move, ctx) => applyPlan(state, memberId, move, ctx, choosePlan),
  quit: (state, memberId, ctx) => applyQuit(state, memberId, ctx, choosePlan),

  /** A human who ran out of time stands still — nobody plays their hand for them. */
  botMove(state, memberId, ctx) {
    if (unplanned(state)[0]?.id !== memberId) return null;
    const plan = ctx.humans?.includes(memberId)
      ? { bomb: false, path: [] }
      : choosePlan(state, memberId, ctx);
    return { kind: "plan", turn: state.turn, ...plan };
  },

  /**
   * Everyone plans at once, so "the seat on the clock" is the first one still
   * to lock in: the seat the platform asks to move things along.
   */
  currentMemberId: (state) => unplanned(state)[0]?.id ?? null,

  waitingOn: (state) => unplanned(state).map((p) => p.id),

  winnerId: (state) => state.winnerId,
  standings,
  turnExpired: (state, now) => !state.winnerId && now >= state.turnExpiresAt,
  restartClock,
};
