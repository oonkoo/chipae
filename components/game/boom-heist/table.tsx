"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { RiFireFill, RiQuestionLine, RiTimeLine } from "@remixicon/react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BOARD_WIDTH, BOOM_HEIST_CONFIG as CONFIG } from "@/lib/game/data/boom-heist";
import {
  dangerCells,
  isOpen,
  neighbours,
  pathsFrom,
  type BoomMove,
  type BoomView,
  type Plan,
} from "@/lib/game/boom-heist/rules";
import type { BoardMember } from "@/components/game/types";
import type { BoomScene, Mark } from "./scene";
import { cn } from "@/lib/utils";

// The Boom Heist table (design/gdd/boom-heist-core.md > UI Requirements):
// scores on top, the 3D board, then what to do next and the two buttons that
// do it. Presentation only — the server resolves every turn.
//
// How it reaches the server is the caller's business (`board.tsx` passes the
// real actions), so the table can be driven without a lobby or a database.

const NO_PLAN: Plan = { bomb: false, path: [] };

const HOW_TO_PLAY = [
  "Plan up to three steps in secret. When everyone is ready, all the plans play out at once.",
  "Leave a bomb where you stand and run. It blows at the end of the same turn, two tiles each way, through crates and the vault's steel walls.",
  "Nobody sees your bomb coming, and you can't see theirs. A blast spills half your bag and costs you a turn. End on a richer thief's tile to pick their pocket.",
  "Loot only counts once you carry it back to your own corner. Whatever is still in a bag when the vault seals is lost.",
];

/** Seconds left to plan. Counts from a deadline, so it can't drift. */
function Countdown({ until }: { until: number }) {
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
        "flex items-center gap-1 font-mono text-sm tabular-nums",
        seconds <= 10 && "text-(--bh-gold)"
      )}
    >
      <RiTimeLine className="size-4" aria-hidden />
      <span className="sr-only">Time left: </span>
      {seconds}s
    </span>
  );
}

/** The one thing worth saying about the turn that just played. */
function recap(view: BoomView, who: (id: string) => string): string | null {
  const log = view.last;
  if (!log) return null;
  const hit = log.hits.find((h) => h.id === view.you?.memberId) ?? log.hits[0];
  if (hit) return `${who(hit.id)} got blasted${hit.dropped ? ` and dropped ${hit.dropped}` : ""}!`;
  if (log.broken.some((b) => b.kind === "w")) return "The vault is cracked!";
  const picked = log.pickpockets[0];
  if (picked) return `${who(picked.id)} picked ${picked.value} from ${who(picked.fromId)}.`;
  const bank = log.banks[0];
  if (bank) return `${who(bank.id)} got ${bank.value} home.`;
  return null;
}

export function BoomHeistTable({
  view,
  members,
  onPlan,
  onAdvance,
}: {
  view: BoomView;
  members: BoardMember[];
  /** Lock in a plan. Resolves to what went wrong, or null. */
  onPlan: (move: BoomMove) => Promise<string | null>;
  /** Ask the server to act for a CPU, or for someone who ran out of time. */
  onAdvance: () => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<BoomScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ text: string; version: number } | null>(null);
  /** Your unsent plan, tagged with its turn so an old one drops away by itself. */
  const [draft, setDraft] = useState<{ turn: number; plan: Plan } | null>(null);
  /**
   * The view the 3D board has caught up with. Scores and marks read from this
   * one, so they don't give away a turn that is still playing out.
   */
  const [settled, setSettled] = useState(view);
  const shown = failed ? view : settled;
  const playing = shown.turn !== view.turn || shown.winnerId !== view.winnerId;

  const byId = new Map(members.map((m) => [m.id, m]));
  const youId = view.you?.memberId ?? null;
  const nameOf = (id: string) => {
    const member = byId.get(id);
    if (!member) return "A departed thief";
    return member.isBot ? (member.botName ?? "CPU") : member.displayName || `@${member.username}`;
  };
  const who = (id: string) => (id === youId ? "You" : nameOf(id));
  const isCpu = (id: string) => byId.get(id)?.isBot ?? true;

  // ── The 3D board ──────────────────────────────────────────────────────────
  // Members keep their seats for a whole game, so the first list is enough.
  const [seatById] = useState(() => new Map(members.map((m) => [m.id, m.seat])));
  useEffect(() => {
    let current: BoomScene | null = null;
    let cancelled = false;
    void import("./scene")
      .then(({ BoomScene }) => {
        if (cancelled || !stageRef.current) return;
        current = new BoomScene(stageRef.current, (id) => seatById.get(id) ?? 1);
        setScene(current);
      })
      // No WebGL, or the chunk didn't load. Either way, say so.
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      current?.dispose();
      setScene(null);
    };
  }, [seatById]);

  useEffect(() => {
    if (!scene) return;
    let mounted = true;
    void scene.show(view).then(() => {
      if (mounted) setSettled(view);
    });
    return () => {
      mounted = false;
    };
  }, [scene, view]);

  // ── Keeping the table moving ──────────────────────────────────────────────
  // While people are still planning, CPUs wait: the server fills their plans in
  // when the last person locks in. Only a table with nobody left to wait for
  // needs a nudge — and that waits for the last turn to finish playing.
  const waiting = view.seats.filter((s) => !s.quit && !s.ready);
  const onlyCpus = waiting.length > 0 && waiting.every((s) => isCpu(s.memberId));
  const advanceRef = useRef(onAdvance);
  useEffect(() => {
    advanceRef.current = onAdvance;
  }, [onAdvance]);

  useEffect(() => {
    if (view.winnerId || !onlyCpus || playing) return;
    const delay =
      CONFIG.botDelayMsMin + Math.random() * (CONFIG.botDelayMsMax - CONFIG.botDelayMsMin);
    const timer = setTimeout(() => advanceRef.current(), delay);
    return () => clearTimeout(timer);
  }, [view.version, view.winnerId, onlyCpus, playing]);

  // Serverless has no clock, so a deadline only passes because a client says
  // so. The server checks it against its own; jitter spreads the callers out.
  useEffect(() => {
    if (view.winnerId) return;
    const wait =
      Math.max(0, view.turnExpiresAt - Date.now()) + Math.random() * CONFIG.turnJitterMaxMs;
    const timer = setTimeout(() => advanceRef.current(), wait);
    return () => clearTimeout(timer);
  }, [view.version, view.winnerId, view.turnExpiresAt]);

  // ── Your plan ─────────────────────────────────────────────────────────────
  const me = view.seats.find((s) => s.memberId === youId);
  const locked = view.you?.plan ?? null;
  const editing = draft?.turn === view.turn ? draft.plan : null;
  const plan = editing ?? locked ?? NO_PLAN;
  const canPlan = !!me && !me.stunned && !view.winnerId && !playing && !pending && !failed;
  const isSent = locked !== null && editing === null;
  const canBomb =
    canPlan &&
    !view.bombs.some((b) => b.ownerId === youId || b.cell === me.cell);

  const edit = (next: Plan) => setDraft({ turn: view.turn, plan: next });

  async function send() {
    if (!canPlan || isSent) return;
    const at = view.version;
    setPending(true);
    setError(null);
    const problem = await onPlan({ kind: "plan", turn: view.turn, ...plan });
    setPending(false);
    if (problem) setError({ text: problem, version: at });
    else setDraft(null);
  }

  function tapCell(cell: number) {
    if (!canPlan) return;
    if (!isSent && plan.path.at(-1) === cell) return void send();
    const path = cell === me.cell ? [] : pathsFrom(view, me.cell).get(cell);
    if (path && path.length <= CONFIG.stepsPerTurn) edit({ ...plan, path });
  }

  function toggleBomb() {
    if (canBomb) edit({ ...plan, bomb: !plan.bomb });
  }

  function onKeyDown(event: KeyboardEvent) {
    const arrow = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[
      event.key
    ];
    if (arrow) {
      event.preventDefault();
      if (!canPlan || !scene || plan.path.length >= CONFIG.stepsPerTurn) return;
      const { dx, dy } = scene.screenStep(arrow[0], arrow[1]);
      const from = plan.path.at(-1) ?? me.cell;
      const next = from + dx + dy * BOARD_WIDTH;
      const back = next === me.cell && plan.bomb;
      if (neighbours(from).includes(next) && isOpen(view, next) && !back) {
        edit({ ...plan, path: [...plan.path, next] });
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      void send();
    } else if (event.key.toLowerCase() === "b") {
      toggleBomb();
    } else if (event.key === "Backspace") {
      event.preventDefault();
      if (canPlan) edit({ ...plan, path: plan.path.slice(0, -1) });
    }
  }

  // ── Marks on the floor ────────────────────────────────────────────────────
  const marks: Mark[] = [];
  // Everything that will burn this turn as far as *you* know: your own planned
  // bomb included. Rivals' bombs are secret until the turn plays out.
  const bombs =
    me && plan.bomb
      ? [...view.bombs, { cell: me.cell, ownerId: me.memberId, fuse: CONFIG.bombFuseTurns }]
      : view.bombs;
  const danger =
    playing || view.winnerId
      ? new Set<number>()
      : dangerCells({ terrain: view.terrain, bombs });
  for (const cell of danger) marks.push({ cell, kind: "danger" });
  if (me && !me.stunned && !playing && !view.winnerId) {
    if (!isSent) {
      for (const [cell, path] of pathsFrom(view, me.cell)) {
        if (path.length > 0 && path.length <= CONFIG.stepsPerTurn) {
          marks.push({ cell, kind: "reach", scale: 0.9 });
        }
      }
    }
    plan.path.forEach((cell, i) =>
      marks.push({ cell, kind: "path", scale: i === plan.path.length - 1 ? 0.8 : 0.35 })
    );
  }
  // A string key, so the scene is only touched when the marks really change.
  const marksKey = JSON.stringify(marks);
  useEffect(() => {
    scene?.setMarks(JSON.parse(marksKey) as Mark[]);
  }, [scene, marksKey]);

  // ── Words ─────────────────────────────────────────────────────────────────
  const turnsLeft = view.turns - view.turn + 1;
  const hint = (() => {
    if (error && error.version === view.version) return error.text;
    if (view.winnerId) return "The vault is sealed.";
    if (playing) return "Everyone moves!";
    if (!me) return "You're watching this one.";
    if (me.stunned) return "You got blasted. You sit this turn out.";
    if (isSent) {
      const people = waiting.filter((s) => !isCpu(s.memberId)).map((s) => nameOf(s.memberId));
      return people.length > 0 ? `Locked in. Waiting for ${people.join(", ")}.` : "Locked in.";
    }
    if (danger.has(plan.path.at(-1) ?? me.cell)) return "Red tiles burn this turn. Don't end on one!";
    if (plan.bomb) return "Your bomb blows this turn, and you'll be clear of it.";
    if (view.turn === 1) return "Tap a tile to plan up to 3 steps. Everyone moves at once.";
    const news = recap(view, who);
    if (news) return news;
    if (me.bag > 0 && turnsLeft <= 4) return "The vault seals soon. Get your loot home!";
    return me.bag > 0
      ? "Loot is safe once it's back in your corner."
      : "Bomb a steel wall to get into the vault.";
  })();

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-hidden rounded-3xl bg-(--bh-ground) p-3 text-(--bh-ink)">
      <div className="flex items-center justify-between gap-3">
        <p className="font-heading text-xl">
          {shown.winnerId ? "Vault sealed" : turnsLeft === 1 ? "Last turn" : `Turn ${view.turn} of ${view.turns}`}
        </p>
        <div className="flex items-center gap-2">
          {!view.winnerId && !playing && <Countdown until={view.turnExpiresAt} />}
          <Button variant="ghost" size="icon" aria-label="How to play" onClick={() => setHelpOpen(true)}>
            <RiQuestionLine />
          </Button>
        </div>
      </div>

      <ul className="grid grid-cols-[repeat(auto-fit,minmax(0,1fr))] gap-2">
        {shown.seats.map((seat) => (
          <li
            key={seat.memberId}
            className={cn("min-w-0 rounded-xl bg-(--bh-panel) px-2.5 py-1.5 text-sm", seat.quit && "opacity-50")}
          >
            <p className="flex items-center gap-1.5 font-bold">
              <span
                aria-hidden
                className="size-3 shrink-0 rounded-full"
                style={{ background: `var(--chart-${byId.get(seat.memberId)?.seat ?? 1})` }}
              />
              <span className="truncate">{who(seat.memberId)}</span>
            </p>
            <p className="tabular-nums">
              {seat.quit ? "Left" : <>Van {seat.van}<br />Bag {seat.bag}</>}
            </p>
          </li>
        ))}
      </ul>

      <div
        ref={stageRef}
        tabIndex={0}
        role="application"
        aria-label="Heist board. Arrow keys plan steps, Backspace undoes one, B leaves a bomb, Enter locks in."
        className="relative min-h-0 flex-1 cursor-pointer touch-none rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-(--bh-ink)"
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          scene?.pointerDown(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => scene?.pointerMove(e.clientX, e.clientY)}
        onPointerCancel={() => scene?.pointerCancel()}
        onPointerUp={(e) => {
          const cell = scene?.pointerUp(e.clientX, e.clientY);
          if (cell != null) tapCell(cell);
        }}
      >
        {!scene && (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm">
            {failed
              ? "This browser couldn't start the 3D board. Try turning on hardware acceleration, or another browser."
              : "Setting up the vault…"}
          </p>
        )}
      </div>

      <p aria-live="polite" className="flex min-h-10 items-center justify-center text-center text-sm font-bold text-balance">
        {hint}
      </p>
      {me && !view.winnerId && (
        <div className="flex justify-center gap-2">
          <Button variant="secondary" aria-pressed={plan.bomb} disabled={!canBomb} onClick={toggleBomb}>
            <RiFireFill aria-hidden />
            {plan.bomb ? "Cancel bomb" : "Leave a bomb"}
          </Button>
          {isSent && !me.stunned ? (
            <Button variant="secondary" disabled={!canPlan} onClick={() => edit(locked)}>
              Change plan
            </Button>
          ) : (
            <Button variant="game" className="min-w-28" disabled={!canPlan} onClick={() => void send()}>
              {plan.path.length > 0 || plan.bomb ? "Go" : "Stay put"}
            </Button>
          )}
        </div>
      )}

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>How to play</DialogTitle>
            <DialogDescription>
              Crack the vault and get the most loot home in {view.turns} turns.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-sm">
            {HOW_TO_PLAY.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}
