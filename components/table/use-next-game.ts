"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { beginNextGame } from "@/lib/actions/games";

/** The next game and when it starts, as the server saw it while rendering. */
export type NextGame = {
  gameId: string;
  name: string;
  /** Epoch ms, on the server's clock. */
  startsAt: number;
  /** The server's clock at that moment, to cancel out a wrong one here. */
  serverNow: number;
};

const TICK_MS = 200;
/** Spreads out everyone whose countdown ends at the same instant. */
const JITTER_MS = 300;
const RETRY_MS = 1_500;
const TRIES = 4;

/**
 * Count down to the next game and start it at zero. Seconds left, or null when
 * nothing is coming (or we've only just rendered).
 *
 * There's no server clock, so every player's browser asks; the server checks
 * the time and lets exactly one of them deal (ADR-0007). `watchOnly` is for a
 * screen with no seat, which counts but never asks.
 */
export function useNextGame(
  lobbyId: string,
  next: NextGame | null,
  { watchOnly = false }: { watchOnly?: boolean } = {}
): number | null {
  const router = useRouter();
  const [left, setLeft] = useState<{ startsAt: number; seconds: number } | null>(null);
  const startsAt = next?.startsAt ?? null;
  const serverNow = useRef(0);
  useEffect(() => {
    serverNow.current = next?.serverNow ?? 0;
  });

  useEffect(() => {
    if (startsAt === null) return;
    const skew = serverNow.current - Date.now();
    const remaining = () => Math.max(0, startsAt - (Date.now() + skew));
    const ticker = setInterval(
      () => setLeft({ startsAt, seconds: Math.ceil(remaining() / 1000) }),
      TICK_MS
    );

    let retry: ReturnType<typeof setTimeout> | undefined;
    const begin = (tries: number) => {
      void beginNextGame(lobbyId).then((result) => {
        router.refresh();
        if (!result.ok && tries > 1) retry = setTimeout(() => begin(tries - 1), RETRY_MS);
      });
    };
    const start = watchOnly
      ? undefined
      : setTimeout(() => begin(TRIES), remaining() + Math.random() * JITTER_MS);
    return () => {
      clearInterval(ticker);
      clearTimeout(start);
      clearTimeout(retry);
    };
  }, [startsAt, lobbyId, watchOnly, router]);

  return left !== null && left.startsAt === startsAt ? left.seconds : null;
}
