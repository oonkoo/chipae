"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RiDoorOpenLine } from "@remixicon/react";
import {
  GameOverModal,
  type GameStanding,
} from "@/components/game/game-over-modal";
import { useLobbyChannel } from "@/lib/realtime/client";
import type { LobbyEvent } from "@/lib/realtime/events";
import { Button } from "@/components/ui/button";
import { GameBoard } from "@/components/game/boards";
import type { BoardMember } from "@/components/game/types";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "../lobby-chat";
import { GameChat } from "./game-chat";
import { useGameFullscreen } from "./use-game-fullscreen";

// How long a new message shows in the folded chat box.
const PEEK_MS = 4000;

/**
 * Full-screen game surface: the board owns the screen, and the game's chat
 * folds down to a single input docked under it (see `GameChat`). The shell's
 * chrome steps aside on this route, and real browser full screen starts on
 * the first tap. Quitting eliminates you from the hand but keeps your lobby
 * seat; remaining humans play on.
 *
 * Nothing here is drawn over the board: each game positions its own pieces
 * against the board's edges, so every bit of chrome gets a grid cell of its
 * own instead.
 *
 * Game-agnostic by design (ADR-0004/0005) — the standings and the winner
 * are computed server-side by the game's module, so this shell never reads
 * game state.
 */
export function GameScreen({
  lobbyId,
  gameType,
  gameName,
  gameLogo,
  view,
  members,
  hostId,
  yourMemberId,
  yourUsername,
  winnerId,
  standings,
  youEliminated,
  initialMessages,
}: {
  lobbyId: string;
  gameType: string;
  gameName: string;
  gameLogo?: string | null;
  /** The module's per-viewer projection; only the board reads it. */
  view: unknown;
  members: BoardMember[];
  hostId: string;
  yourMemberId: string | null;
  /** Your own messages never count as unread. */
  yourUsername: string;
  winnerId: string | null;
  /** Finishing order, winner first, already decorated with identities. */
  standings: GameStanding[];
  youEliminated: boolean;
  initialMessages: ChatMessage[];
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [peek, setPeek] = useState<ChatMessage | null>(null);
  // Dismissing keeps you on the finished table instead of bouncing out.
  const [resultDismissed, setResultDismissed] = useState(false);
  // The realtime handler is long-lived; it reads open/closed from here.
  const chatOpenRef = useRef(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const frameRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fullscreen = useGameFullscreen();
  useVisibleViewportFrame(frameRef);

  const onEvent = useCallback(
    (event: LobbyEvent) => {
      if (event.type === "chat-message") {
        if (event.scope !== "game") return; // lounge chat lives elsewhere
        setMessages((prev) =>
          prev.some((m) => m.id === event.id)
            ? prev
            : [...prev.slice(-99), event]
        );
        // Folded: count it and flash it inside the chat box — never over
        // the board.
        if (!chatOpenRef.current && event.username !== yourUsername) {
          setUnread((n) => n + 1);
          setPeek(event);
          clearTimeout(peekTimer.current);
          peekTimer.current = setTimeout(() => setPeek(null), PEEK_MS);
        }
      } else if (event.type === "lobby-closed") {
        router.push("/lobbies");
      } else {
        router.refresh();
      }
    },
    [router, yourUsername]
  );
  useLobbyChannel(lobbyId, onEvent);

  useEffect(() => {
    const timer = peekTimer;
    return () => clearTimeout(timer.current);
  }, []);

  const openChat = useCallback(() => {
    chatOpenRef.current = true;
    setChatOpen(true);
    setUnread(0);
    setPeek(null);
  }, []);

  const closeChat = useCallback(() => {
    chatOpenRef.current = false;
    setChatOpen(false);
    inputRef.current?.blur();
  }, []);

  // Enter opens the chat, as in most PC games — but only when nothing else
  // has focus, so it never steals a press meant for a focused control.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Enter" || e.repeat) return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const focused = document.activeElement;
      if (focused && focused !== document.body) return;
      e.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // No auto-redirect: the hand stays on screen behind the result modal
  // until the player decides to leave.

  return (
    // The whole visible viewport, never scrolling. Below `lg` the dock row
    // is [status? | chat box]; on `lg` the chat box takes a 22rem column
    // under the panel, which opens beside the board and narrows it.
    <main
      ref={frameRef}
      className={cn(
        "fixed inset-x-0 top-0 grid h-dvh overflow-hidden bg-background p-2 sm:p-3",
        "grid-cols-[auto_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto] gap-y-2 sm:gap-y-3",
        "[grid-template-areas:'board_board'_'status_compose']",
        "lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-x-3",
        chatOpen && "lg:[grid-template-areas:'board_chat'_'status_compose']"
      )}
    >
      {/* Every board fills its cell (`h-full`). `isolate` keeps a board's own
          z-indexes inside it, so the chat sheet always lands on top. */}
      <div className="isolate min-h-0 min-w-0 [grid-area:board]">
        <GameBoard
          gameType={gameType}
          lobbyId={lobbyId}
          view={view}
          members={members}
          hostId={hostId}
        />
      </div>

      {/* Out of the hand, there's nothing left to focus on — so the way
          back is in plain sight rather than behind the menu. */}
      {youEliminated && (
        <div className="relative z-30 mr-2 flex items-center [grid-area:status] lg:mr-0">
          <Button
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={
              <Link href={`/lobby/${lobbyId}`}>
                <RiDoorOpenLine data-icon="inline-start" />
                <span className="max-sm:hidden">
                  You&apos;re out · Back to lobby
                </span>
                <span className="sm:hidden">Lobby</span>
              </Link>
            }
          />
        </div>
      )}

      <GameChat
        lobbyId={lobbyId}
        gameName={gameName}
        gameLogo={gameLogo}
        messages={messages}
        open={chatOpen}
        onOpen={openChat}
        onClose={closeChat}
        unread={unread}
        peek={peek}
        youEliminated={youEliminated}
        fullscreen={fullscreen}
        inputRef={inputRef}
      />

      {/* The hand stays visible behind this — nothing closes on its own. */}
      <GameOverModal
        open={!!winnerId && !resultDismissed}
        gameName={gameName}
        gameLogo={gameLogo}
        standings={standings}
        youId={yourMemberId}
        onClose={() => {
          setResultDismissed(true);
          router.push(`/lobby/${lobbyId}`);
        }}
      />
    </main>
  );
}

/**
 * Pins the screen to the *visible* viewport. When a phone keyboard opens,
 * only the visual viewport shrinks (iOS never resizes the layout one), so
 * without this the chat box would sit under the keyboard. Stands down while
 * pinch-zoomed, so zooming still works.
 */
function useVisibleViewportFrame(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const viewport = window.visualViewport;
    const frame = ref.current;
    if (!viewport || !frame) return;

    const sync = () => {
      if (Math.abs(viewport.scale - 1) > 0.01) {
        frame.style.removeProperty("top");
        frame.style.removeProperty("height");
        return;
      }
      frame.style.top = `${viewport.offsetTop}px`;
      frame.style.height = `${viewport.height}px`;
    };

    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      frame.style.removeProperty("top");
      frame.style.removeProperty("height");
    };
  }, [ref]);
}
