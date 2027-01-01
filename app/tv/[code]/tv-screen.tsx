"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { RiRobot2Line } from "@remixicon/react";
import { AvatarChip } from "@/components/avatar-chip";
import { GameBoard } from "@/components/game/boards";
import type { BoardMember } from "@/components/game/types";
import { useNextGame, type NextGame } from "@/components/table/use-next-game";
import { openTvTable } from "@/lib/actions/play";
import { cn } from "@/lib/utils";
import { OpenTableButton } from "../open-table-button";

/**
 * A TV belongs to nobody at the table, so it isn't on the lobby's channel
 * (those check membership). It looks again every couple of seconds instead.
 */
const LOOK_AGAIN_MS = 2_000;

type Table = {
  lobbyId: string;
  name: string;
  code: string;
  qrSvg: string;
  hostId: string;
  people: { id: string; seat: number; name: string; avatarId: string; here: boolean }[];
  next: NextGame | null;
  game: {
    sessionId: string;
    gameType: string;
    name: string;
    view: unknown;
    finished: boolean;
    standings: {
      id: string;
      name: string;
      seat?: number;
      avatarId: string | null;
      detail?: string;
    }[];
    members: BoardMember[];
  } | null;
};

export function TvScreen({ table }: { table: Table | null }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [router]);
  useStayAwake();

  if (!table) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-10 p-[5vmin] text-center">
        <h1 className="font-heading text-[clamp(2.25rem,5vw,5rem)] text-foreground">
          This table has closed
        </h1>
        <form action={openTvTable}>
          <OpenTableButton>Open a new one</OpenTableButton>
        </form>
      </main>
    );
  }

  const playing = table.game && !table.game.finished;
  return playing ? <Playing table={table} /> : <Waiting table={table} />;
}

/** The public board, with the way in always on screen. */
function Playing({ table }: { table: Table }) {
  const game = table.game!;
  return (
    <main className="grid h-dvh grid-cols-[minmax(0,1fr)_clamp(11rem,16vw,20rem)] gap-[2vmin] overflow-hidden p-[2.5vmin]">
      {/* Nothing here answers to a remote: phones do the playing. Boards are
          drawn for arm's length, so a TV shows them bigger. */}
      <div inert className="isolate min-h-0 min-w-0 [zoom:1.15] xl:[zoom:1.5] 2xl:[zoom:1.7]">
        <GameBoard
          key={game.sessionId}
          gameType={game.gameType}
          lobbyId={table.lobbyId}
          view={game.view}
          members={game.members}
          hostId={table.hostId}
        />
      </div>
      <aside className="flex min-h-0 flex-col justify-between gap-[2vmin]">
        <div>
          <p className="font-heading text-[clamp(1.25rem,2vw,2.25rem)] leading-tight text-foreground">
            {game.name}
          </p>
          <p className="text-[clamp(0.9rem,1.1vw,1.3rem)] text-muted-foreground">{table.name}</p>
        </div>
        <ScanToJoin table={table} caption="Scan to jump in" />
      </aside>
    </main>
  );
}

/** Before the first game, and between them. */
function Waiting({ table }: { table: Table }) {
  const secondsLeft = useNextGame(table.lobbyId, table.next, { watchOnly: true });
  const result = table.game?.finished ? table.game : null;
  const empty = table.people.length === 0;
  const countdown = table.next && (
    <>
      {table.next.name}
      {secondsLeft !== null && (
        <>
          {" "}
          in <span className="text-primary tabular-nums">{secondsLeft}</span>
        </>
      )}
    </>
  );

  return (
    <main className="grid h-dvh grid-cols-[minmax(0,1fr)_clamp(16rem,30vw,36rem)] items-center gap-[5vmin] overflow-hidden p-[5vmin]">
      <div className="flex min-w-0 flex-col gap-[4vmin]">
        <h1 className="font-heading text-[clamp(2.25rem,5.2vw,6rem)] leading-[0.98] text-balance text-foreground">
          {result
            ? `${result.standings[0]?.name} wins!`
            : table.next
              ? countdown
              : empty
                ? "Scan to sit down"
                : "Pick a game on your phone"}
        </h1>
        {result && table.next && (
          <p className="text-[clamp(1.3rem,2.6vw,3rem)] text-foreground">Next: {countdown}</p>
        )}

        {result ? (
          <ol className="flex flex-col gap-[1.5vmin]">
            {result.standings.map((s, i) => (
              <li
                key={s.id}
                className={cn(
                  "flex items-center gap-[2vmin] rounded-2xl px-[2vmin] py-[1.2vmin] text-[clamp(1.1rem,2vw,2.2rem)]",
                  i === 0 ? "bg-primary/15" : "bg-card"
                )}
              >
                <span className="w-[1.5em] text-center font-mono text-muted-foreground">{i + 1}</span>
                <SeatChip avatarId={s.avatarId} seat={s.seat} />
                <span className="min-w-0 truncate font-medium text-foreground">{s.name}</span>
                <span className="ml-auto text-[0.8em] text-muted-foreground">{s.detail}</span>
              </li>
            ))}
          </ol>
        ) : empty ? (
          <p className="text-[clamp(1.2rem,2.2vw,2.4rem)] text-muted-foreground">
            The first to sit down picks the game. Empty seats go to CPUs.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-[2.5vmin]">
            {table.people.map((p) => (
              <li
                key={p.id}
                className={cn(
                  "flex items-center gap-[1.5vmin] rounded-full bg-card py-[1vmin] pr-[3vmin] pl-[1vmin] text-[clamp(1.1rem,2vw,2.2rem)] text-foreground",
                  !p.here && "opacity-50"
                )}
              >
                <SeatChip avatarId={p.avatarId} seat={p.seat} />
                {p.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ScanToJoin table={table} caption={empty ? "Point your phone's camera here" : "Room for more"} />
    </main>
  );
}

function SeatChip({ avatarId, seat }: { avatarId: string | null; seat?: number }) {
  return avatarId ? (
    <AvatarChip avatarId={avatarId} seat={seat} className="size-[1.9em] shrink-0" />
  ) : (
    <span className="flex size-[1.9em] shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
      <RiRobot2Line className="size-[1.1em]" />
    </span>
  );
}

function ScanToJoin({ table, caption }: { table: Table; caption: string }) {
  return (
    <div className="flex flex-col items-center gap-[1.5vmin] text-center">
      <p className="text-[clamp(0.95rem,1.3vw,1.6rem)] text-muted-foreground">{caption}</p>
      <div
        role="img"
        aria-label={`QR code to join with code ${table.code}`}
        className="w-full rounded-2xl bg-(--qr-paper) p-[1vmin] [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
        // Our own output for our own URL (QRCode.toString in page.tsx).
        dangerouslySetInnerHTML={{ __html: table.qrSvg }}
      />
      <p className="font-mono text-[clamp(1.5rem,2.6vw,3.2rem)] tracking-[0.18em] text-primary">
        {table.code}
      </p>
    </div>
  );
}

/** Nobody touches a TV while they play, so ask it not to fall asleep. */
function useStayAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        lock = (await navigator.wakeLock?.request("screen")) ?? null;
      } catch {
        // Not supported, or not allowed. The screen saver wins.
      }
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, []);
}
