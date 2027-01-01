# 3. Games on every screen

## Two ways to build a game

```mermaid
flowchart TB
  RULES[Game rules,<br/>on the room server]
  subgraph app["Chipae app"]
    direction TB
    SHELL[Seats, chat, timer, results]
    INPUT[Controls: one set of actions]
    N[Native game:<br/>React Native screens]
    W[Web game:<br/>a walled-off page]
  end
  RULES <--> SHELL
  SHELL --> N
  SHELL --> W
  INPUT --> N
  INPUT --> W
  classDef a fill:#e7ecff,stroke:#4257c9,color:#131b4d
  classDef b fill:#d8f3ec,stroke:#15806f,color:#06302a
  class SHELL,INPUT a
  class N,W,RULES b
```

| | Native game | Web game |
|---|---|---|
| Best for | Cards, boards, menus | 3D, heavy, or made by others |
| Loads | With the app | When opened |
| Needs | React Native | Any web technology |
| Our games | Nuno, Empire Wars | Boom Heist |

Either way, Chipae provides the seats, chat, timer, results and reconnecting. A game only draws the board and says what the player did.

## Moving our three games

| Game | Game logic to keep | Screens to rebuild | How |
|---|---|---|---|
| **Nuno** | 729 lines | 1,319 lines | Native. First, because its screens are the simplest |
| **Empire Wars** | 2,624 lines | 3,393 lines | Native. The largest job, and needs a new TV layout |
| **Boom Heist** | 738 lines | 958 lines | Web game. The 3D scene is kept |

The logic imports nothing from React or Next.js, and about 2,500 lines of game tests come with it. It isn't quite "untouched":

| Change | Why |
|---|---|
| Nuno gets a turn clock | It has none, so one absent person stops the table |
| Every game says when to wake it | So the server, not a player's browser, plays CPUs and ends turns |
| Every game can be told "who is here has changed" | So a table stops waiting for someone who left |
| Saved games carry a rules version | So old games can still be read after an update |
| Two small compatibility fixes | One copying command and one colour format don't exist on 2022 Samsung TVs. The second would turn every Boom Heist character black |

### Nuno
Phones hold your cards. The TV shows the pile, the colour, whose turn it is and how many cards everyone has. When playing alone on a TV, your hand sits along the bottom.

**Rename and restyle it before any app store.** The name, the last-card call and the coloured cards with a tilted oval are all close to UNO. Rules themselves [aren't covered by copyright](https://www.copyright.gov/register/tx-games.html), but names and artwork are a different matter, and a popular UNO copy on Roblox [was removed, reportedly over legal issues](https://progameguides.com/roblox/popular-party-experience-unofficial-has-been-removed-from-the-roblox-platform-due-to-legal-issues/). Giving each colour its own shape helps with this, and helps people who can't tell the colours apart.

Empire Wars is further from Monopoly because of its theme. Have a lawyer look at both.

### Empire Wars
The board has 32 tiles around the edge. That's a lot for a small phone, and hard to read across a room. On TV, show the whole board with one large card for the current tile. On phones, show your cities, your money and the decision in front of you.

It also needs a **quick match of about 10 minutes**. Today's smallest target ends a four-player match after about 21 rounds instead of 28, which isn't enough, so this is a balance job with its tests re-measured.

### Boom Heist
It already plans in secret and plays at once, which suits phones with a TV: plan on your phone, watch the blast on the big screen.

**It must get lighter for TV.** By our count it draws about 760 objects a frame, because shadows draw most things twice. Amazon [advises under 500](https://developer.amazon.com/docs/vega/0.24/webview-webgl-best-practices). Drawing the floor as a few objects instead of 121, and dropping live shadows on TV, brings it to roughly 330. The newest Fire TVs support [WebGL 2](https://developer.amazon.com/docs/vega/0.24/webview-webgl-best-practices), which the 3D library needs. Samsung lists WebGL for every year since 2016 but doesn't say which version, so **test first**.

## One set of controls

Games never hear "the A button" or "a swipe". They hear **actions**: move, confirm, back, main. The controls layer translates.

| Action | Touch | Mouse | Keyboard | TV remote | Controller |
|---|---|---|---|---|---|
| **Choose** | Tap | Click | Arrows, `WASD` | Direction pad | Direction pad |
| **Confirm** | Tap again or button | Click | `Enter` | OK | A / cross |
| **Back** | Back gesture | Button | `Backspace` | Back | B / circle |
| **Main action** | Swipe up or button | Drag or button | `Space` | Move to the button, OK | Move to the button, A |

Everything a game needs, for each of ours:

| Game | To do this | Touch | Remote, keyboard or controller |
|---|---|---|---|
| **Nuno** | Play a card | Swipe it up, or tap it twice | Left and right to choose, OK |
| | Draw, or pass | Button | Down to the buttons, OK |
| | Choose a colour | Tap one of four | Direction of that colour, OK |
| | Call your last card | Button, lit when it's time | Selected for you when it's time, OK |
| **Empire Wars** | Roll, buy, end turn | The large button | OK |
| | Build, sell, trade | Tap a city | Down to your cities, OK |
| | Bid in an auction | Bid buttons | Left and right, OK |
| **Boom Heist** | Plan steps | Swipe or tap tiles | One press for each step |
| | Undo a step | Tap the last step | Back |
| | Leave a bomb, go | Buttons | OK opens the choice |

**The golden rule: every game can be finished with four arrows, OK and Back.** That one rule covers remotes, controllers, keyboards and accessible switches. Touch and mouse are shortcuts on top. A test checks it for every game.

- The screen shows hints for whatever was used last, and switches as soon as you pick up something else.
- Cards sit clear of the bottom edge of the phone, where Android's own swipe lives.
- Version one of controller support uses the direction pad, A and B. Sticks and extra buttons vary too much between TVs.
- We couldn't confirm that Samsung passes controllers through to apps like ours. **Test first.** Phones and the remote cover it if not.

## Playing on a TV

```mermaid
sequenceDiagram
  participant TV
  participant S as Chipae
  participant A as Phone A
  participant B as Phone B
  TV->>S: Open a table
  S-->>TV: Code and QR
  A->>S: Scan, tap Sit down
  S-->>A: Seat 1, and hosting
  S-->>TV: Seat 1 has joined
  B->>S: Scan, tap Sit down
  S-->>B: Seat 2
  A->>S: Pick Nuno
  S-->>TV: Public table
  S-->>A: Your hand
  S-->>B: Your hand
```

**What works on one TV:**

| | TV with phones | One person, one remote | Two people sharing the TV, no phones |
|---|---|---|---|
| **Nuno** | Yes | Yes | No. You'd see each other's cards |
| **Empire Wars** | Yes | Yes | Yes, passing the remote or with two controllers |
| **Boom Heist** | Yes | Yes | No. You'd see each other's plan |

- **Friends elsewhere join the same room** from their own screens.
- **Nobody installs anything.** The code opens the web app. If Chipae is installed, the link opens it instead.
- **Children without phones** can share Empire Wars, or hold a spare tablet. An open-hands game for the whole family is a good candidate for a new short game.
- **Signing in on a TV** shows a code to approve on your phone. Nobody types a password with a remote.

**TV design limits:** text at least 24 px on a 1080p screen, nothing within 5% of the edges, and a selection ring that can be seen across a room.

**Before the TV apps exist,** the same table opens in a browser. Any laptop connected to a TV can show it.

## Which TVs, in what order

| Platform | Order | Why |
|---|---|---|
| Google TV and Fire OS | First | The same Android build. Google's system had [over 24% of smart TV shipments](https://techinsights.com/ja/node/59348) in late 2024 |
| Samsung, 2022 and newer | Second | The web build. 16.9% of the same shipments |
| Fire TV on Vega OS | Third | The same web build in Vega's web view |
| LG | Later | The same web build again. 11.8% of shipments |

**Samsung has a catch.** A normal seller account [can launch only in the United States](https://developer.samsung.com/tv-seller-office/guides/membership/becoming-seller-office-member.html). Other countries need a partner agreement, which is outside our control. Ask early.

## Heavy games and games from others

A web game is a small package: a description, a page and its art. It talks to Chipae only through the web-game kit.

**It can:** learn the seats and display names, send moves, receive updates, hear the controls, and play sound.

**It can't:** see accounts, emails, chat or friends; open other sites; or take payments. It knows each player by an ID that is different in every game.

| | Who runs the rules | Can it award XP? | When |
|---|---|---|---|
| **Our games** | Our room server | Yes | Phase 3 |
| **Partner games** | Their server, with signed results | Yes, with a limit | Phase 6 |

**Games too heavy for a page inside the app** become their own app, or open in the full browser. Chipae passes over a short-lived ticket, so players land in the same room with the same friends, and return to it afterwards.

**Google's rules allow this, with a condition.** Web code running inside an app [is permitted](https://support.google.com/googleplay/android-developer/answer/16559646?hl=en), but it mustn't break other Play rules, and giving untrusted pages access to the app's own features is a listed violation. So partner games are reviewed by us, hosted by us, and reach nothing beyond the kit. An open store where anyone can upload is not part of this plan.
