import { getGame, nextGameAfter } from "@/lib/game/catalog";
import { START_DELAY } from "@/lib/lobby-rules";
import { isAway, isHere, isPerson, type Attendance } from "@/lib/presence-rules";

// Who gets dealt in (ADR-0007). Pure, so the rules that replaced the Ready
// button can be read and tested in one place.

export type RosterMember = Attendance & {
  id: string;
  seat: number;
  /** Asked to miss the next game. */
  sitOut: boolean;
  /** Missed the last game because there was no room; first in line now. */
  benched: boolean;
};

export type RosterGame = {
  name: string;
  minPlayers: number;
  maxPlayers: number;
  /** CPUs top the table up to this many. */
  cpuFill: number;
};

export type Roster =
  | {
      ok: true;
      /** People to deal in, in seat order. */
      play: string[];
      /** People who wanted in but don't fit. */
      bench: string[];
      cpus: number;
    }
  | { ok: false; error: string };

export function planRoster(opts: {
  members: RosterMember[];
  game: RosterGame;
  /** The host's "CPUs fill empty seats" switch. */
  cpusAllowed: boolean;
  /** Chairs in the room. Everyone in it holds one, playing or not. */
  chairs: number;
  now: number;
}): Roster {
  const { members, game, cpusAllowed, chairs, now } = opts;
  const people = members.filter(isPerson);
  const willing = people
    .filter((m) => isHere(m, now) && !m.sitOut)
    .sort((a, b) => Number(b.benched) - Number(a.benched) || a.seat - b.seat);
  if (willing.length === 0) return { ok: false, error: "Nobody's here to deal in" };

  const bySeat = (a: RosterMember, b: RosterMember) => a.seat - b.seat;
  const play = willing.slice(0, game.maxPlayers).sort(bySeat);
  const bench = willing.slice(game.maxPlayers).sort(bySeat);

  const wanted = cpusAllowed ? Math.min(game.cpuFill, game.maxPlayers) - play.length : 0;
  const cpus = Math.max(0, Math.min(wanted, chairs - people.length));
  if (play.length + cpus < game.minPlayers) {
    return {
      ok: false,
      error: cpusAllowed
        ? `${game.name} needs ${game.minPlayers} players`
        : `${game.name} needs ${game.minPlayers} players. Turn CPUs on, or invite someone`,
    };
  }
  return {
    ok: true,
    play: play.map((m) => m.id),
    bench: bench.map((m) => m.id),
    cpus,
  };
}

/**
 * What follows a finished game: the next one, already counting down — unless
 * nobody was really playing, in which case the table rests.
 */
export function afterGame(
  gameType: string,
  members: Attendance[],
  now: number
): { nextGameType: string | null; startsAt: Date | null } {
  const someoneHere = members.some((m) => isPerson(m) && !isAway(m, now));
  const next = someoneHere ? nextGameAfter(gameType) : null;
  if (!next) return { nextGameType: null, startsAt: null };
  const delay = START_DELAY.nextMs[getGame(gameType)?.length ?? "short"];
  return { nextGameType: next.id, startsAt: new Date(now + delay) };
}

/** May this person choose the game? The host, or anyone while the host is away. */
export function canChoose(lobby: { hostId: string; members: Attendance[] }, userId: string, now: number): boolean {
  if (lobby.hostId === userId) return true;
  if (!lobby.members.some((m) => m.userId === userId)) return false;
  const host = lobby.members.find((m) => m.userId === lobby.hostId);
  return !host || !isHere(host, now);
}

/** How long a picked game waits. Somebody on their own has nobody to wait for. */
export function pickDelay(
  lobby: { members: Attendance[] },
  gameId: string,
  now: number
): number {
  const here = lobby.members.filter((m) => isHere(m, now)).length;
  return here > 1 ? START_DELAY.pickedMs[getGame(gameId)?.length ?? "short"] : 0;
}
