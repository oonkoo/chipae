// Who is really at the table (ADR-0007). Pure: no database, no clock of its
// own. A row in LobbyMember says someone *joined*; it says nothing about
// whether their phone is in their hand.

export const PRESENCE = {
  /** How often an open lobby or game page says "still here". */
  beatMs: 20_000,
  /**
   * How long that's believed. Comfortably over a minute, because browsers
   * slow a background tab's timers to one a minute and that tab is still
   * somebody who's here.
   */
  hereMs: 75_000,
  /** Turns in a row that run out before we stop waiting for someone. */
  missedTurnsAway: 2,
} as const;

export type Attendance = {
  isBot: boolean;
  userId: string | null;
  lastSeenAt: Date;
  missedTurns: number;
};

/** A seat held by a person, here or not. */
export function isPerson(member: Pick<Attendance, "isBot" | "userId">): boolean {
  return !member.isBot && member.userId !== null;
}

/** A person whose page has been open in the last little while. */
export function isHere(member: Attendance, now: number): boolean {
  return isPerson(member) && now - member.lastSeenAt.getTime() <= PRESENCE.hereMs;
}

/**
 * A person nobody should wait for: gone, or here but not playing. Their turns
 * are played for them, carefully, until they touch something.
 */
export function isAway(member: Attendance, now: number): boolean {
  return (
    isPerson(member) &&
    (!isHere(member, now) || member.missedTurns >= PRESENCE.missedTurnsAway)
  );
}
