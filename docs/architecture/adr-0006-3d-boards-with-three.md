# ADR-0006: 3D boards with Three.js

**Status:** Accepted
**Date:** 2027-01-01
**Extends:** ADR-0005 — the module interface is unchanged.

## Summary

A game may draw its board in 3D with **Three.js**, used directly behind a small
scene class and loaded only when that game is opened. Boom Heist is the first.
It also plans all seats at once, which needed **no change** to ADR-0005.

## Context

Nuno and Empire Wars are DOM and CSS. Boom Heist needs a board you can turn, with
thieves and blasts acting in it. The project had no approved game libraries.

## Decision

1. **Plain `three`, not React Three Fiber.** One turn is a scripted sequence
   (walk, grab, explode), which is simpler as ordinary async code than as React
   state, and it avoids a second dependency.
2. **A scene class is the boundary.** `components/game/<id>/scene.ts` takes a
   *view*, plays back a turn log, and reports which tile was tapped. It knows no
   rules. React never touches a mesh.
3. **Loaded with `import()`.** Only `scene.ts` may import `three`, and nothing may
   import `scene.ts` statically, so other pages don't pay for it.
4. **Colours still live in `globals.css`.** The scene reads tokens at start-up.
5. **The server stays the authority.** The turn's outcome is decided by the rules
   and recorded in `state.last`; the scene only acts it out. There is no physics.

### Planning at once, inside ADR-0005

- `currentMemberId` is the first seat that hasn't locked in.
- A seat in `ctx.humans` may plan out of order; CPUs only when they're that seat.
- When the last human locks in, the rules fill in the CPUs and resolve the turn.
- `turnExpired` is the planning deadline. Any client may report it, and the
  server checks its own clock.

This is the "pending phase with a deadline" ADR-0005 asks for, and the same shape
as Empire Wars' match setup.

## Consequences

- **Positive:** 3D is available to later games, and other pages stay the same size.
- **Negative:** the board needs WebGL (a clear message shows without it), and the
  3D view has no screen-reader equivalent beyond the scores and status line.
- **Negative:** scene code isn't unit-tested; rules are, and visuals are checked
  by screenshot.

## Alternatives considered

- **CSS 3D transforms:** no dependency, but no real lighting, shadows or picking.
- **React Three Fiber:** good for declarative scenes; see point 1. Revisit if a
  game needs its helpers.
- **A game engine (Babylon.js, PlayCanvas):** far larger than these games need.
