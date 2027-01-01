# 2. System architecture

## Is React Native the right move?

**Yes for what you want, with Samsung as the exception.** Here is what each screen can run:

| Screen | Can run React Native? | What we ship |
|---|---|---|
| Android phones and tablets | Yes | **Android build** |
| Google TV and Android TV | [Yes, with its TV version](https://docs.expo.dev/guides/building-for-tv) | **Android build**, TV layout |
| Fire TV on Fire OS | [Yes, it is Android underneath](https://developer.amazon.com/docs/fire-tv/get-started-with-react-native) | **Android build**, TV layout |
| Fire TV on Vega OS, the newest sticks | Yes, but [Android apps don't run there](https://developer.amazon.com/apps-and-games/blogs/2026/10/port-your-tv-app-to-react-native-with-adbt) | **Web build**, in [Vega's web view](https://developer.amazon.com/docs/vega/2.0/develop-your-app-with-webview) |
| Samsung TV, 2022 and newer | **No.** [Teams ship React Native there as a web app](https://dev.to/sundr_dev/react-native-cross-platform-development-one-codebase-for-mobile-tv-and-beyond-30jf) | **Web build**, packaged |
| LG TV | No | The same **web build**, later. Its 2024 and 2025 models run [newer web engines](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine) than our minimum |
| Desktop and mobile browsers | As a web build | **Web build**, as a PWA |
| iPhone, later | Yes | iPhone build from the same code |
| Roku, Apple TV | Roku can't. Apple TV isn't planned | Nothing |

**So there are two builds to maintain, not eight.**

**Is "only three games" a good reason to switch?** It makes switching cheaper now than it will ever be again. These are the stronger reasons:

- **Android phones come first for you.** React Native gives real Android gestures, notifications and store presence, and still produces the web build.
- **The screens need rebuilding for Samsung anyway.** Our styling tool needs [Chrome 111 or newer](https://tailwindcss.com/docs/compatibility). Samsung's 2022, 2023 and 2024 TVs run [Chromium 85, 94 and 108](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html), so today's site can't display properly on them.

**What it costs:** every screen is rewritten, and for a while we look after two apps.

**What it doesn't solve:** moving around with a TV remote. React Native's TV version handles that only on Android and Apple TV, not in the web build. We use one focus system of our own on every screen, built on an existing library such as [react-tv-space-navigation](https://www.github.com/bamlab/react-tv-space-navigation) or [Norigin](https://github.com/NoriginMedia/norigin-spatial-navigation). **Test first.**

### Options compared

| | Keep Next.js, wrap it | **React Native, two builds** | Separate app per platform |
|---|---|---|---|
| Android feel | Fair | Good | Best |
| Google TV and Fire OS | Fair | Good | Best |
| Samsung and browsers | Good, once restyled | Good | Good |
| Screens to rewrite | Most, for older TVs | All, once | All, several times |
| Upkeep for a tiny team | Low | **Medium** | Very high |

The left column is the fallback if the Phase 0 device tests fail.

## The whole system

```mermaid
flowchart TB
  subgraph Screens["Screens: one codebase, two builds"]
    direction TB
    AND["Android build:<br/>phones, Google TV,<br/>Fire OS"]
    WEB["Web build:<br/>browsers, PWA,<br/>Samsung, Vega"]
  end
  subgraph Edge["Cloudflare, close to players"]
    direction TB
    API[API: players,<br/>crews, friends]
    ROOM[Room server:<br/>one per room]
    CDN[Files: app, art,<br/>game pages]
  end
  PG[(Postgres:<br/>permanent records)]
  Screens -->|HTTPS| API
  Screens <-->|live connection| ROOM
  Screens -->|downloads| CDN
  API -->|opens a room| ROOM
  API --> PG
  ROOM -->|finished games| PG
  classDef s fill:#e7ecff,stroke:#4257c9,color:#131b4d
  classDef e fill:#d8f3ec,stroke:#15806f,color:#06302a
  classDef d fill:#fff0cf,stroke:#b07a10,color:#3d2a02
  class AND,WEB s
  class API,ROOM,CDN e
  class PG d
```

**Three ideas hold it together:**

1. **The room server is the referee.** Each room is one small program that holds the live game, checks every move and tells every screen what changed.
2. **Game rules are plain code.** The same rules run in the room server and in tests. They know nothing about React, Cloudflare or databases.
3. **Screens are just views.** Any screen can drop out and come back, because nothing important lives there.

Phones and TVs talk to our server, never directly to each other. A phone on mobile data works with a TV on home Wi-Fi.

## Why replace today's live play

Today a move goes to a Next.js server, into Postgres, out through Pusher as a hint, and every player's page reloads. That was right for starting out. Three limits show now:

- **No clock.** The server can't act by itself, so a player's browser has to nudge CPUs and expired turns. If every tab sleeps, the game stops.
- **Every move reloads the page** for everyone.
- **It is tied to Next.js.** Server actions can't be called by a phone or TV app.

| Option | For | Against |
|---|---|---|
| Keep Vercel and Pusher, add an API | Smallest change | Still no clock, still reloads |
| **Cloudflare Durable Objects** | One program per room, built-in timers, sleeps when idle, no servers to run | Tied to Cloudflare |
| [Colyseus](https://colyseus.io/) on our own server | Made for games, portable | A server to run, watch and scale |

**We choose Durable Objects.** Room logic sits behind a small interface (send, save, set a timer), so moving to Colyseus would mean rewriting that thin layer, not the games. Pusher stays for personal notices such as friend requests until there's a reason to move them.

## A move, step by step

```mermaid
sequenceDiagram
  participant P as Your phone
  participant R as Room server
  participant T as TV and friends
  participant D as Postgres
  P->>R: Move 42: play red 7
  R->>R: Check seat, turn and rules
  alt allowed
    R->>R: Save the new state
    R-->>P: Your view, with your hand
    R-->>T: Their views, without your hand
    R->>R: Set a timer for the next turn
  else not allowed
    R-->>P: No, and why
  end
  Note over R: Timer rings: CPU plays, or time is up
  R->>D: At the end: result, once
```

- **Each viewer gets their own picture.** Our games already build a view per seat, and a public view with no secrets. That public view is exactly what a TV needs, and our tests already cover it.
- **Moves are numbered.** A repeat after a bad connection is ignored, never played twice.
- **Coming back** sends the current picture. There's nothing to replay.
- **Saved before sent.** A move is stored before anyone sees it, so a restart loses nothing.
- **Results arrive once.** The room keeps a finished result until Postgres confirms it, and tries again if not.
- **Phones stay awake** while you hold a seat, and TVs while they show a table. If a phone locks anyway, it reconnects when it wakes.

### People, away people and CPUs

A seat is always in one of three states. This matters because our games treat people and CPUs differently: in Empire Wars a CPU bids with the seat's money, while someone who ran out of time is never made to spend.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Playing
  Playing --> Away: two missed turns,<br/>or disconnected
  Away --> Playing: one touch
  Away --> CPU: leaves, or gives up the seat
  CPU --> Playing: someone sits down
```

| State | Who decides the moves |
|---|---|
| **Playing** | The person, within the turn clock |
| **Away** | Autopilot: safe, simple moves, made without making others wait. It never spends, trades or bids |
| **CPU** | The full computer player |

If everyone is away, the clock stops and the room waits. Whoever holds a seat at the end gets its result.

## How the code is organised

```mermaid
flowchart TB
  client["client<br/>all screens, controls and game boards"]
  server["server<br/>API and rooms"]
  kit["web-game kit<br/>for walled-off games"]
  protocol["protocol<br/>every message, with its version"]
  rules["rules<br/>Nuno, Empire Wars, Boom Heist"]
  client --> protocol
  client --> kit
  server --> protocol
  server --> rules
  client --> rules
  classDef a fill:#e7ecff,stroke:#4257c9,color:#131b4d
  classDef b fill:#d8f3ec,stroke:#15806f,color:#06302a
  class client,server a
  class kit,protocol,rules b
```

**Five packages in one repository.** Arrows show what may use what. `rules` never imports anything about screens or servers. More packages can be split out when something needs them.

| Choice | Pick | Why |
|---|---|---|
| App framework | Expo with Expo Router | One project for Android, TV and the [web build](https://docs.expo.dev/guides/publishing-websites/) |
| TV support | `react-native-tvos` | The maintained TV version. Its release [must match Expo's](https://docs.expo.dev/guides/building-for-tv), so they're upgraded together |
| Oldest browser | Chromium 85 | Samsung 2022. Newer features get a fallback |
| API | Hono on Cloudflare Workers | Small, and portable to other hosts |
| Database | Postgres with Prisma | What we have, and nothing is wrong with it |
| Sign-in | Better Auth | Our data stays in our database, and it supports [signing in on a TV with a code](https://better-auth.com/docs/plugins/device-authorization) |
| Checking messages | Zod | Already used everywhere |

**The PWA needs its own work.** Expo's web build doesn't make the site installable or cached by itself. We add an install prompt, an icon set, and a cache for the app and game files.

## Players and guests

**A guest is our own record, not a sign-in provider's.** The server creates a player and puts a signed token in a secure cookie, or in the phone's protected storage. Guest play therefore doesn't wait for any sign-in change.

**The player ID never changes.** Signing in attaches an identity to it. Better Auth's own guest feature [makes a second user by default](https://better-auth.com/docs/plugins/anonymous), so we don't rely on it.

```mermaid
erDiagram
  PLAYER ||--o{ IDENTITY : "signs in with"
  PLAYER ||--o{ CREW_MEMBER : "belongs"
  CREW ||--|{ CREW_MEMBER : "has"
  CREW ||--o{ GAME_RESULT : "played"
  GAME_RESULT ||--|{ SEAT_RESULT : "has"
  PLAYER |o--o{ SEAT_RESULT : "earned"
  PLAYER ||--o{ FRIENDSHIP : "has"
  PLAYER ||--o{ REPORT : "files"
  PLAYER {
    id id
    enum kind "guest or registered"
    string name
    string username "accounts only"
    int xp
    date lastSeen
  }
  CREW {
    string link "never expires"
    date nextNight
  }
  GAME_RESULT {
    string game
    int rulesVersion
  }
  SEAT_RESULT {
    string shownName "kept as it was"
    int place
  }
```

- **Results keep the name as it was,** so history still reads well after a guest is deleted.
- **Live games stay out of Postgres.** A room keeps its own state and chat, and deletes itself a day after it empties.
- **Crew links last; room codes don't.** The short code on a TV works only while that room is open.

## Updates without breaking games

Phones and TVs will run old versions for weeks, and a game can be in progress when we release.

- **Every connection says its version.** The server supports the current and previous one. Anything older gets a friendly "Update to keep playing".
- **Android updates quickly.** [Expo can send most changes directly](https://docs.expo.dev/eas-update/), without a store review. Changes to native parts still need one.
- **Samsung updates slowly.** Samsung [generally doesn't accept apps that load from a website](https://developer.samsung.com/smarttv/develop/faq/hosted-applications.html), so each update goes through its review.
- **Rooms move to new server code within about five minutes** of a release, [even mid-game](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/). So new code must always be able to read and finish a game saved by the old code. When a rule change makes that impossible, we release at a quiet hour and end those games with an explanation.

## Growing worldwide

```mermaid
flowchart LR
  subgraph EU["Near Europe"]
    R1[Room A]
  end
  subgraph AS["Near South Asia"]
    R2[Room B]
    R3[Room C]
  end
  subgraph US["Near America"]
    R4[Room D]
  end
  R1 & R2 & R3 & R4 -->|only finished games| PG[(One Postgres)]
  classDef e fill:#d8f3ec,stroke:#15806f,color:#06302a
  classDef d fill:#fff0cf,stroke:#b07a10,color:#3d2a02
  class R1,R2,R3,R4 e
  class PG d
```

Each room starts near the person who opened it. Rooms share nothing, so more players means more rooms, not a bigger server. Joining a room doesn't touch Postgres at all.

One Postgres, placed near your first groups, is enough for a long time. It only sees sign-ins, crews and finished games. **We don't build more than this until the numbers ask for it.**

## What live play costs

From [Cloudflare's prices](https://developers.cloudflare.com/durable-objects/platform/pricing/): the paid plan is $5 a month and includes a generous allowance. There is a free plan, but it stops working once a daily limit is reached, which a busy game night could do.

| Weekly players | Hours played a month | Three friends in each room | Everyone alone with CPUs |
|---|---|---|---|
| 50 | 433 | **$5** | **$5** |
| 1,000 | about 8,700 | **about $16** | **about $50** |
| 10,000 | about 87,000 | **about $165** | **about $500** |

Assumptions: two hours a week each, one message every five seconds, and rooms that never sleep. Ours will sleep between moves, so real bills should be lower. Postgres, email, monitoring and the domain are extra.

## Safety and fairness

| Risk | What we do |
|---|---|
| Cheating | The server decides every move. Hidden cards never leave it |
| Guessing room codes | Codes close with the room, and wrong guesses are limited per device and address |
| Fake guests in bulk | Limits per device and address, plus an invisible check on suspicious traffic |
| Rude names | Guests shuffle friendly names. Chosen names pass a filter and can be reported |
| Abuse in chat | Report, block and mute in the app, as [Google Play requires](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en). You or someone you name reads reports within a day |
| Public rooms | None at launch. Crews and links only, which removes most of the risk |
| Children | Typed chat is for ages 13 and up, after a neutral age question. Younger players get quick chat only. US rules [count even a lasting player ID as personal data](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions) for children under 13, so get legal advice before launch |
| Leaving | Delete your account [in the app and on the web](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en), as Google requires |

Everything a phone or TV sends is checked against a strict shape before use.

## Shipping and running it

| Area | Plan |
|---|---|
| **Every change** | Automatic checks: rules tests, the contract test for every game, room tests, then a preview |
| **Room tests** | Drop connections, repeat moves, lock a phone for two minutes, restart mid-game, run out the clock |
| **Devices** | Automated on Android and web. By hand on real TVs before each TV release |
| **Database from Cloudflare** | Through its connection service, [Hyperdrive, which works with Prisma](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/prisma-orm/) |
| **Backups** | Daily, with restore to a point in time. Practise a restore before launch |
| **Watching** | Crashes, refused moves, reconnects and time to first move, per platform. Alerts when rooms fail |
| **Privacy** | A policy page and Google's data form, before the store listing |

### Moving from the old site

1. The new system gets its own tables in the same database. The old site keeps working.
2. Copy accounts across and rehearse it until the counts match. People keep usernames, XP, wins and friends, matched by verified email.
3. On the day, the old site becomes read-only and the address points to the new one.
4. The old site stays ready for two weeks in case we need to go back.
5. People with accounts sign in again once.
