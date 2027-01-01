# 5. Roadmap, risks and review

## The order of work

Each phase ends in a gate. If the gate fails, we stop and choose again, rather than carrying on. Sizes are relative to each other.

```mermaid
flowchart TB
  subgraph first[" "]
    direction LR
    P0["0. Fix today's site,<br/>test on real TVs<br/>medium"] --> G0{Groups return?<br/>TVs cope?} -->|yes| P1["1. Rooms and<br/>players<br/>large"] --> P2["2. Android and<br/>web, with Nuno<br/>large"]
    G0 -->|no| F[Fix the game night,<br/>or wrap the<br/>web app]
  end
  subgraph then[" "]
    direction LR
    P3["3. All games,<br/>plus a quick one<br/>large"] --> P4["4. TV apps<br/>medium"] --> P5["5. Grow<br/>and earn<br/>ongoing"] --> P6["6. iPhone and<br/>partner games"]
  end
  first --> then
  classDef p fill:#e7ecff,stroke:#4257c9,color:#131b4d
  classDef g fill:#fff0cf,stroke:#b07a10,color:#3d2a02
  classDef r fill:#ffe0d9,stroke:#c8432b,color:#3b0f06
  classDef row fill:none,stroke:none
  class P0,P1,P2,P3,P4,P5,P6 p
  class G0 g
  class F r
  class first,then row
```

There are no dates here, because they depend on who builds it and how many hours they have. Phase 0 will show the real pace.

### Phase 0: fix today's site, and test on real TVs

**On today's site,** in this order, because each step needs the one before:

1. Give Nuno a turn clock. Without it, one closed tab would stop a table for good once Ready is gone.
2. Notice who is really there, and deal in only those people.
3. Remove Ready. Add the countdown, CPU fill and the automatic next game.
4. Let guests play, with a name and a seat in one tap.
5. Add a table page for a TV or laptop, showing the public view and a QR code.

Then watch three real groups use it.

**On real devices,** three quick tests that we throw away afterwards:

1. One Nuno table, built for both Android and the web, used only with a remote on a Google TV and a 2022 Samsung TV. Check the colours and the selection ring too.
2. Boom Heist's 3D scene in a web page on a cheap Fire TV stick, a cheap Android phone and that Samsung TV.
3. An update sent directly to an Android phone and a Fire TV, without a store.

**Gate:** at least two of the three groups come back within a week without being asked. The device tests run at 30 frames a second or better, and you can always reach every button. If only the 3D test fails, TVs get a flat version of Boom Heist and the plan continues.

### Phase 1: rooms and players

The room server, guests and accounts, crews, and the move to Better Auth.

**Gate:** two people finish Nuno on plain test screens. One locks their phone for two minutes and comes back. The server restarts mid-game. Nothing is lost.

### Phase 2: Android and web, with Nuno

The new app: Play, join by link, crews, the automatic next game, chat and shortcuts. Private testing first. The current site stays live.

**Gate:** twelve groups are invited, and at least 40% of their members play in a given week.

### Phase 3: all three games, plus a quick one

Empire Wars rebuilt with a quick match. Boom Heist as the first web game. One new game of two to five minutes. Then accounts move and the old site retires.

**Gate:** everything people used on the old site still works, and nobody lost an account.

### Phase 4: TV apps

Google TV and Fire OS first, then Samsung, then Vega.

**Gate:** someone who has never seen Chipae gets a table playing from a TV without help.

### Phase 5: grow and earn

Game nights, sharing, Discord, more short games. Then looks and Plus, when the numbers in document 4 are met.

### Phase 6: iPhone and partner games

Only once there's an audience to bring.

### Waits we don't control

| Wait | What to do |
|---|---|
| A new personal Google Play account must run [a closed test with 12 people for 14 days](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en) | Your first groups are the testers. Start early in Phase 2 |
| Google's [new memory and quality limits start in February 2027](https://android-developers.googleblog.com/2026/08/app-quality-memory-optimization-secure-onboarding.html?hl=ja) | Test memory on a cheap phone from the first build |
| Samsung outside the US needs a partner agreement | Ask during Phase 0 |
| Legal check on names, art and children's privacy | Before any store listing |
| Amazon's and Samsung's app reviews | Submit a simple version early to learn how long they take |

### What you'll need to buy

| When | What |
|---|---|
| Phase 0 | Access to a 2022 Samsung TV (borrowed or second-hand), a cheap Fire TV stick, a cheap Google TV stick, and a budget Android phone |
| Phase 1 | Cloudflare, from $5 a month. Postgres, as today |
| Phase 2 | A Google Play account, $25 once |
| Before any store | A few hours with a lawyer who knows games |

## Risks

| Risk | Likely | Hurts | Plan |
|---|---|---|---|
| The rewrite takes over and players get nothing new | High | High | Today's site improves first. The rewrite starts only if groups come back |
| Nobody online when people arrive | High | High | CPUs, crews and game nights. No stranger queue at first |
| Moving around with a remote feels bad in the web build | Medium | High | One focus system, tested on a real Samsung TV before anything else |
| TV versions eat all the time | Medium | High | Only two builds. TVs wait until phones and web keep people coming back |
| Nuno is removed from a store | Medium | High | Rename and restyle first |
| Chat abuse, or children's privacy rules | Medium | High | Quick chat by default, no public rooms at launch, legal advice |
| Cheap TVs are too slow | Medium | Medium | Phase 0 tests, lighter graphics, a flat fallback |
| An update breaks games in progress | Medium | Medium | New code must finish old games, and a test checks it |
| Few sessions reach five hours with three games | High | Medium | A quick game in Phase 3, more in Phase 5, a score for the night |
| Guests lose progress | Medium | Low | Say so clearly, and offer an account at the right moment |
| Tied to Cloudflare | Low | Medium | Room logic behind a thin layer, rules independent |

## What we're deliberately not doing

Apple TV, Roku, voice chat, tournaments, stranger matchmaking, public rooms, betting, an open game store, several database regions, and our own 3D engine. Each can come later without undoing this design.

## How it stays future-proof

Not by predicting, but by keeping the expensive parts replaceable:

| If this changes | We replace | We keep |
|---|---|---|
| A new kind of screen | At most one new build | Rules, rooms, controls |
| Cloudflare no longer suits | The thin room layer | Rules, apps |
| A better app framework | Screens | Rules, rooms, data |
| A game needs a heavy engine | Nothing. It's a web game or its own app | Everything |
| Sign-in provider | Identity records | Players and their history |

## Decisions to record

This repository keeps a record for each binding technical decision. Once you approve the plan, these get written, and some replace older ones:

| New record | Replaces or changes |
|---|---|
| Two builds from React Native | The web-only assumption |
| Room server on Cloudflare | Most of ADR-0001 (Pusher and Postgres for live play) |
| Players, guests and sign-in | Kinde as the only way in |
| Rooms and crews | Parts of ADR-0004 (lobbies, Ready) |
| Game contract, version 2 | ADR-0005 |
| Web-game kit | Extends ADR-0006 (3D boards) |

## What the reviews changed

After the first draft, two independent reviewers were asked to find fault with it: one on the architecture, one on the product and business. They raised 36 points. We checked the important ones against our code and outside sources before acting.

| The draft said | The review found | Now |
|---|---|---|
| Remove Ready from today's site. It's a small change | Nuno has no turn clock, so one closed tab would freeze a table for good | The clock comes first, in a five-step order |
| Guests arrive with the new app | Your biggest complaint would stay until late in the project | Guest play goes into today's site in Phase 0 |
| Prove demand after building the new app | That's two large phases too late | Three real groups decide before the rewrite starts |
| A dropped player becomes a CPU after 60 seconds | Our games would let that CPU spend the player's money | A cautious "away" state |
| React Native handles TV remotes | Not in the web build, which Samsung uses | Our own focus system, tested first |
| The newest Fire TVs need a third build | They can run the web build | Two builds instead of three |
| Running games keep their version after a release | Cloudflare moves rooms to new code within minutes | New code must be able to finish old games |
| Groups will come back each week | Nothing in the design kept a group together | Crews, with a permanent link and a next date |
| Rivals make people sign up to join | Netflix and Jackbox let guests join freely | Our edge is *hosting* without an account or payment |
| 3 to 5 people online at busy times | A game night gathers far more | 10 to 17, and 31 groups instead of 18 |
| Eleven code packages and a result queue | Too much for 50 players | Five packages and no queue |

**Suggestions we didn't take:** a schedule in weeks, because nobody has said who will build this. And dropping the change of sign-in provider, because TV sign-in by code is worth having, though guest play no longer waits for it.

**Still unproven,** and the reason Phase 0 exists: remote control in the web build on Samsung, 3D speed on cheap TVs, controllers on Samsung, and direct updates on Fire TV.
