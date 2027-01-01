"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

export function OpenTableButton({ children = "Open a table" }: { children?: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      size="xl"
      // A remote's OK button should do the one thing there is to do.
      autoFocus
      disabled={pending}
      className="h-auto px-[3vmin] py-[2vmin] text-[clamp(1.4rem,2.6vw,2.6rem)] focus-visible:ring-[6px]"
    >
      {pending ? "Opening…" : children}
    </Button>
  );
}
