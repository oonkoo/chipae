"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  RiCloseLine,
  RiRobot2Line,
  RiSettings3Line,
  RiTrophyLine,
  RiUserAddLine,
  RiVipCrownFill,
} from "@remixicon/react";
import {
  inviteFriendToLobby,
  kickMember,
  leaveLobby,
  updateLobbySettings,
} from "@/lib/actions/lobbies";
import { LOBBY_LIMITS } from "@/lib/lobby-rules";
import {
  cancelNextGame,
  pickGame,
  setSitOut,
  takeCpuSeat,
} from "@/lib/actions/games";
import { GAME_CATALOG, getGame } from "@/lib/game/catalog";
import type { Standing } from "@/lib/game/module";
import { useLobbyChannel } from "@/lib/realtime/client";
import type { LobbyEvent } from "@/lib/realtime/events";
import { AvatarChip } from "@/components/avatar-chip";
import { GameCover } from "@/components/game-cover";
import { ShareLinkButton, ShowOnTv } from "@/components/table/invite";
import { useAttendance } from "@/components/table/use-attendance";
import { useNextGame, type NextGame } from "@/components/table/use-next-game";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { LobbyChat, type ChatMessage } from "./lobby-chat";

export type LobbyView = {
  id: string;
  code: string;
  name: string;
  hostId: string;
  visibility: "PUBLIC" | "PRIVATE";
  status: "OPEN" | "IN_GAME" | "CLOSED";
  maxPlayers: number;
  cpuFill: boolean;
  /** What this table is playing, or played last. */
  gameType: string | null;
  members: Array<{
    id: string;
    userId: string | null;
    isBot: boolean;
    botName: string | null;
    seat: number;
    /** Their page is open right now (ADR-0007). */
    here: boolean;
    sitOut: boolean;
    username: string | null;
    displayName: string | null;
    avatarId: string | null;
  }>;
};

type Friend = {
  id: string;
  username: string;
  displayName: string | null;
  avatarId: string;
};

/**
 * What the room knows about the table's game — deliberately not the game
 * itself. The standings come from the game's own module (ADR-0005), so this
 * shape is the same whichever game was played.
 */
export type GameView = {
  active: boolean;
  /** Finishing order while over; current order while live. */
  standings: Standing[];
  /** You were dealt in, and you're still in. */
  youPlaying: boolean;
  /** A CPU is playing whose seat you could take. */
  cpuSeatFree: boolean;
} | null;

/** A finished game at this table, with the lineup frozen at the time. */
export type LobbyHistoryEntry = {
  id: string;
  gameName: string;
  gameLogo: string | null;
  winnerName: string;
  winnerAvatarId: string;
  playedAt: string;
  players: Array<{ name: string; avatarId: string | null; isBot: boolean }>;
};

/**
 * Between games. There is nothing to confirm here: whoever is here gets dealt
 * in, and the host's one decision is what to play (ADR-0007).
 */
export function LobbyRoom({
  lobby,
  viewerId,
  canChoose,
  mayChat,
  next,
  invitableFriends,
  initialMessages,
  game,
  history,
}: {
  lobby: LobbyView;
  viewerId: string;
  /** You pick the game: you're the host, or the host isn't here. */
  canChoose: boolean;
  mayChat: boolean;
  next: NextGame | null;
  invitableFriends: Friend[];
  initialMessages: ChatMessage[];
  game: GameView;
  history: LobbyHistoryEntry[];
}) {
  const router = useRouter();
  const [live, setLive] = useState<ChatMessage[]>([]);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  useAttendance(lobby.id);
  const secondsLeft = useNextGame(lobby.id, next);

  const isHost = lobby.hostId === viewerId;
  const people = lobby.members.filter((m) => !m.isBot);
  const me = people.find((m) => m.userId === viewerId);
  const host = people.find((m) => m.userId === lobby.hostId);

  const inGame = lobby.status === "IN_GAME" && game?.active === true;
  const liveGame = lobby.gameType ? getGame(lobby.gameType) : null;
  const playing = inGame && game.youPlaying;

  // Games are full screen — anyone dealt in is taken straight there.
  useEffect(() => {
    if (playing) router.replace(`/lobby/${lobby.id}/game`);
  }, [playing, lobby.id, router]);

  const lastHand =
    !inGame && game && !game.active && game.standings.length > 0 ? game.standings : null;

  const nameOf = (member: LobbyView["members"][number]) =>
    member.isBot ? (member.botName ?? "CPU") : member.displayName || `@${member.username}`;

  function labelForMemberId(memberId: string) {
    const member = lobby.members.find((m) => m.id === memberId);
    return member ? nameOf(member) : "a departed player";
  }

  // The page's own render carries the saved messages; live events add to them.
  // The same message arrives both ways, so match them up by id.
  const messages = [
    ...initialMessages,
    ...live.filter((m) => !initialMessages.some((saved) => saved.id === m.id)),
  ];

  const onEvent = useCallback(
    (event: LobbyEvent) => {
      if (event.type === "chat-message") {
        if (event.scope === "game") return; // game chat renders in-game only
        setLive((prev) =>
          prev.some((m) => m.id === event.id) ? prev : [...prev.slice(-99), event]
        );
      } else if (event.type === "lobby-closed") {
        router.push("/dashboard");
      } else {
        router.refresh();
      }
    },
    [router]
  );
  useLobbyChannel(lobby.id, onEvent);

  function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    startTransition(async () => {
      setError(null);
      const result = await action();
      if (!result.ok) setError(result.error);
      router.refresh();
    });
  }

  const nextCover = next ? getGame(next.gameId) : null;

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-6 py-10">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-col">
          <h1 className="truncate font-heading text-2xl text-foreground">{lobby.name}</h1>
          <p className="text-xs text-muted-foreground">
            {lobby.visibility === "PUBLIC" ? "Public table" : "Private table"} · code{" "}
            <span className="font-mono tracking-[0.2em] text-foreground">{lobby.code}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <ShareLinkButton code={lobby.code} variant="secondary" />
          <ShowOnTv code={lobby.code} variant="ghost" />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-7">
          {/* A live game plays full screen — this is the doorway. */}
          {inGame && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4">
              <span className="size-2.5 animate-pulse rounded-full bg-primary" />
              <span className="text-sm font-medium text-foreground">
                {liveGame?.name ?? "A game"} is on
              </span>
              <span className="ml-auto flex gap-2">
                {!playing && game.cpuSeatFree && (
                  <Button
                    size="sm"
                    disabled={pending}
                    onClick={() => run(() => takeCpuSeat(lobby.id))}
                  >
                    Take a CPU&apos;s seat
                  </Button>
                )}
                <Button
                  size="sm"
                  variant={!playing && game.cpuSeatFree ? "ghost" : "default"}
                  nativeButton={false}
                  render={
                    <Link href={`/lobby/${lobby.id}/game`}>{playing ? "Back to it" : "Watch"}</Link>
                  }
                />
              </span>
            </div>
          )}

          {/* What's coming, and the only two things you might want to do about it. */}
          {next && !inGame && (
            <div
              className="flex flex-wrap items-center gap-4 rounded-2xl border border-primary/50 bg-primary/10 p-4"
              aria-live="polite"
            >
              {nextCover && (
                <GameCover game={nextCover} className="w-28 shrink-0 max-sm:hidden" />
              )}
              <div className="flex min-w-0 flex-col">
                <p className="font-heading text-xl text-foreground">
                  {next.name}
                  {secondsLeft !== null &&
                    (secondsLeft > 0 ? (
                      <>
                        {" "}
                        in <span className="text-primary tabular-nums">{secondsLeft}</span>
                      </>
                    ) : (
                      " is starting"
                    ))}
                </p>
                <p className="text-sm text-muted-foreground">
                  {me?.sitOut ? "You're sitting this one out." : "Nothing to do. You're in."}
                </p>
              </div>
              <div className="flex gap-2 sm:ml-auto">
                <SitOutButton
                  sitOut={me?.sitOut ?? false}
                  disabled={pending}
                  onToggle={(sitOut) => run(() => setSitOut(lobby.id, sitOut))}
                />
                {canChoose && (
                  <Button
                    variant="ghost"
                    disabled={pending}
                    onClick={() => run(() => cancelNextGame(lobby.id))}
                  >
                    Stop
                  </Button>
                )}
              </div>
            </div>
          )}

          {!inGame && (
            <section className="flex flex-col gap-3">
              <h2 className="font-heading text-lg text-foreground">
                {canChoose
                  ? next
                    ? "Or play something else"
                    : "What are we playing?"
                  : `${host ? nameOf(host) : "The host"} picks the game`}
              </h2>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {GAME_CATALOG.filter((g) => g.available).map((g) => (
                  <li key={g.id}>
                    <button
                      type="button"
                      disabled={!canChoose || pending}
                      onClick={() => run(() => pickGame(lobby.id, g.id))}
                      className={cn(
                        "block w-full overflow-hidden rounded-2xl border border-primary/30 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                        canChoose ? "cursor-pointer hover:border-primary/70" : "opacity-70"
                      )}
                    >
                      <GameCover
                        game={g}
                        className="aspect-[16/10]"
                        caption={
                          <span className="text-xs text-white/70">
                            {g.length === "short" ? "Short" : "Long"} · up to{" "}
                            {g.maxPlayers}
                          </span>
                        }
                      />
                    </button>
                  </li>
                ))}
              </ul>
              {error && <p className="text-sm text-destructive">{error}</p>}
            </section>
          )}

          <section className="flex flex-col gap-3">
            <h2 className="font-heading text-lg text-foreground">At the table</h2>
            <ul className="flex flex-wrap gap-2.5">
              {people.map((member) => (
                <li
                  key={member.id}
                  className="flex items-center gap-2.5 rounded-full bg-card py-1.5 pr-4 pl-1.5"
                >
                  <AvatarChip
                    avatarId={member.avatarId ?? "chip-gold"}
                    seat={member.seat}
                    className={cn("size-10", !member.here && "opacity-40")}
                  />
                  <span className="flex flex-col leading-tight">
                    <span className="flex items-center gap-1 text-sm font-medium text-foreground">
                      {lobby.hostId === member.userId && (
                        <RiVipCrownFill aria-label="Host" className="size-3.5 text-primary" />
                      )}
                      <span className="max-w-32 truncate">{nameOf(member)}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {!member.here
                        ? "Away"
                        : member.sitOut
                          ? "Sitting one out"
                          : member.userId === viewerId
                            ? "You"
                            : "Here"}
                    </span>
                  </span>
                  {isHost && member.userId !== viewerId && (
                    <button
                      aria-label={`Remove ${nameOf(member)}`}
                      className="-mr-2 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
                      disabled={pending}
                      onClick={() => run(() => kickMember(lobby.id, member.id))}
                    >
                      <RiCloseLine className="size-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <RiRobot2Line aria-hidden className="size-4 shrink-0" />
              {lobby.cpuFill
                ? "CPUs fill the empty seats, and make way when a friend joins."
                : "CPUs are off. Only people get dealt in."}
            </p>
          </section>

          {/* Last hand result */}
          {lastHand && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-success/30 bg-success/10 px-4 py-2.5 text-sm text-foreground">
              <span className="flex items-center gap-2">
                <RiTrophyLine className="size-4.5 shrink-0 text-success" />
                {labelForMemberId(lastHand[0].memberId)} won the last game
              </span>
              <span className="text-xs text-muted-foreground">
                {lastHand
                  .slice(1)
                  .map(
                    (p, i) =>
                      `${i + 2}. ${labelForMemberId(p.memberId)}${p.detail ? ` (${p.detail})` : ""}`
                  )
                  .join(" · ")}
              </span>
            </div>
          )}

          {/* What this table has played */}
          {!inGame && history.length > 0 && <TableHistory history={history} />}

          <div className="flex flex-wrap items-center gap-3">
            {!next && !inGame && (
              <SitOutButton
                sitOut={me?.sitOut ?? false}
                disabled={pending}
                onToggle={(sitOut) => run(() => setSitOut(lobby.id, sitOut))}
              />
            )}
            {invitableFriends.length > 0 && (
              <Popover>
                <PopoverTrigger
                  render={
                    <Button variant="secondary">
                      <RiUserAddLine data-icon="inline-start" />
                      Invite friends
                    </Button>
                  }
                />
                <PopoverContent className="w-72 p-2">
                  <InviteList lobbyId={lobby.id} friends={invitableFriends} />
                </PopoverContent>
              </Popover>
            )}
            {isHost && !inGame && <TableSettings lobby={lobby} />}
            <span className="ml-auto" />
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => startTransition(() => leaveLobby(lobby.id))}
            >
              Leave table
            </Button>
          </div>
        </div>

        <LobbyChat lobbyId={lobby.id} messages={messages} mayChat={mayChat} />
      </div>
    </main>
  );
}

function SitOutButton({
  sitOut,
  disabled,
  onToggle,
}: {
  sitOut: boolean;
  disabled: boolean;
  onToggle: (sitOut: boolean) => void;
}) {
  return (
    <Button variant="secondary" disabled={disabled} onClick={() => onToggle(!sitOut)}>
      {sitOut ? "Deal me in" : "Sit this one out"}
    </Button>
  );
}

function TableHistory({ history }: { history: LobbyHistoryEntry[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-heading text-lg text-foreground">Played at this table</h2>
      <ul className="flex flex-col gap-1">
        {history.map((entry) => (
          <li
            key={entry.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-card px-3 py-2"
          >
            {entry.gameLogo ? (
              <Image
                src={entry.gameLogo}
                alt=""
                width={48}
                height={48}
                className="h-6 w-auto shrink-0"
              />
            ) : (
              <RiTrophyLine className="size-4 shrink-0 text-primary" />
            )}
            <span className="flex items-center gap-1.5 text-sm">
              <AvatarChip avatarId={entry.winnerAvatarId} className="size-6" />
              <span className="font-medium text-foreground">{entry.winnerName}</span>
              <span className="text-muted-foreground">won {entry.gameName}</span>
            </span>
            <span className="text-xs text-muted-foreground">
              with{" "}
              {entry.players.length > 1
                ? entry.players
                    .filter((p) => p.name !== entry.winnerName)
                    .map((p) => p.name)
                    .join(", ")
                : "the table"}
            </span>
            <span
              className="ml-auto text-[11px] text-muted-foreground"
              suppressHydrationWarning
            >
              {new Date(entry.playedAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Host-only, and optional: every table starts with settings that just work. */
function TableSettings({
  lobby,
}: {
  lobby: Pick<LobbyView, "id" | "name" | "visibility" | "maxPlayers" | "cpuFill">;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const field =
    "h-9 rounded-lg border border-input bg-input/30 px-2 text-sm text-foreground";

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="secondary">
            <RiSettings3Line data-icon="inline-start" />
            Table settings
          </Button>
        }
      />
      <PopoverContent className="w-64 p-3">
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            startTransition(async () => {
              setError(null);
              setSaved(false);
              const result = await updateLobbySettings(lobby.id, formData);
              if (!result.ok) setError(result.error);
              else setSaved(true);
              router.refresh();
            });
          }}
        >
          <label className="flex items-center gap-2.5 text-sm text-foreground">
            <input
              type="checkbox"
              name="cpuFill"
              defaultChecked={lobby.cpuFill}
              className="size-4 accent-primary"
            />
            CPUs fill empty seats
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Table name
            <Input name="name" defaultValue={lobby.name} maxLength={40} required />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Who can join
            <select name="visibility" defaultValue={lobby.visibility} className={field}>
              <option value="PRIVATE">People with the link</option>
              <option value="PUBLIC">Anyone (it&apos;s listed)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Most people
            <select name="maxPlayers" defaultValue={lobby.maxPlayers} className={field}>
              {Array.from(
                { length: LOBBY_LIMITS.maxPlayers - LOBBY_LIMITS.minPlayers + 1 },
                (_, i) => i + LOBBY_LIMITS.minPlayers
              ).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
          {error && <p className="text-xs text-destructive">{error}</p>}
          {saved && !error && <p className="text-xs text-success">Saved</p>}
        </form>
      </PopoverContent>
    </Popover>
  );
}

function InviteList({
  lobbyId,
  friends,
}: {
  lobbyId: string;
  friends: Friend[];
}) {
  const [invited, setInvited] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();

  return (
    <ul className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
      {friends.map((friend) => (
        <li
          key={friend.id}
          className="flex items-center gap-2 rounded-md px-2 py-1.5"
        >
          <AvatarChip avatarId={friend.avatarId} className="size-8" />
          <span className="truncate text-sm">
            {friend.displayName || `@${friend.username}`}
          </span>
          <span className="ml-auto">
            <Button
              size="xs"
              variant="ghost"
              disabled={invited.has(friend.id)}
              onClick={() =>
                startTransition(async () => {
                  const result = await inviteFriendToLobby(lobbyId, friend.id);
                  if (result.ok) {
                    setInvited((prev) => new Set(prev).add(friend.id));
                  }
                })
              }
            >
              {invited.has(friend.id) ? "Invited" : "Invite"}
            </Button>
          </span>
        </li>
      ))}
    </ul>
  );
}
