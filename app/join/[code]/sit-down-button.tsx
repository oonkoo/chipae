"use client";

import { useState, useTransition } from "react";
import { joinLobbyByCode, type JoinResult } from "@/lib/actions/lobbies";
import { Button } from "@/components/ui/button";

export function SitDownButton({
  code,
  full,
  as,
}: {
  code: string;
  full: boolean;
  /** Who you'd sit down as, or null if we'd be making you a name. */
  as: string | null;
}) {
  const [problem, setProblem] = useState<Extract<JoinResult, { ok: false }> | null>(null);
  const [pending, startTransition] = useTransition();

  function sit(leaveOther: boolean) {
    startTransition(async () => {
      // Success redirects to the table, so only a problem comes back.
      const result = await joinLobbyByCode(code, { leaveOther });
      if (result && !result.ok) setProblem(result);
    });
  }

  if (full) {
    return <p className="text-foreground">Every seat is taken. Try again when somebody leaves.</p>;
  }
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <Button
        size="xl"
        className="h-14 w-full max-w-xs text-xl"
        disabled={pending}
        onClick={() => sit(problem?.seatedElsewhere ?? false)}
      >
        {pending
          ? "Pulling up a chair…"
          : problem?.seatedElsewhere
            ? "Leave it and sit here"
            : "Sit down"}
      </Button>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {problem
          ? problem.error
          : as
            ? `as ${as}`
            : "No account needed. We'll give you a name."}
      </p>
    </div>
  );
}
