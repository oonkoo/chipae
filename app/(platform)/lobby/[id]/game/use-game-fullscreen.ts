"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

// "off" once the player turns full screen off from the game menu — then it
// stays off for later games too. Esc only leaves it for this one.
const PREF_KEY = "chipae:game-fullscreen";

function optedOut(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) === "off";
  } catch {
    return false;
  }
}

function rememberChoice(on: boolean) {
  try {
    if (on) localStorage.removeItem(PREF_KEY);
    else localStorage.setItem(PREF_KEY, "off");
  } catch {
    // Storage blocked: the choice simply isn't remembered.
  }
}

function enter() {
  // Rejection (no gesture, or the browser said no) leaves the immersive
  // layout in place, which is the fallback anyway.
  void document.documentElement
    .requestFullscreen({ navigationUI: "hide" })
    .catch(() => {});
}

function exit() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}

function subscribe(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

const noSubscribe = () => () => {};
const isActive = () => document.fullscreenElement !== null;
const isSupported = () => document.fullscreenEnabled === true;
const onServer = () => false;

/**
 * Real browser full screen for the game surface.
 *
 * Browsers only grant full screen inside a user gesture, so "automatic"
 * means the player's first tap or click on the game. It ends when they leave
 * the game. iPhone Safari has no element full screen at all — there the
 * chrome-free layout is the whole effect, and `supported` is false so the
 * menu doesn't offer a toggle that can't work.
 */
export function useGameFullscreen() {
  const supported = useSyncExternalStore(noSubscribe, isSupported, onServer);
  const active = useSyncExternalStore(subscribe, isActive, onServer);

  useEffect(() => {
    if (!document.fullscreenEnabled || optedOut()) return;
    function onFirstTap(event: PointerEvent) {
      // A tap into the chat box shouldn't fight the on-screen keyboard;
      // wait for one on the game itself.
      if (
        event.target instanceof Element &&
        event.target.closest("input, textarea, [contenteditable]")
      ) {
        return;
      }
      window.removeEventListener("pointerup", onFirstTap, true);
      if (!document.fullscreenElement) enter();
    }
    window.addEventListener("pointerup", onFirstTap, true);
    return () => window.removeEventListener("pointerup", onFirstTap, true);
  }, []);

  // Leaving the game leaves full screen with it.
  useEffect(() => exit, []);

  const toggle = useCallback(() => {
    if (document.fullscreenElement) {
      rememberChoice(false);
      exit();
    } else {
      rememberChoice(true);
      enter();
    }
  }, []);

  return { supported, active, toggle };
}

export type GameFullscreen = ReturnType<typeof useGameFullscreen>;
