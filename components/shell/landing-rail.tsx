import {
  RiChat3Line,
  RiEyeOffLine,
  RiUserAddLine,
  type RemixiconComponentType,
} from "@remixicon/react";
import { JoinByCode } from "@/components/table/join-by-code";
import { PlayButton } from "@/components/table/play-button";

/**
 * The crew layer — live, and mentioned nowhere else on the page. The
 * disappearing chat is a real promise, not copy: lobby messages are deleted
 * when the lobby closes and a game's chat dies with the game.
 */
const CREW: { icon: RemixiconComponentType; text: React.ReactNode }[] = [
  {
    icon: RiUserAddLine,
    text: (
      <>
        Friends by <span className="text-foreground">username</span>
      </>
    ),
  },
  { icon: RiChat3Line, text: <>Chat at the table</> },
  {
    icon: RiEyeOffLine,
    text: (
      <>
        <span className="text-foreground">Vanishes</span> when the lobby closes
      </>
    ),
  },
];

function Heading({ children }: { children: React.ReactNode }) {
  return <h2 className="font-heading text-sm text-foreground">{children}</h2>;
}

/**
 * Right rail of the signed-out landing page — same width as the left rail, so
 * the shell reads symmetrical.
 *
 * The centre column already sells the table (seats, live counts, Nuno, how it
 * works), so this rail carries none of that. It covers the arrival the page has
 * nothing for — someone a friend just sent a code to — names the crew layer the
 * page only alludes to, and keeps Play on screen after the hero scrolls away.
 *
 * Both actions are secondary variants: the gold chip is spent in the hero, one
 * per view (design/art-direction.md).
 */
export function LandingRail() {
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-5 overflow-y-auto border-l border-border bg-card/40 p-4 xl:flex">
      <section className="flex flex-col gap-2.5">
        <Heading>Got a code?</Heading>
        <p className="text-xs leading-relaxed text-muted-foreground">
          It drops you straight at their table. No account needed.
        </p>
        <JoinByCode />
      </section>

      <section className="flex flex-col gap-2.5 border-t border-border/60 pt-5">
        <Heading>Bring your people</Heading>
        <ul className="flex flex-col gap-2">
          {CREW.map((row, i) => {
            const Icon = row.icon;
            return (
              <li
                key={i}
                className="flex items-center gap-2 text-xs text-muted-foreground"
              >
                <Icon className="size-4 shrink-0 text-primary/70" />
                <span>{row.text}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="flex flex-col gap-2.5 border-t border-border/60 pt-5">
        <Heading>Your seat&apos;s still open.</Heading>
        <PlayButton variant="secondary" size="sm" />
      </section>
    </aside>
  );
}
