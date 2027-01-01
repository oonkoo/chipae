"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { PRESENCE } from "@/lib/presence-rules";

/**
 * Keep saying "still here" while this page is open (ADR-0007). Beats again the
 * moment a phone wakes or a tab comes back to the front; if that turns out to
 * bring somebody back from away, refreshes so they see the table as it is.
 */
export function useAttendance(lobbyId: string): void {
  const router = useRouter();
  useEffect(() => {
    let stopped = false;
    const beat = async () => {
      try {
        const response = await fetch(`/api/lobby/${lobbyId}/here`, { method: "POST" });
        if (!response.ok || stopped) return;
        const { wasAway } = (await response.json()) as { wasAway: boolean };
        if (wasAway) router.refresh();
      } catch {
        // Offline. The next beat will say so, or won't.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void beat();
    };
    void beat();
    const timer = setInterval(beat, PRESENCE.beatMs);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [lobbyId, router]);
}
