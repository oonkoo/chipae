// Pure lobby rules — no database, unit-testable.

// Max matches Nuno's 6-seat table (design/gdd/nuno-core.md).
export const LOBBY_LIMITS = {
  minPlayers: 2,
  maxPlayers: 6,
  /** Every chair there is: CPUs decide how full a game feels, not this. */
  defaultPlayers: 6,
} as const;

/** How long everyone gets to react before a game starts (ADR-0007). */
export const START_DELAY = {
  /** The host picked a short game, or a long one. */
  pickedMs: { short: 5_000, long: 15_000 },
  /** The next game starting itself after one just like it, or after a long one. */
  nextMs: { short: 10_000, long: 20_000 },
} as const;

// Unambiguous alphabet — no O/0/I/1.
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export function randomLobbyCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

/** First open seat number, or null when the table is full. */
export function nextFreeSeat(
  takenSeats: number[],
  maxPlayers: number
): number | null {
  for (let seat = 1; seat <= maxPlayers; seat++) {
    if (!takenSeats.includes(seat)) return seat;
  }
  return null;
}
