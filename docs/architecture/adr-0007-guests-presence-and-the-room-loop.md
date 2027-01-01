# ADR-0007: Guests, presence and the room loop

**Status:** Accepted and implemented
**Date:** 2027-01-01
**Changes:** ADR-0004 (Ready is gone; leaving no longer eliminates a seat),
ADR-0005 (two optional module methods). ADR-0001 and 0003 stand.

## Summary

Anybody can play without an account. Being at the table is being ready. The
next game starts itself, CPUs fill in for people who aren't there, and any
screen can show the table. This is Phase 0 of `docs/platform-v2/`, built on the
current stack.

## Context

To play one game you had to sign up, pick a username, open a lobby, add CPUs,
and have everybody tap Ready — and tap it again after every game. An invited
friend met the same wall.

Ready couldn't simply be deleted. It was the server's only evidence that a
person was really there, and Nuno had no turn clock, so one closed tab would
have stopped a table for good. The pieces had to arrive in order.

## Decision

### Guests are ordinary users

- A guest is a `User` row with `isGuest`, held by a random secret in an
  HttpOnly cookie. Only its SHA-256 is stored.
- Guests are made in **server actions only** (`ensurePlayer()`). A render can't
  set cookies, which also means a crawler or a link preview can't create one.
- Signing **up** fills in `kindeId` on the *same row*, so nothing moves.
  Signing **in** to an existing account folds the guest into it, once.
- Guests shuffle a name rather than typing one, because it can end up on a
  shared TV. Their handles contain hyphens, which `usernameSchema` forbids, so
  they never occupy a name somebody could want.
- Guests can't add friends, or type at public tables.
- Guests idle for 90 days are deleted when new ones are made; there's no
  scheduler to do it otherwise.

### Presence is a heartbeat

- `LobbyMember.lastSeenAt`, refreshed every 20 s by `/api/lobby/[id]/here`. That's
  a route handler because server actions queue one at a time per page, and a
  heartbeat must never hold up a move.
- Somebody is **here** for 75 s after a beat: long enough for a background tab,
  which browsers slow to one timer a minute.
- Somebody is **away** if they're not here, or if two of their turns in a row
  ran out. Nobody waits for them.

### A seat is one of three things

| Seat | Who decides |
|---|---|
| A person | Them, within the turn clock |
| A person who's away | The game's own careful autopilot, straight away |
| A CPU | The full computer player |

**An away person stays in `ctx.humans`.** That is what keeps the careful
autopilot on their seat; dropping them from it would hand their seat to a CPU
that bids and spends what is still theirs.

Leaving converts the seat to a CPU, and joining mid-game converts a CPU seat to
a person. A seat is its `LobbyMember.id`, so both are one update and the game
never notices.

When every person in a game is away, `advanceBot` refuses and the table pauses.
The first one back restarts the clock (`restartClock`).

### The loop

`pickGame` → `Lobby.startsAt` → every client counts down → `beginNextGame`, and
the lock lets exactly one of them deal. `persistGameState` queues the next game
the same way when one ends. Who gets dealt in is `planRoster`, which is pure.

### New optional module methods

| Method | For |
|---|---|
| `waitingOn(state)` | Who missed their turn when a clock runs out. Empire Wars returns nobody during an auction: its countdown *is* how it ends |
| `restartClock(state, now)` | A fresh turn after a pause |

`turnExpired` is unchanged, but **every game now needs one**.

### The TV

`/tv/[code]` renders `viewFor(state, null)` and nothing else. It needs no seat, so
it isn't on the lobby's Pusher channel and polls every two seconds.

## Consequences

- **Positive:** one tap to a running game; one tap to join one.
- **Positive:** the whole lobby flow can be tested end to end without Kinde.
- **Negative:** a guest is one browser. Opening a link inside another app, then
  in Safari, makes two guests. An account is the only full answer.
- **Negative:** each open table costs a small write every 20 s per person.
- **Negative:** countdowns and timeouts still depend on somebody's browser being
  open. Only a server with its own clock fixes that (Phase 1).
- **Follow-up:** `LobbyMember.ready` is unused and can be dropped once no
  deployed version reads it. Typed chat for guests needs an age question
  before the site is promoted beyond people with a link.

## ADR Dependencies

ADR-0001 (events are hints; without Pusher, clients now poll), ADR-0004,
ADR-0005.

## Engine Compatibility

Next.js 16: cookies are writable only in Server Functions and Route Handlers.
The QR code uses `qrcode`, rendered to SVG on the server.

## GDD Requirements Addressed

`docs/platform-v2/01-product-and-ux.md` (Guests; Starting a game without Ready)
and `05-roadmap-risks-review.md` (Phase 0, steps 1–5).

## Validation

`tests/table-rules.test.ts` and the turn-clock suite in `tests/nuno-rules.test.ts`.
Checked in browsers against Postgres, on a production build: play, join
mid-game, win, automatic next game, sit out, away and back, pause, leave,
remove, host away, switching tables, and all three games on the TV page.
