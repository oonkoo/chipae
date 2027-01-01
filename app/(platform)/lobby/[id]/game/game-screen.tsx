"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RiDoorOpenLine } from "@remixicon/react";
import {
  GameOverModal,
  type GameStanding,
} from "@/components/game/game-over-modal";
import {
  cancelNextGame,
  comeBack,
  pickGame,
  setSitOut,
  takeCpuSeat,
} from "@/lib/actions/games";
import { useLobbyChannel } from "@/lib/realtime/client";
import type { LobbyEvent } from "@/lib/realtime/events";
import { ShareLinkButton } from "@/components/table/invite";
import { SaveProgressNudge } from "@/components/table/save-progress";
import { useAttendance } from "@/components/table/use-attendance";
import { useNextGame, type NextGame } from "@/components/table/use-next-game";
import { Button } from "@/components/ui/button";
import { GameBoard } from "@/components/game/boards";
import type { BoardMember } from "@/components/game/types";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "../lobby-chat";
import { GameChat } from "./game-chat";
import { useGameFullscreen } from "./use-game-fullscreen";

// How long a new message shows in the folded chat box.
const PEEK_MS = 4000;

/** Where you stand in this game and at this table. */
export type Viewer = {
  /** Dealt in, and still in. */
  playing: boolean;
  eliminated: boolean;
  /** We've been playing for you (ADR-0007). */
  away: boolean;
  sitOut: boolean;
  canChoose: boolean;
  mayChat: boolean;
  /** Finished games, for a guest; null for an account. */
  guestGamesPlayed: number | null;
};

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
  code,
  sessionId,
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
  you,
  cpuSeatFree,
  next,
  initialMessages,
}: {
  lobbyId: string;
  /** The table's join code, for inviting people from in here. */
  code: string;
  /** Changes when the next game starts without leaving this screen. */
  sessionId: string;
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
  you: Viewer;
  /** A CPU is still playing: a watcher could take its seat. */
  cpuSeatFree: boolean;
  next: NextGame | null;
  initialMessages: ChatMessage[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  useAttendance(lobbyId);
  const secondsLeft = useNextGame(lobbyId, next);
  // Live messages, tagged with the game they were said in: the next one starts
  // on this same screen, and its chat starts empty.
  const [live, setLive] = useState<{ sessionId: string; messages: ChatMessage[] }>({
    sessionId,
    messages: [],
  });
  const messages = [
    ...initialMessages,
    ...(live.sessionId === sessionId ? live.messages : []).filter(
      (m) => !initialMessages.some((saved) => saved.id === m.id)
    ),
  ];
  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [peek, setPeek] = useState<ChatMessage | null>(null);
  // Closed on *this* game's result; the next one gets its own.
  const [dismissedSession, setDismissedSession] = useState<string | null>(null);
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
        setLive((prev) => {
          const said = prev.sessionId === sessionId ? prev.messages : [];
          return said.some((m) => m.id === event.id)
            ? prev
            : { sessionId, messages: [...said.slice(-99), event] };
        });
        // Folded: count it and flash it inside the chat box — never over
        // the board.
        if (!chatOpenRef.current && event.username !== yourUsername) {
          setUnread((n) => n + 1);
          setPeek(event);
          clearTimeout(peekTimer.current);
          peekTimer.current = setTimeout(() => setPeek(null), PEEK_MS);
        }
      } else if (event.type === "lobby-closed") {
        router.push("/dashboard");
      } else {
        router.refresh();
      }
    },
    [router, yourUsername, sessionId]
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

  function run(action: () => Promise<unknown>) {
    startTransition(async () => {
      await action();
      router.refresh();
    });
  }

  const finished = winnerId !== null;
  const watching = !finished && !you.playing;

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
          // A new game is a new board: nothing carries over.
          key={sessionId}
          gameType={gameType}
          lobbyId={lobbyId}
          view={view}
          members={members}
          hostId={hostId}
        />
      </div>

      {/* We stopped waiting for you. One touch anywhere and it's yours again. */}
      {you.playing && you.away && !finished && (
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => comeBack(lobbyId))}
          className="relative z-20 flex cursor-pointer flex-col items-center justify-center gap-4 rounded-3xl bg-background/80 p-6 text-center backdrop-blur-sm [grid-area:board]"
        >
          <span className="font-heading text-3xl text-foreground">Still there?</span>
          <span className="max-w-xs text-sm text-muted-foreground">
            You missed a couple of turns, so we&apos;ve been making safe moves for you.
          </span>
          <span className="rounded-4xl bg-primary px-6 py-3 font-heading text-lg text-primary-foreground">
            {pending ? "One moment…" : "I'm back"}
          </span>
        </button>
      )}

      {/* Nothing to play means nothing to focus on — so what you can do instead
          is in plain sight rather than behind the menu. */}
      {watching && (
        <div className="relative z-30 mr-2 flex items-center gap-1 [grid-area:status] lg:mr-0">
          {cpuSeatFree && !you.eliminated && (
            <Button
              size="sm"
              disabled={pending}
              onClick={() => run(() => takeCpuSeat(lobbyId))}
            >
              Take a CPU&apos;s seat
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={
              <Link href={`/lobby/${lobbyId}`}>
                <RiDoorOpenLine data-icon="inline-start" />
                <span className="max-sm:hidden">
                  {you.eliminated ? "You're out · Back to the table" : "Back to the table"}
                </span>
                <span className="sm:hidden">Table</span>
              </Link>
            }
          />
        </div>
      )}

      <GameChat
        lobbyId={lobbyId}
        code={code}
        mayChat={you.mayChat}
        gameName={gameName}
        gameLogo={gameLogo}
        messages={messages}
        open={chatOpen}
        onOpen={openChat}
        onClose={closeChat}
        unread={unread}
        peek={peek}
        watching={!you.playing}
        fullscreen={fullscreen}
        inputRef={inputRef}
      />

      {/* The hand stays visible behind this — nothing closes on its own. */}
      <GameOverModal
        open={finished && dismissedSession !== sessionId}
        gameName={gameName}
        gameLogo={gameLogo}
        standings={standings}
        youId={yourMemberId}
        onClose={() => {
          setDismissedSession(sessionId);
          router.push(`/lobby/${lobbyId}`);
        }}
      >
        {you.guestGamesPlayed !== null && (
          <SaveProgressNudge gamesPlayed={you.guestGamesPlayed} />
        )}
        {next ? (
          <div className="flex flex-col gap-3">
            <p className="text-center text-sm text-muted-foreground" aria-live="polite">
              {you.sitOut ? "Sitting out " : "Next: "}
              <span className="font-medium text-foreground">{next.name}</span>
              {secondsLeft !== null && (
                <>
                  {" "}
                  in <span className="font-mono text-primary tabular-nums">{secondsLeft}s</span>
                </>
              )}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => run(() => setSitOut(lobbyId, !you.sitOut))}
              >
                {you.sitOut ? "Deal me in" : "Sit this one out"}
              </Button>
              {you.canChoose && (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      await cancelNextGame(lobbyId);
                      router.push(`/lobby/${lobbyId}`);
                    })
                  }
                >
                  Pick another game
                </Button>
              )}
              <ShareLinkButton code={code} variant="ghost">
                Invite someone
              </ShareLinkButton>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap justify-center gap-2">
            {you.canChoose && (
              <Button disabled={pending} onClick={() => run(() => pickGame(lobbyId, gameType))}>
                Play again
              </Button>
            )}
            <Button
              variant="secondary"
              nativeButton={false}
              render={<Link href={`/lobby/${lobbyId}`}>Back to the table</Link>}
            />
          </div>
        )}
      </GameOverModal>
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
