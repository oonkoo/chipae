"use client";

import { useFormStatus } from "react-dom";
import { GameCover } from "@/components/game-cover";
import { playNow } from "@/lib/actions/play";
import type { GameDefinition } from "@/lib/game/catalog";

/** A game's cover that deals it. One tap, and you're in (ADR-0007). */
export function PlayGameCard({ game }: { game: GameDefinition }) {
  return (
    <form action={playNow}>
      <input type="hidden" name="game" value={game.id} />
      <Card game={game} />
    </form>
  );
}

function Card({ game }: { game: GameDefinition }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-label={`Play ${game.name}`}
      className="group block w-full cursor-pointer overflow-hidden rounded-2xl border border-primary/30 transition-colors outline-none hover:border-primary/70 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <GameCover
        game={game}
        className="aspect-[16/10] transition-transform duration-300 group-hover:scale-[1.02]"
        caption={
          <span className="text-xs text-white/70">{pending ? "Dealing…" : game.tagline}</span>
        }
      />
    </button>
  );
}
