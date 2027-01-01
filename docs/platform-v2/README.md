# Chipae everywhere: the platform plan

**Status:** Approved to start, 1 January 2027. Phase 0 is built on today's site (ADR-0007); real groups and the device tests come next. Nothing after Phase 0 is built yet.
**PDF:** [chipae-platform-plan.pdf](chipae-platform-plan.pdf) holds all of these documents in one file.

## The plan in one page

**Move to React Native, with one change to the idea.** React Native suits Android phones, Google TV and most Fire TVs. It doesn't run on Samsung TVs, which only accept web-style apps. So we write **one React Native codebase and build it twice**: once as an Android app, once as a web app. The web build covers browsers, the installable PWA, Samsung TVs and the newest Fire TVs.

**Keep the game rules, rebuild the screens.** About 4,100 lines of tested game logic stay. The screens, sign-in and live connection get rebuilt.

**Play first, sign up later.** A guest gets a name and a seat with one tap, and plays with anyone. Creating an account later keeps everything they earned.

**Delete the Ready button.** Being in the room means you're ready. The host picks a game, CPUs fill the empty seats, and it starts after a short countdown.

**Build for the group, not just the game.** A crew keeps one link for ever, a running score and the next date. That's what brings 50 people back each week.

**Make the TV the table and phones the hands.** A TV shows the shared board and a QR code. Phones scan it and join in the browser, with nothing to install. A TV can also be played alone with its remote.

**Load heavy and outside games as web pages.** They run in a walled-off page inside the app. Boom Heist becomes the first, so we prove this with our own game.

**Test the idea on today's site first.** Guest play, no Ready button and a simple TV table can all be tried there, before the rewrite begins.

| | Today | Planned |
|---|---|---|
| To play your first game | Sign up, pick a username, create a lobby, add CPUs, start | Tap **Play** |
| To join a friend | Sign up, pick a username, take a seat, tap Ready | Open the link, tap **Sit down** |
| To play again | Everyone taps Ready, host starts again | Starts by itself unless you step out |
| Runs on | Browsers | Android, Google TV, Fire TV, Samsung TV, browsers and PWA. iPhone app later |
| Who keeps the game moving | A player's browser | The server |

## What needs your decision

| # | Question | My recommendation |
|---|---|---|
| 1 | Approve React Native with a web build? | Yes, once the Phase 0 tests pass |
| 2 | Improve today's site first, before the rewrite? | Yes. It fixes your biggest complaints soonest and shows whether groups come back |
| 3 | TV apps come after phone and web. Is that all right? | Yes. Until then, a laptop connected to a TV can show the table |
| 4 | Support Samsung TVs from 2022 onwards? | Yes. Outside the US you need a partner deal with Samsung, so ask now |
| 5 | Move live play to Cloudflare? | Yes. It fixes stalled turns and starts at $5 a month |
| 6 | Change sign-in from Kinde to Better Auth? | Yes, in Phase 1. Guest play doesn't depend on it |
| 7 | Rename and restyle Nuno before any app store? | Yes. It is too close to UNO to risk removal |
| 8 | When to charge? | Not until 50 people have played every week for 8 weeks |
| 9 | Which languages come after English? | Yours to choose. The app will be ready for them from the start |

## The documents

1. [Product and player experience](01-product-and-ux.md): who it's for, guest play, joining, starting, chat, controls
2. [System architecture](02-system-architecture.md): apps, servers, live play, data, security, cost
3. [Games on every screen](03-games-and-input.md): moving the three games, controls, TV, heavy and third-party games
4. [Market and money](04-market-and-business.md): competitors, how they earn, reaching 50 weekly players
5. [Roadmap, risks and review](05-roadmap-risks-review.md): phases with pass/fail gates, risks, what the reviews changed

## How sure we are

Facts marked with a link come from that source, read on 1 January 2027 through search results rather than the full page. Anything marked **assumption** is our estimate. Anything marked **test first** is unproven and has a Phase 0 test.
