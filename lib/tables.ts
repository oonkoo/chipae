import "server-only";
import { pickBotName } from "@/lib/bots";
import { getGame } from "@/lib/game/catalog";
import { getGameModule } from "@/lib/game/registry";
import { loadActiveSession, persistGameState } from "@/lib/game/session";
import type { Prisma } from "@/lib/generated/prisma/client";
import { LOBBY_LIMITS, nextFreeSeat } from "@/lib/lobby-rules";
import { isHere, isPerson } from "@/lib/presence-rules";
import { pickDelay, planRoster } from "@/lib/roster-rules";

// Everything that changes who is sitting where, and the dealing that follows
// (ADR-0007). Each function runs inside a transaction whose caller already
// holds the lobby's lock (lib/locks.ts), and none of them publishes: that's the
// caller's job, after the commit.

type Tx = Prisma.TransactionClient;

const withPeople = {
  members: {
    orderBy: { seat: "asc" },
    include: {
      user: { select: { username: true, displayName: true, avatarId: true } },
    },
  },
} satisfies Prisma.LobbyInclude;

export type TableLobby = Prisma.LobbyGetPayload<{ include: typeof withPeople }>;

export function findTable(tx: Tx, lobbyId: string): Promise<TableLobby | null> {
  return tx.lobby.findUnique({ where: { id: lobbyId }, include: withPeople });
}

/** What a seat looks like once a CPU has it. The seat keeps its id. */
function asCpu(taken: (string | null)[]) {
  return {
    userId: null,
    isBot: true,
    botName: pickBotName(taken),
    botDifficulty: "NORMAL",
    role: "PLAYER",
    missedTurns: 0,
    sitOut: false,
    benched: false,
  } as const;
}

/** What a seat looks like once a person has it. */
function asPerson(userId: string) {
  const now = new Date();
  return {
    userId,
    isBot: false,
    botName: null,
    botDifficulty: null,
    missedTurns: 0,
    sitOut: false,
    benched: false,
    lastSeenAt: now,
    joinedAt: now,
  } as const;
}

/**
 * Take one person's row out of the room. Mid-game a CPU takes over their seat
 * and plays their hand on, so the table doesn't lose a player; a seat is its
 * LobbyMember id, so that is one update and the game never notices.
 */
export async function vacateSeat(tx: Tx, lobby: TableLobby, memberId: string): Promise<void> {
  const loaded = lobby.status === "IN_GAME" ? await loadActiveSession(tx, lobby.id) : null;
  const playing = loaded?.gameModule
    .standings(loaded.state)
    .some((s) => s.memberId === memberId && !s.eliminated);

  if (!loaded || !playing) {
    await tx.lobbyMember.delete({ where: { id: memberId } });
    return;
  }
  const cpu = asCpu(lobby.members.map((m) => m.botName));
  await tx.lobbyMember.update({ where: { id: memberId }, data: cpu });
  // If that was the last person playing, the game ends here and now.
  await persistGameState(tx, {
    lobbyId: lobby.id,
    session: loaded.session,
    gameModule: loaded.gameModule,
    state: loaded.state,
    members: lobby.members.map((m) => (m.id === memberId ? { ...m, ...cpu, user: null } : m)),
  });
}

export type LeaveOutcome = {
  closed: boolean;
  wasPlaying: boolean;
  newHostUsername: string | null;
};

/** Leave the room for good. The last person out closes it. */
export async function leaveTable(
  tx: Tx,
  lobbyId: string,
  userId: string
): Promise<LeaveOutcome | null> {
  const lobby = await findTable(tx, lobbyId);
  if (!lobby || lobby.status === "CLOSED") return null;
  const me = lobby.members.find((m) => m.userId === userId);
  if (!me) return null;

  const others = lobby.members.filter((m) => isPerson(m) && m.id !== me.id);
  const wasPlaying = lobby.status === "IN_GAME";
  if (others.length === 0) {
    // Last person out — the table folds. Chat and any open game go with it.
    await tx.lobbyMessage.deleteMany({ where: { lobbyId } });
    await tx.gameSession.updateMany({
      where: { lobbyId, endedAt: null },
      data: { endedAt: new Date() },
    });
    await tx.lobby.update({
      where: { id: lobbyId },
      data: { status: "CLOSED", nextGameType: null, startsAt: null, members: { deleteMany: {} } },
    });
    return { closed: true, wasPlaying, newHostUsername: null };
  }

  await vacateSeat(tx, lobby, me.id);

  let newHostUsername: string | null = null;
  if (lobby.hostId === userId) {
    // Somebody who's here, and has been the longest.
    const now = Date.now();
    const [heir] = others.sort(
      (a, b) =>
        Number(isHere(b, now)) - Number(isHere(a, now)) ||
        a.joinedAt.getTime() - b.joinedAt.getTime()
    );
    await tx.lobby.update({ where: { id: lobbyId }, data: { hostId: heir.userId! } });
    await tx.lobbyMember.update({ where: { id: heir.id }, data: { role: "HOST" } });
    newHostUsername = heir.user?.username ?? null;
  }
  return { closed: false, wasPlaying, newHostUsername };
}

/**
 * Seat somebody. A CPU always gives way to a person: mid-game they take over
 * its hand, and between games they take its chair. Returns what went wrong,
 * or null.
 */
export async function takeSeat(tx: Tx, lobbyId: string, userId: string): Promise<string | null> {
  const lobby = await findTable(tx, lobbyId);
  if (!lobby || lobby.status === "CLOSED") return "That table just closed";
  const people = lobby.members.filter(isPerson);
  if (people.some((m) => m.userId === userId)) return null;
  if (people.length >= lobby.maxPlayers) return "This table's full";

  const inPlay = await cpuInPlay(tx, lobby);
  if (inPlay) {
    await tx.lobbyMember.update({ where: { id: inPlay }, data: asPerson(userId) });
  } else {
    let seat = nextFreeSeat(
      lobby.members.map((m) => m.seat),
      LOBBY_LIMITS.maxPlayers
    );
    if (seat === null) {
      const spare = lobby.status === "OPEN" ? lobby.members.find((m) => m.isBot) : undefined;
      if (!spare) return "This table's full";
      await tx.lobbyMember.delete({ where: { id: spare.id } });
      seat = spare.seat;
    }
    await tx.lobbyMember.create({ data: { lobbyId, seat, ...asPerson(userId) } });
  }

  // A table opened from a TV belongs to nobody yet; the first to sit hosts it.
  if (!people.some((m) => m.userId === lobby.hostId)) {
    await tx.lobby.update({ where: { id: lobbyId }, data: { hostId: userId } });
    await tx.lobbyMember.updateMany({ where: { lobbyId, userId }, data: { role: "HOST" } });
  }
  return null;
}

/** A CPU seat that is still in the running game, or null. */
async function cpuInPlay(tx: Tx, lobby: TableLobby): Promise<string | null> {
  if (lobby.status !== "IN_GAME") return null;
  const loaded = await loadActiveSession(tx, lobby.id);
  if (!loaded) return null;
  const alive = new Set(
    loaded.gameModule
      .standings(loaded.state)
      .filter((s) => !s.eliminated)
      .map((s) => s.memberId)
  );
  return lobby.members.find((m) => m.isBot && alive.has(m.id))?.id ?? null;
}

/** Somebody already in the room, but not in this game, takes over a CPU's hand. */
export async function takeCpuHand(tx: Tx, lobby: TableLobby, userId: string): Promise<string | null> {
  const mine = lobby.members.find((m) => m.userId === userId);
  if (!mine) return "You're not at this table";
  const target = await cpuInPlay(tx, lobby);
  if (!target) return "No CPU seats left in this game";
  const role = mine.role;
  await tx.lobbyMember.delete({ where: { id: mine.id } });
  await tx.lobbyMember.update({ where: { id: target }, data: { ...asPerson(userId), role } });
  return null;
}

/**
 * Deal a game to whoever is here. Nobody has to say they're ready: being here
 * is being ready (ADR-0007). Returns what went wrong, or null.
 */
export async function dealTable(tx: Tx, lobby: TableLobby, gameId: string): Promise<string | null> {
  const game = getGame(gameId);
  // The catalog may list a game before its rules module ships.
  const gameModule = game?.available ? getGameModule(game.id) : null;
  if (!game || !gameModule) return "That game isn't on the shelf yet";
  if (lobby.status === "CLOSED") return "That table just closed";

  if (lobby.status === "IN_GAME") {
    // A lobby stuck IN_GAME with no *readable* session can never be played or
    // reset from the UI. That happens for real: deploying a change to a game's
    // state shape leaves every in-flight save unparseable. Retire the dead
    // session and carry on rather than leaving the table bricked.
    if (await loadActiveSession(tx, lobby.id)) return "There's a game on already";
    await tx.gameSession.updateMany({
      where: { lobbyId: lobby.id, endedAt: null },
      data: { endedAt: new Date() },
    });
  }

  const now = Date.now();
  const roster = planRoster({
    members: lobby.members,
    game,
    cpusAllowed: lobby.cpuFill,
    chairs: LOBBY_LIMITS.maxPlayers,
    now,
  });
  if (!roster.ok) return roster.error;

  // CPUs are furniture: keep as many as this game needs, and no more.
  const cpus = lobby.members.filter((m) => m.isBot);
  const keep = cpus.slice(0, roster.cpus);
  await tx.lobbyMember.deleteMany({
    where: { id: { in: cpus.slice(roster.cpus).map((m) => m.id) } },
  });
  const seats = [...lobby.members.filter(isPerson), ...keep].map((m) => m.seat);
  const names = keep.map((m) => m.botName);
  const added: { id: string; seat: number }[] = [];
  for (let i = keep.length; i < roster.cpus; i++) {
    const seat = nextFreeSeat(seats, LOBBY_LIMITS.maxPlayers);
    if (seat === null) break;
    const cpu = asCpu(names);
    added.push(
      await tx.lobbyMember.create({
        data: { lobbyId: lobby.id, seat, ...cpu },
        select: { id: true, seat: true },
      })
    );
    seats.push(seat);
    names.push(cpu.botName);
  }

  const dealtIn = [
    ...lobby.members.filter((m) => roster.play.includes(m.id)),
    ...keep,
    ...added,
  ].sort((a, b) => a.seat - b.seat);

  const state = gameModule.deal(
    dealtIn.map((m) => m.id),
    { random: Math.random, now, humans: roster.play }
  );
  await tx.gameSession.create({
    // The module owns the shape; Prisma just stores it as Json.
    data: { lobbyId: lobby.id, gameType: game.id, state: state as Prisma.InputJsonValue },
  });
  await tx.lobby.update({
    where: { id: lobby.id },
    data: { status: "IN_GAME", gameType: game.id, nextGameType: null, startsAt: null },
  });
  // Sitting out lasts one game. Missing out puts you at the front of the line.
  await tx.lobbyMember.updateMany({
    where: { lobbyId: lobby.id },
    data: { sitOut: false, benched: false, missedTurns: 0 },
  });
  await tx.lobbyMember.updateMany({
    where: { id: { in: roster.bench } },
    data: { benched: true },
  });
  const players = lobby.members.flatMap((m) =>
    m.userId && roster.play.includes(m.id) ? [m.userId] : []
  );
  await tx.user.updateMany({ where: { id: { in: players } }, data: { lastGameType: game.id } });
  return null;
}

/**
 * Line a game up: a countdown everyone sees, or straight in for somebody on
 * their own. Returns what went wrong, or null.
 */
export async function queueGame(tx: Tx, lobby: TableLobby, gameId: string): Promise<string | null> {
  const now = Date.now();
  const delay = pickDelay(lobby, gameId, now);
  if (delay === 0) return dealTable(tx, lobby, gameId);
  await tx.lobby.update({
    where: { id: lobby.id },
    data: { nextGameType: gameId, startsAt: new Date(now + delay) },
  });
  return null;
}
