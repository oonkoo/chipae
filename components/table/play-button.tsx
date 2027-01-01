"use client";

import { useFormStatus } from "react-dom";
import { playNow } from "@/lib/actions/play";
import { Button } from "@/components/ui/button";

function Submit({ children, ...button }: React.ComponentProps<typeof Button>) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" {...button} disabled={pending || button.disabled}>
      {pending ? "Dealing…" : children}
    </Button>
  );
}

/** One tap to a running game, account or not (ADR-0007). */
export function PlayButton({
  gameId,
  children = "Play",
  ...button
}: { gameId?: string } & React.ComponentProps<typeof Button>) {
  return (
    <form action={playNow} className="contents">
      {gameId && <input type="hidden" name="game" value={gameId} />}
      <Submit {...button}>{children}</Submit>
    </form>
  );
}
