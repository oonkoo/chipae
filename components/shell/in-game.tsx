"use client";

import { createContext, useContext } from "react";
import { usePathname } from "next/navigation";
import type { NotificationSummary } from "@/lib/notifications";

/** Games play full screen — the shell steps aside on these routes (ADR-0004). */
export function isGameRoute(pathname: string): boolean {
  return /^\/lobby\/[^/]+\/game/.test(pathname);
}

/** Renders its children everywhere except inside a game. */
export function HideInGame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return isGameRoute(pathname) ? null : children;
}

type ShellViewer = {
  userId: string;
  notifications: NotificationSummary;
};

const ShellViewerContext = createContext<ShellViewer | null>(null);

/**
 * Hands the shell's own data to in-game chrome, which can't lean on the top
 * bar it hides. The layout already fetched it — the game page re-renders on
 * every move, so it shouldn't pay for the same query twice.
 */
export function ShellViewerProvider({
  userId,
  notifications,
  children,
}: ShellViewer & { children: React.ReactNode }) {
  return (
    <ShellViewerContext.Provider value={{ userId, notifications }}>
      {children}
    </ShellViewerContext.Provider>
  );
}

/** The signed-in viewer as the shell sees them, or null outside the shell. */
export function useShellViewer(): ShellViewer | null {
  return useContext(ShellViewerContext);
}
