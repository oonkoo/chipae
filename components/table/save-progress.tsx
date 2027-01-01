"use client";

import { useState, useSyncExternalStore } from "react";
import { RegisterLink } from "@kinde-oss/kinde-auth-nextjs/components";
import { Button } from "@/components/ui/button";

// Asking a guest to make an account (ADR-0007): only once they have something
// to lose, at most once a day, three times in all, and never in the way.

const KEY = "chipae:save-progress-asked";
const DAY_MS = 24 * 60 * 60 * 1000;
const MOST_ASKS = 3;
/** Finished games before there's anything worth keeping. */
const WORTH_KEEPING = 3;

type Asked = { times: number; at: number };

function readAsked(): Asked {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Asked | null;
    return parsed ?? { times: 0, at: 0 };
  } catch {
    // No storage: say we've asked enough, rather than ask every time.
    return { times: MOST_ASKS, at: 0 };
  }
}

/** The plain link, for places a guest goes looking for it. */
export function SaveProgressLink({
  children = "Save my progress",
  ...button
}: React.ComponentProps<typeof Button>) {
  return (
    <Button nativeButton={false} {...button} render={<RegisterLink>{children}</RegisterLink>} />
  );
}

/** The gentle version, shown after a finished game. Renders nothing mostly. */
export function SaveProgressNudge({ gamesPlayed }: { gamesPlayed: number }) {
  const [dismissed, setDismissed] = useState(false);
  const due = useSyncExternalStore(
    () => () => {},
    () => {
      const asked = readAsked();
      return asked.times < MOST_ASKS && Date.now() - asked.at > DAY_MS;
    },
    () => false
  );
  if (gamesPlayed < WORTH_KEEPING || !due || dismissed) return null;

  function notNow() {
    setDismissed(true);
    try {
      const asked = readAsked();
      window.localStorage.setItem(
        KEY,
        JSON.stringify({ times: asked.times + 1, at: Date.now() })
      );
    } catch {
      // Nothing to remember it with. They won't be asked again this visit.
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 px-3 py-2.5 text-sm">
      <p className="min-w-40 flex-1 text-foreground">
        {gamesPlayed} games in. Want to keep them if you lose this phone?
      </p>
      <SaveProgressLink variant="secondary" size="sm" />
      <Button variant="ghost" size="sm" onClick={notNow}>
        Not now
      </Button>
    </div>
  );
}
