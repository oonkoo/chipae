"use client";

import { useState } from "react";
import { RiCheckLine, RiLink, RiTv2Line } from "@remixicon/react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

/**
 * Hand out the link. Phones get their own share sheet; anything else copies.
 * Whoever opens it is one tap from a seat, with nothing to sign up for.
 */
export function ShareLinkButton({
  code,
  children = "Copy invite link",
  ...button
}: { code: string } & React.ComponentProps<typeof Button>) {
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = `${window.location.origin}/join/${code}`;
    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    try {
      if (isTouch && navigator.share) {
        await navigator.share({ title: "Chipae", text: "Come and play", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Share sheet closed, or no clipboard access. The code is on screen.
    }
  }

  return (
    <Button {...button} onClick={() => void share()}>
      {copied ? <RiCheckLine data-icon="inline-start" /> : <RiLink data-icon="inline-start" />}
      {copied ? "Link copied" : children}
    </Button>
  );
}

/** How to put this table on the big screen. */
export function ShowOnTv({ code, ...button }: { code: string } & React.ComponentProps<typeof Button>) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button {...button}>
            <RiTv2Line data-icon="inline-start" />
            Show on a TV
          </Button>
        }
      />
      <PopoverContent className="w-72 p-4 text-sm">
        <p className="text-foreground">
          On the TV, or a laptop plugged into it, open this page:
        </p>
        <p className="my-2 rounded-lg bg-muted px-3 py-2 font-mono text-xs break-all" suppressHydrationWarning>
          {typeof window === "undefined" ? "" : window.location.host}/tv/{code}
        </p>
        <p className="text-xs text-muted-foreground">
          It shows the table and never anyone&apos;s hand. Play from your phones.
        </p>
      </PopoverContent>
    </Popover>
  );
}
