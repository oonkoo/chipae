"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  RiArrowDownSLine,
  RiChat3Line,
  RiCloseLine,
  RiDoorOpenLine,
  RiFullscreenExitLine,
  RiFullscreenLine,
  RiLogoutBoxRLine,
  RiMoreFill,
  RiSendPlane2Fill,
} from "@remixicon/react";
import { quitGame, sendGameChat } from "@/lib/actions/games";
import { AvatarChip } from "@/components/avatar-chip";
import { ShareLinkButton } from "@/components/table/invite";
import { NotificationBell } from "@/components/notification-bell";
import { useShellViewer } from "@/components/shell/in-game";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "../lobby-chat";
import type { GameFullscreen } from "./use-game-fullscreen";

// A downward drag on the sheet's header longer than this closes it.
const SWIPE_CLOSE_PX = 48;

/**
 * The game's chat, folded down to one input until you reach for it.
 *
 * Renders straight into the game screen's grid: the compose box is the dock
 * (`compose` area, always on screen); the panel is a column beside the board
 * on `lg` (`chat` area) and a bottom sheet over it below that, with a scrim
 * to tap away. The panel stays mounted while folded, so the bell keeps
 * listening and the scroll position survives.
 *
 * The bell and the game menu (full screen, quit) live in the panel header —
 * while playing, the dock is the only chrome on screen.
 */
export function GameChat({
  lobbyId,
  code,
  mayChat,
  gameName,
  gameLogo,
  messages,
  open,
  onOpen,
  onClose,
  unread,
  peek,
  watching,
  fullscreen,
  inputRef,
}: {
  lobbyId: string;
  code: string;
  /** False for a guest at a public table (lib/chat-rules.ts). */
  mayChat: boolean;
  gameName: string;
  gameLogo?: string | null;
  messages: ChatMessage[];
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** Messages from others since the chat was last open. */
  unread: number;
  /** The newest unseen message, shown in the folded box for a moment. */
  peek: ChatMessage | null;
  /** Not in this game, or out of it. */
  watching: boolean;
  fullscreen: GameFullscreen;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const viewer = useShellViewer();
  const scrollRef = useRef<HTMLDivElement>(null);
  const swipeFrom = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [open, messages.length]);

  return (
    <>
      {open && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Close chat"
          onClick={onClose}
          className="absolute inset-0 z-10 bg-background/60 lg:hidden"
        />
      )}

      <section
        aria-label="Game chat"
        inert={!open}
        className={cn(
          "flex min-h-0 flex-col bg-card",
          // Below lg: a bottom sheet over the board. Its lower edge tucks
          // behind the dock, whose input becomes the sheet's input.
          "max-lg:absolute max-lg:inset-x-0 max-lg:top-[30%] max-lg:bottom-0 max-lg:z-20 max-lg:rounded-t-3xl max-lg:border-t max-lg:border-border max-lg:pb-14 max-lg:shadow-2xl max-lg:transition-[translate,visibility] max-lg:duration-300 max-lg:ease-out sm:max-lg:pb-16",
          // lg and up: a column beside the board.
          "lg:rounded-2xl lg:[grid-area:chat]",
          open
            ? "max-lg:translate-y-0"
            : "max-lg:invisible max-lg:translate-y-full lg:hidden"
        )}
      >
        <header
          className="relative flex shrink-0 items-center gap-1 border-b border-border py-2 pr-2 pl-4 max-lg:touch-none max-lg:pt-4"
          onPointerDown={(e) => {
            swipeFrom.current = e.clientY;
          }}
          onPointerUp={(e) => {
            if (
              swipeFrom.current !== null &&
              e.clientY - swipeFrom.current > SWIPE_CLOSE_PX
            ) {
              onClose();
            }
            swipeFrom.current = null;
          }}
        >
          <span
            aria-hidden
            className="absolute top-1.5 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-muted-foreground/40 lg:hidden"
          />
          {gameLogo && (
            <Image
              src={gameLogo}
              alt=""
              width={20}
              height={20}
              className="mr-1 size-5 shrink-0 object-contain"
            />
          )}
          <p className="min-w-0 truncate font-heading text-base text-foreground">
            {gameName}
          </p>
          <span className="flex-1" />
          {viewer && (
            <NotificationBell
              userId={viewer.userId}
              summary={viewer.notifications}
            />
          )}
          <GameMenu
            lobbyId={lobbyId}
            code={code}
            watching={watching}
            fullscreen={fullscreen}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close chat"
            onClick={onClose}
          >
            <RiArrowDownSLine className="lg:hidden" />
            <RiCloseLine className="max-lg:hidden" />
          </Button>
        </header>

        {/* Game chat vanishes when the game ends. Long chats scroll here,
            never the page. */}
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4"
        >
          {messages.length === 0 ? (
            <p className="pt-8 text-center text-xs text-muted-foreground">
              Trash talk lives here — and vanishes with the game.
            </p>
          ) : (
            messages.map((message) => (
              <div key={message.id} className="flex items-start gap-2">
                <AvatarChip
                  avatarId={message.avatarId}
                  className="size-6"
                  ring={false}
                />
                <div className="min-w-0">
                  <span className="font-mono text-[10px] text-muted-foreground">
                    @{message.username}
                  </span>
                  <p className="text-sm break-words text-foreground">
                    {message.text}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <ChatCompose
        lobbyId={lobbyId}
        mayChat={mayChat}
        open={open}
        onOpen={onOpen}
        onClose={onClose}
        unread={unread}
        peek={peek}
        attention={(viewer?.notifications.unreadCount ?? 0) > 0}
        inputRef={inputRef}
      />
    </>
  );
}

/**
 * The dock: one input that is the whole chat while folded. Focusing it opens
 * the panel — on phones the tap that focuses it is what raises the keyboard,
 * so it is a real input from the start rather than a button that swaps in
 * one later.
 */
function ChatCompose({
  lobbyId,
  mayChat,
  open,
  onOpen,
  onClose,
  unread,
  peek,
  attention,
  inputRef,
}: {
  lobbyId: string;
  mayChat: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  unread: number;
  peek: ChatMessage | null;
  /** Something unseen waits behind the panel's bell. */
  attention: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [draft, setDraft] = useState("");
  const [sending, startSend] = useTransition();

  function send() {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    startSend(async () => {
      await sendGameChat(lobbyId, text);
    });
  }

  return (
    <div className="relative z-30 flex min-w-0 items-center gap-2 [grid-area:compose]">
      <div className="relative min-w-0 flex-1">
        <RiChat3Line
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        {attention && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-2 left-6.5 size-2 rounded-full bg-primary ring-2 ring-card"
          />
        )}
        <Input
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={onOpen}
          readOnly={!mayChat}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              send();
            } else if (e.key === "Escape") {
              e.currentTarget.blur();
              onClose();
            }
          }}
          maxLength={300}
          enterKeyHint="send"
          autoComplete="off"
          placeholder={
            peek
              ? `@${peek.username}: ${peek.text}`
              : mayChat
                ? "Say something…"
                : "Save your progress to chat here"
          }
          aria-label={
            unread > 0
              ? `Game chat message (${unread} unread)`
              : "Game chat message"
          }
          className={cn(
            "h-10 bg-card pr-11 pl-10",
            peek && "placeholder:text-foreground/80"
          )}
        />
        {unread > 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-2.5 flex h-5 min-w-5 -translate-y-1/2 items-center justify-center rounded-full bg-primary px-1.5 font-mono text-[10px] font-bold text-primary-foreground"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </div>
      {(open || draft) && (
        <Button
          variant="secondary"
          size="icon"
          aria-label="Send"
          disabled={sending || !draft.trim()}
          // Keep focus in the input so the phone keyboard stays up.
          onMouseDown={(e) => e.preventDefault()}
          onClick={send}
          className="size-10 shrink-0"
        >
          <RiSendPlane2Fill />
        </Button>
      )}
    </div>
  );
}

/** Full screen and the way out — tucked behind ⋯ so they never compete with play. */
function GameMenu({
  lobbyId,
  code,
  watching,
  fullscreen,
}: {
  lobbyId: string;
  code: string;
  watching: boolean;
  fullscreen: GameFullscreen;
}) {
  const router = useRouter();
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [quitting, startQuit] = useTransition();

  return (
    <Popover
      onOpenChange={(isOpen) => {
        if (!isOpen) setConfirmQuit(false);
      }}
    >
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label="Game menu">
            <RiMoreFill />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-60 gap-0.5 p-1.5">
        {confirmQuit ? (
          <div className="flex flex-col gap-3 p-2.5">
            <div className="flex flex-col gap-1">
              <p className="font-medium text-foreground">
                Quit and sit this one out?
              </p>
              <p className="text-xs text-muted-foreground">
                The others play on, and you stay at the table.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="destructive"
                size="sm"
                disabled={quitting}
                onClick={() =>
                  startQuit(async () => {
                    await quitGame(lobbyId);
                    router.push(`/lobby/${lobbyId}`);
                  })
                }
              >
                {quitting ? "…" : "Quit game"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmQuit(false)}
              >
                Keep playing
              </Button>
            </div>
          </div>
        ) : (
          <>
            {fullscreen.supported && (
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={fullscreen.toggle}
              >
                {fullscreen.active ? (
                  <RiFullscreenExitLine data-icon="inline-start" />
                ) : (
                  <RiFullscreenLine data-icon="inline-start" />
                )}
                {fullscreen.active ? "Exit full screen" : "Full screen"}
              </Button>
            )}
            <ShareLinkButton
              code={code}
              variant="ghost"
              size="sm"
              className="w-full justify-start"
            >
              Invite someone
            </ShareLinkButton>
            {watching ? (
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                nativeButton={false}
                render={
                  <Link href={`/lobby/${lobbyId}`}>
                    <RiDoorOpenLine data-icon="inline-start" />
                    Back to the table
                  </Link>
                }
              />
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start text-destructive hover:text-destructive"
                onClick={() => setConfirmQuit(true)}
              >
                <RiLogoutBoxRLine data-icon="inline-start" />
                Quit game
              </Button>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
