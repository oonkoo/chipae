# 1. Product and player experience

## The goal

**50 people playing every week, in sessions from 30 minutes to 5 hours.**

No single Chipae game lasts five hours. Long sessions happen when a group stays together and keeps playing. So the thing to design is **the group, not the game**.

**What we measure:** people who spend at least 30 minutes playing with someone else in a week. Downloads and sign-ups don't count.

### What 50 weekly players really means

If 50 people each play two hours a week, that's 100 hours spread over the 168 hours in a week. **Most of the time nobody is online.** If most of it lands on two three-hour game nights, expect roughly 10 to 17 people at once on those nights (assumption).

This shapes the whole product:

- **Strangers can't be the main way to play yet.** A "find a match" queue would sit empty and make the app feel dead.
- **CPUs fill empty seats.** Nobody waits for a table.
- **Groups come first.** If 40% of members play in any given week, we need about 31 groups of four (assumption).
- **Two fixed game nights a week** put people online together.

## Who it's for

| Player | What they want | What we give them |
|---|---|---|
| **The host** | Get friends playing without explaining anything | One link or QR code, no set-up |
| **The guest** | Join in seconds, no commitment | A seat and a fun name, no form |
| **The regular** | Progress, identity, friends | An account that keeps everything |
| **The living room** | Something for everyone on the sofa | TV as the table, phones as hands |
| **The solo player** | Something good right now | CPUs, and people can join later |

## The problem today

```mermaid
flowchart TB
  subgraph one[" "]
    direction LR
    A[Open site] --> B[Sign up] --> C[Choose a<br/>username] --> D[Go to<br/>lobbies]
  end
  subgraph two[" "]
    direction LR
    E[Create<br/>a lobby] --> F[Add CPUs<br/>or invite] --> G[Everyone<br/>taps Ready] --> H[Host picks<br/>a game] --> I((Playing))
    I -. after every game .-> G
  end
  one --> two
  classDef bad fill:#ffe0d9,stroke:#c8432b,color:#3b0f06
  classDef row fill:none,stroke:none
  class B,C,G bad
  class one,two row
```

The red steps are the ones you described. Invited friends hit them too: the join page asks for a finished profile before it offers a seat.

We found no controlled study of guest play against forced sign-up, so we'll measure it ourselves. The published claims, mostly from vendors, [point towards guest play](https://www.dotcominfoway.com/mobile-app-onboarding-techniques), and Plato, our closest phone rival, [asks for no sign-up, email or phone number](https://apps.apple.com/us/app/1054747306).

## The new journey

```mermaid
flowchart TB
  P["Tap Play"] --> S[Seat with CPUs]
  L["Open a friend's link"] -->|tap Sit down| R[Seat in their room]
  T["Open Chipae on a TV"] -->|phones scan the code| R
  S --> G((Playing))
  R --> G
  G -->|next game<br/>starts itself| G
  G -. later, when it helps .-> N[Save your progress?]
  classDef good fill:#d8f3ec,stroke:#15806f,color:#06302a
  class S,R,G good
```

| Moment | Target |
|---|---|
| First open to first move, alone | 1 tap, under 15 seconds |
| Friend's link to a seat | 1 tap, under 10 seconds |
| TV app open to first phone connected | 1 scan and 1 tap, under 20 seconds |
| One short game ending to the next starting | 0 taps, 10 seconds |

**Why one tap to join, not zero?** Browsers need a tap before they allow sound or full screen, and a link that seats you by itself could pull you out of another room. The button says "Sit down as Sneaky Otter".

![How the main screens could look](diagrams/screens.jpg)

### The first minute, alone

1. **Play** opens the card game, because it's the quickest to understand. After that, Play opens whatever you played last.
2. Three CPUs are already seated. Your playable cards are raised and lit.
3. One line appears at the moment it's useful: "Match the colour or the number. Swipe a card up, or tap it twice."
4. In your first game, forgetting the last-card call costs nothing. The button flashes instead.
5. When it ends: **Play again**, and **Invite a friend to take a CPU's seat**.

Empire Wars and Boom Heist need more help. Each gets a guided first turn and keeps its "?" card.

## Guests

**Nothing is asked before the first game.** The server creates a guest with a friendly name and a colour.

| | Guest | Account |
|---|---|---|
| Play every game, with anyone | Yes | Yes |
| Create and join rooms | Yes | Yes |
| Win, earn XP, see history | Yes, in this browser or app | Yes, on every device |
| Name | Shuffle a friendly name | Choose your own, plus a unique @username |
| Quick chat and reactions | Yes | Yes |
| Typed chat in a private room | Yes, after the age and rules check | Yes, after the same check |
| Friends list, direct invites | Recent players only | Yes |
| Purchases, later | No | Yes |

Guests shuffle names rather than type them, because names appear on a shared TV.

**When we suggest an account.** Only when it solves a problem the player has just met, and always with "Not now":

1. After their third finished game: "Keep your 2 wins if you lose this phone."
2. When they try to add a friend or choose their own name.
3. When they tap **Move my progress to the app**.

At most once a day and three times in total. Never during a game, and never by blocking play.

```mermaid
stateDiagram-v2
  [*] --> Guest: first tap on Play
  Guest --> Guest: plays, wins
  Guest --> Registered: adds Google or email
  Guest --> Deleted: 90 days without a visit
  Registered --> Registered: signs in on more devices
  Registered --> Deleted: deletes account
  note right of Registered
    Same player ID as before,
    so nothing is lost
  end note
```

**What a guest can lose, honestly.** A guest lives in one browser or one app. Opening a link inside WhatsApp, then in Safari, then in the app makes three guests. Safari can also [clear a site's stored data after seven days without a visit](https://webkit.org/tracking-prevention/). We reduce this by keeping the guest in a secure cookie set by our server, and with a one-tap **Move my progress** link from browser to app. An account is the only full fix, and that's the honest reason to offer one.

**If a guest signs in to an account they already have,** the guest's wins and XP move into it, once, and the guest is retired.

## Crews: the group that stays

A room is for tonight. A **crew** is the group that comes back.

- After two games together, anyone can tap **Keep this crew**. One link, which never expires, always leads to that group.
- A crew holds its members, the score across all nights, and the next date.
- Guests can belong to a crew.
- Opening a crew link when nobody is there lets you start playing with CPUs, and tells the others.

This is what brings 50 people back, more than any single game.

## Starting a game without Ready

**Being there is being ready.**

1. The host taps a game. Everyone sees it with a **5-second countdown**, or 15 seconds for a long game.
2. The host can cancel the countdown. A wrong tap costs nothing.
3. Empty seats fill with CPUs, unless the host turns CPUs off.
4. Anyone can tap **Sit this one out**. They watch, and are back in for the next game.

| Game | Seats | CPUs fill up to | Length | If you arrive late |
|---|---|---|---|---|
| **Nuno** | 2 to 6 | 4 | A few minutes | Take a CPU's seat at its next turn |
| **Boom Heist** | 2 to 4 | 4 | Up to about 8 minutes | Take a CPU's seat next turn |
| **Empire Wars** | 2 to 6 | 4 | 15 to 40 minutes (assumption) | Take a CPU's seat at its next turn |

If no CPU seat is free, you watch and are first in line for the next game. **When there are more people than seats, whoever sat out last time plays first.**

### When someone goes quiet or drops out

One set of rules, everywhere:

| What happens | What we do |
|---|---|
| Disconnected before a game starts | Skipped, without holding anyone up |
| Disconnected during a game | Their turn clock runs as normal, then autopilot plays safe moves for them |
| Still connected but not playing | After two missed turns, autopilot takes over, so nobody waits |
| They come back | One touch takes the seat back, until the game ends |
| They leave for good | A CPU takes the seat, and a friend can sit down in it |
| Everyone is away | The room pauses. It never plays on by itself |
| The host is away | Someone can choose the next game. Hosting returns when they do |

Autopilot never spends, trades or bids for someone. Every game therefore needs a turn clock. Nuno has none today and gets one of 30 seconds. A **relaxed timer** setting doubles every clock for anyone who needs longer.

Only the original host can remove people. On a TV table, the first phone to join is the host.

### What plays next

- **After a short game,** the same game starts again in 10 seconds.
- **After a long game,** a short one is suggested and starts in 20 seconds.
- The host can pick something else at any point.

**Settings get out of the way.** Each game opens with its best settings. Empire Wars' voting screen becomes an optional host menu.

## Chat that stays out of the way

- **During a game:** one small button with an unread dot. A new message shows for three seconds beside the sender, never over the board.
- **Quick chat first:** eight reactions and short phrases, one tap. It works with a TV remote.
- **Full chat:** slides in from the side on wide screens, up from the bottom on phones. The board stays visible.
- **On TV:** only reactions appear. Typing happens on phones.
- **Mute** everyone or one person, from the same button.
- **Between games** chat opens wider, because that's when people talk.

Voice is not in this plan. Most groups are in the same room or already on a call.

## Bringing people back, politely

| Message | Who gets it | Limit |
|---|---|---|
| "Your crew is playing now" | Crew members who said yes | Once a night |
| "Game night starts in an hour" | The crew | Only if a date is set |
| "It's your turn" | Players who left mid-game | Once per game |

We ask for permission after someone joins a crew, never on first open. Android and most browsers support this. On iPhone it works only after Chipae is added to the home screen. Guests without notifications can **share the date to WhatsApp or their calendar**.

## Full screen and shortcuts in the browser

Today's site already goes full screen on the first tap of a game. We keep that and add keys:

| Key | Does | Key | Does |
|---|---|---|---|
| `F` | Full screen on or off | `M` | Sound on or off |
| `Enter` | Confirm | `C` or `/` | Open chat |
| Arrows or `WASD` | Move the selection | `1`–`8` | Quick reaction |
| `Backspace` | Back | `?` | Show every shortcut |
| `Space` | The game's main action | `Esc` | Leave full screen, or close |

- `Esc` belongs to the browser while in full screen, so `Backspace` is the dependable "back".
- Shortcuts switch off while someone is typing.
- iPhone browsers don't offer full screen to web pages. There we suggest adding Chipae to the home screen.

## Rules for screens that explain themselves

1. **One obvious action per screen.** It's the biggest thing there, and already selected on TV.
2. **Show it at the moment it's needed.** No tutorial pages before the first game.
3. **Anything can be undone** until it's sent.
4. **Waiting always has a face:** whose turn it is, how long is left, and something to do.
5. **Errors say what to do next.** Lost connections fix themselves and say so.
6. **Never colour alone.** Seats and cards carry a shape as well as a colour. Text can be made larger, and movement reduced.
7. **Every word can be translated.** Text lives in language files from the first build, so a second language is a translation job, not a rebuild.
