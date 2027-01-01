import { describe, expect, it } from "vitest";
import { mayChat } from "@/lib/chat-rules";
import { getGame, nextGameAfter } from "@/lib/game/catalog";
import { guestName } from "@/lib/guest-names";
import { START_DELAY } from "@/lib/lobby-rules";
import { PRESENCE, isAway, isHere, type Attendance } from "@/lib/presence-rules";
import {
  afterGame,
  canChoose,
  pickDelay,
  planRoster,
  type RosterGame,
  type RosterMember,
} from "@/lib/roster-rules";
import { usernameSchema } from "@/lib/validation";

// The rules that replaced the Ready button (ADR-0007).

const NOW = 1_760_000_000_000;
const ago = (ms: number) => new Date(NOW - ms);

function person(id: string, seat: number, over: Partial<RosterMember> = {}): RosterMember {
  return {
    id, seat, userId: `user-${id}`, isBot: false, lastSeenAt: ago(0), missedTurns: 0,
    sitOut: false, benched: false, ...over,
  };
}
const cpu = (id: string, seat: number): RosterMember =>
  person(id, seat, { userId: null, isBot: true });
const gone = { lastSeenAt: ago(PRESENCE.hereMs + 1) };

const GAME: RosterGame = { name: "Test", minPlayers: 2, maxPlayers: 4, cpuFill: 4 };
const plan = (members: RosterMember[], over: Partial<Parameters<typeof planRoster>[0]> = {}) =>
  planRoster({ members, game: GAME, cpusAllowed: true, chairs: 6, now: NOW, ...over });

describe("who is here", () => {
  it("believes a heartbeat for a while, then doesn't", () => {
    expect(isHere(person("a", 1, { lastSeenAt: ago(PRESENCE.hereMs) }), NOW)).toBe(true);
    expect(isHere(person("a", 1, gone), NOW)).toBe(false);
  });

  it("outlasts a background tab, which beats once a minute", () => {
    expect(PRESENCE.hereMs).toBeGreaterThan(60_000 + 10_000);
  });

  it("stops waiting for somebody who's here but not playing", () => {
    const once = person("a", 1, { missedTurns: PRESENCE.missedTurnsAway - 1 });
    const twice = person("a", 1, { missedTurns: PRESENCE.missedTurnsAway });
    expect(isAway(once, NOW)).toBe(false);
    expect(isAway(twice, NOW)).toBe(true);
    expect(isHere(twice, NOW)).toBe(true);
  });

  it("never calls a CPU away: there's nobody to come back", () => {
    expect(isAway(cpu("c", 2), NOW)).toBe(false);
    expect(isHere(cpu("c", 2), NOW)).toBe(false);
  });
});

describe("who gets dealt in", () => {
  it("fills one person's table with CPUs", () => {
    expect(plan([person("a", 1)])).toEqual({ ok: true, play: ["a"], bench: [], cpus: 3 });
  });

  it("leaves out anyone who's away or sitting out", () => {
    const members = [person("a", 1), person("b", 2, gone), person("c", 3, { sitOut: true })];
    expect(plan(members)).toMatchObject({ play: ["a"], cpus: 3 });
  });

  it("still deals in somebody who ignored the last game but is here", () => {
    expect(plan([person("a", 1, { missedTurns: 9 })])).toMatchObject({ play: ["a"] });
  });

  it("never lets CPUs push people past the chairs in the room", () => {
    const members = [1, 2, 3, 4, 5, 6].map((n) =>
      person(`p${n}`, n, { sitOut: n > 1 })
    );
    expect(plan(members)).toMatchObject({ ok: false });
    expect(plan(members.slice(0, 5))).toMatchObject({ play: ["p1"], cpus: 1 });
  });

  it("benches whoever doesn't fit, and lets them in first next time", () => {
    const six = [1, 2, 3, 4, 5, 6].map((n) => person(`p${n}`, n));
    expect(plan(six)).toEqual({
      ok: true, play: ["p1", "p2", "p3", "p4"], bench: ["p5", "p6"], cpus: 0,
    });
    const next = six.map((m) => ({ ...m, benched: m.seat > 4 }));
    expect(plan(next)).toEqual({
      ok: true, play: ["p1", "p2", "p5", "p6"], bench: ["p3", "p4"], cpus: 0,
    });
  });

  it("respects CPUs being off, and says what to do when that's not enough", () => {
    const two = [person("a", 1), person("b", 2)];
    expect(plan(two, { cpusAllowed: false })).toMatchObject({ play: ["a", "b"], cpus: 0 });
    expect(plan([two[0]], { cpusAllowed: false })).toMatchObject({
      ok: false, error: expect.stringContaining("Turn CPUs on"),
    });
  });

  it("won't deal to an empty room", () => {
    expect(plan([person("a", 1, gone), cpu("c", 2)])).toMatchObject({ ok: false });
  });
});

describe("choosing the game", () => {
  const table = (members: Attendance[]) => ({ hostId: "user-a", members });

  it("is the host's, or anyone's while the host is away", () => {
    const here = table([person("a", 1), person("b", 2)]);
    expect(canChoose(here, "user-a", NOW)).toBe(true);
    expect(canChoose(here, "user-b", NOW)).toBe(false);
    const hostGone = table([person("a", 1, gone), person("b", 2)]);
    expect(canChoose(hostGone, "user-b", NOW)).toBe(true);
    expect(canChoose(hostGone, "user-stranger", NOW)).toBe(false);
  });

  it("starts at once for somebody on their own, and counts down for a group", () => {
    const alone = table([person("a", 1), cpu("c", 2), person("b", 3, gone)]);
    expect(pickDelay(alone, "nuno", NOW)).toBe(0);
    const two = table([person("a", 1), person("b", 2)]);
    expect(pickDelay(two, "nuno", NOW)).toBe(START_DELAY.pickedMs.short);
    expect(pickDelay(two, "empire-wars", NOW)).toBe(START_DELAY.pickedMs.long);
  });
});

describe("what follows a game", () => {
  it("repeats a short game, and follows a long one with a short one", () => {
    expect(nextGameAfter("boom-heist")?.id).toBe("boom-heist");
    expect(nextGameAfter("empire-wars")?.length).toBe("short");
    expect(getGame("empire-wars")?.length).toBe("long");
  });

  it("counts down while somebody's playing", () => {
    expect(afterGame("nuno", [person("a", 1)], NOW)).toEqual({
      nextGameType: "nuno", startsAt: new Date(NOW + START_DELAY.nextMs.short),
    });
  });

  it("lets the table rest when nobody is", () => {
    const idle = [person("a", 1, { missedTurns: 2 }), person("b", 2, gone), cpu("c", 3)];
    expect(afterGame("nuno", idle, NOW)).toEqual({ nextGameType: null, startsAt: null });
  });
});

describe("guests", () => {
  it("get a handle nobody could choose for themselves", () => {
    for (let i = 0; i < 50; i++) {
      const { username, displayName } = guestName(() => i / 50);
      expect(usernameSchema.safeParse(username).success).toBe(false);
      expect(displayName).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
      expect(displayName.length).toBeLessThanOrEqual(30);
    }
  });

  it("type freely at private tables, but not at public ones", () => {
    expect(mayChat({ isGuest: true }, { visibility: "PRIVATE" })).toBe(true);
    expect(mayChat({ isGuest: true }, { visibility: "PUBLIC" })).toBe(false);
    expect(mayChat({ isGuest: false }, { visibility: "PUBLIC" })).toBe(true);
  });
});
