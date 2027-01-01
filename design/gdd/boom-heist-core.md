# Boom Heist — Core Design

**Status:** Implemented (v1, 2027-01-01) · **Module:** `lib/game/boom-heist/`
· **Tuning:** `lib/game/data/boom-heist.ts` · **Decision:** ADR-0006

## 1. Overview

A 2–4 player heist on a small 3D board. Everyone secretly plans up to three
steps and maybe a bomb; then all the plans play out at once. Blow open the
vault, fill your bag, and get it back to your van before the vault seals at the
end of turn 14. Most loot in the van wins.

## 2. Player Fantasy

A cheerful bank job that goes wrong in front of your friends. The good moments
are shared: the wall coming down, two thieves diving for the same gem, and the
richest player realising everyone is between them and their van.

## 3. Detailed Rules

**Setup.** An 11×11 board, the same from every corner. Each player starts at
their own corner, next to their van; two players start diagonally opposite. In
the middle is a 3×3 vault behind steel walls: eight gold stacks (3 each) and a
gem (8). Small coins (1) lie around outside. Pillars never break; crates and
steel walls do.

**Plan.** In secret, each player chooses:
- a path of 0–3 steps to neighbouring open tiles (no diagonals), and
- whether to leave a bomb on the tile they are standing on.

Walls, crates, pillars and bombs already on the board block the way. Other
thieves don't. Everyone can see *who* has
locked in, never *what*. You can change your plan until the last player locks in.

**Resolve**, in this order:
1. Bombs are laid.
2. Everyone walks in step: first steps together, then second, then third.
   Entering a tile takes its loot. Standing still takes what's underfoot.
   Entering your own corner moves your whole bag into the van.
3. If you end the turn on a tile with a richer thief, you take up to 2 from
   their bag. The lightest bag picks first.
4. This turn's bombs explode, two tiles in each direction. Pillars stop a
   blast; the first crate or wall it meets is destroyed and absorbs it. A blast
   sets off any other bomb it reaches. A broken crate may leave a coin. A bomb doesn't know its owner: get clear of your own.
5. Anyone in a blast drops half their bag (rounded up) and is **dazed**: they
   sit out the next turn, and can't be blasted again while dazed.

**End.** After turn 14, or as soon as there is nothing left to steal. Loot still
in a bag is lost.

**CPU players.** They plan from the public board only, and never read another
seat's plan. In order: take a full bag home; maybe ambush a rich neighbour; go
for the best loot per step; blow a way through to the vault, then to crates.

## 4. Formulas

| Quantity | Formula |
|---|---|
| Dropped when blasted | `ceil(bag × blastDropShare)` |
| Pickpocketed | `min(pickpocketMax, victim's bag)` |
| Score | loot in the van |
| Planning deadline | `now + turnMs + playbackMs` (first turn: `firstTurnMs`) |
| CPU loot value | `value / (steps + 2)` |
| CPU heads home when | `bag ≥ bankAt`, or `turnsLeft ≤ ceil(steps / 3) + homeMarginTurns` |

## 5. Edge Cases

- **Two thieves reach loot together:** the lighter bag gets it, then a coin toss.
- **Tied at the end:** the heavier bag, then a coin toss, frozen in the state.
- **Out of time:** you stand still that turn. You are never played by a CPU.
- **A plan arrives late:** moves carry their turn number, so it is refused.
- **Everyone is dazed:** that turn plays itself and the next one opens.
- **Someone quits:** their bag drops where they stood, their van's loot is out of
  the running, and the table stops waiting for them. One left standing wins.
- **Five or more in the lobby:** the host is told the game seats four.
- **No WebGL:** the board says so, and the scores and chat still work.

## 6. Dependencies

Lobby and sessions (ADR-0004), the module interface (ADR-0005, including
`ctx.humans` from Amendment 2), 3D boards (ADR-0006), seat colours.

## 7. Tuning Knobs

| Knob | Value | Sensible range | Effect |
|---|---|---|---|
| `turns` | 14 | 10–18 | Match length |
| `stepsPerTurn` | 3 | 2–4 | Pace; 4 outruns every blast |
| `bombFuseTurns` | 1 | 1–2 | 1 = a secret ambush, off the turn it's laid. 2 = everyone gets a full turn's warning (and the board's hints would need rewording) |
| `bombRange` | 2 | 1–3 | How much of the board a bomb controls |
| `blastDropShare` | 0.5 | 0.25–1 | Price of being caught |
| `pickpocketMax` | 2 | 1–4 | Catch-up strength |
| `turnMs` | 30 s | 15–45 s | Waiting |

Measured over 3,000 seeded all-CPU matches per table size: the vault is cracked on
turn 4; the winner brings home about 9 loot with two players and 12 with three or
four. A four-player match sees about 1.7 blast hits, a three-player one 0.6, a
two-player one almost none. With two or four players no corner is more than about
2 points off its fair share. With three, the corner between the other two wins
about 38% against a fair 33%; any three corners have one, so it is accepted for now.

Bombs first shipped with a full turn's warning (`bombFuseTurns: 2`), and CPUs were
hit about once in 25 four-player matches. Changed on 2027-01-01, before release.
**Open question for playtests:** bombs are free every turn. Is that too many?

## 8. Acceptance Criteria

Covered by `tests/boom-heist.test.ts` and the contract in
`tests/game-module.test.ts`:

- Every corner has the same reachable distances, and the vault starts shut.
- A rival's plan never appears in your view; that they're ready does.
- The turn resolves when the last human locks in, and not before.
- Blasts stop at pillars, are absorbed by walls, and chain.
- Nobody is stun-locked, and a fully dazed table carries on.
- Over 400 seeded matches, each of four seats wins 18–32%.

## UI Requirements

Scores on top, the board, one line saying what to do next, then *Leave a bomb*
and *Go*. Tap a tile to plan, tap it again to go, drag to turn the board. Keys:
arrows, B, Backspace, Enter. Planning a bomb lights up
the tiles it will burn. Scores wait for the turn to finish playing. With
reduced motion there is no shake, hopping or debris.

## Visual

A toy diorama on a teal table (`--bh-*` in `app/globals.css`). **Thieves have no
faces**: a smooth blank head under a beanie in the seat's colour. Nothing on the
head may read as eyes from above, which rules out ears and buttons. Everything
is built from simple shapes in code; there are no model files. The cover and
logo are renders of the game itself.
