"use client";

import { advanceBot, submitMove } from "@/lib/actions/games";
import type { BoomView } from "@/lib/game/boom-heist/rules";
import type { BoardMember } from "@/components/game/types";
import { BoomHeistTable } from "./table";

/** The Boom Heist table, wired to this lobby's server actions. */
export function BoomHeistBoard({
  lobbyId,
  view,
  members,
}: {
  lobbyId: string;
  view: BoomView;
  members: BoardMember[];
}) {
  return (
    <BoomHeistTable
      view={view}
      members={members}
      onPlan={async (move) => {
        const result = await submitMove(lobbyId, move);
        return result.ok ? null : result.error;
      }}
      onAdvance={() => void advanceBot(lobbyId)}
    />
  );
}
