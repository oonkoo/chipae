import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AvatarChip } from "@/components/avatar-chip";
import { ChipaeLogo } from "@/components/chipae-logo";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { getGame } from "@/lib/game/catalog";
import { isPerson } from "@/lib/presence-rules";
import { getOptionalUser } from "@/lib/user";
import { SitDownButton } from "./sit-down-button";

export const metadata: Metadata = {
  title: "Join the table",
  description: "Somebody saved you a seat. No account needed.",
};

/**
 * Where an invite link lands. Public on purpose: a friend's link has to work
 * for somebody who has never heard of Chipae (ADR-0007).
 *
 * Sitting down is a button press, never a side effect of loading the page —
 * link previews and prefetching must not seat anyone.
 */
export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: rawCode } = await params;
  const code = decodeURIComponent(rawCode).toUpperCase();
  const [user, lobby] = await Promise.all([
    getOptionalUser(),
    db.lobby.findUnique({
      where: { code },
      select: {
        id: true,
        name: true,
        status: true,
        hostId: true,
        maxPlayers: true,
        gameType: true,
        members: {
          orderBy: { seat: "asc" },
          select: {
            id: true,
            seat: true,
            isBot: true,
            userId: true,
            user: { select: { displayName: true, username: true, avatarId: true } },
          },
        },
      },
    }),
  ]);

  const open = lobby && lobby.status !== "CLOSED" ? lobby : null;
  if (user && open?.members.some((m) => m.userId === user.id)) {
    redirect(`/lobby/${open.id}`);
  }

  const people = open?.members.filter(isPerson) ?? [];
  const nameOf = (m: (typeof people)[number]) => m.user?.displayName || `@${m.user?.username}`;
  const host = people.find((m) => m.userId === open?.hostId);
  const game = open?.status === "IN_GAME" && open.gameType ? getGame(open.gameType) : null;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-7 px-6 py-12 text-center">
      <Link href="/">
        <ChipaeLogo size={120} className="w-24" priority />
      </Link>
      {open ? (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="font-heading text-4xl text-balance text-foreground">{open.name}</h1>
            <p className="text-muted-foreground">
              {game
                ? `They're playing ${game.name}. Jump in.`
                : host
                  ? `${nameOf(host)} saved you a seat.`
                  : "Be the first to sit down."}
            </p>
          </div>
          {people.length > 0 && (
            <ul className="flex flex-wrap justify-center gap-4">
              {people.map((m) => (
                <li key={m.id} className="flex w-20 flex-col items-center gap-1.5">
                  <AvatarChip
                    avatarId={m.user?.avatarId ?? "chip-gold"}
                    seat={m.seat}
                    className="size-14"
                  />
                  <span className="w-full truncate text-sm text-foreground">{nameOf(m)}</span>
                </li>
              ))}
            </ul>
          )}
          <SitDownButton
            code={code}
            full={people.length >= open.maxPlayers}
            as={user ? user.displayName || `@${user.username}` : null}
          />
        </>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="font-heading text-3xl text-foreground">That table has closed</h1>
            <p className="text-muted-foreground">
              Everyone left, or the code was mistyped. Ask for a new link, or start a table of
              your own.
            </p>
          </div>
          <Button size="xl" nativeButton={false} render={<Link href="/">Go to Chipae</Link>} />
        </>
      )}
    </main>
  );
}
