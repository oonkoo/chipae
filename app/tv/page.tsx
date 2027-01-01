import type { Metadata } from "next";
import { ChipaeLogo } from "@/components/chipae-logo";
import { openTvTable } from "@/lib/actions/play";
import { OpenTableButton } from "./open-table-button";

export const metadata: Metadata = {
  title: "On a TV",
  description: "Turn a TV into the table, and everyone's phone into their hand.",
};

/** The big-screen front door: one button, already focused for a remote. */
export default async function TvPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-10 p-[5vmin] text-center">
      <ChipaeLogo size={320} className="w-[clamp(10rem,18vw,20rem)]" priority />
      <div className="flex flex-col gap-4">
        <h1 className="font-heading text-[clamp(2.25rem,5vw,5rem)] leading-none text-balance text-foreground">
          This screen is the table
        </h1>
        <p className="text-[clamp(1.1rem,2vw,2rem)] text-muted-foreground">
          Everyone plays from their own phone. Nothing to install.
        </p>
      </div>
      <form action={openTvTable}>
        <OpenTableButton />
      </form>
      {error && (
        <p className="text-lg text-destructive">Couldn&apos;t open a table just now. Try again.</p>
      )}
    </main>
  );
}
