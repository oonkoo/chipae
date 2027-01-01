"use client";

import { useEffect, useState } from "react";
import { RiTimeLine } from "@remixicon/react";
import { cn } from "@/lib/utils";

/** Close enough to the end that it's worth a change of colour. */
const URGENT_SECONDS = 10;

/**
 * Seconds left in the turn. Counts down to a deadline the server set, so it
 * can't drift, and renders nothing until mounted: the server has no business
 * guessing what the viewer's clock says.
 */
export function TurnClock({
  until,
  className,
  urgentClassName = "text-destructive",
}: {
  /** Epoch ms. */
  until: number;
  className?: string;
  urgentClassName?: string;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  if (now === null) return null;
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 font-mono text-sm tabular-nums",
        className,
        seconds <= URGENT_SECONDS && urgentClassName
      )}
    >
      <RiTimeLine className="size-4" aria-hidden />
      <span className="sr-only">Time left: </span>
      {seconds}s
    </span>
  );
}
