import { NUNO_CONFIG } from "@/lib/game/data/nuno";
import { EMPIRE_WARS_CONFIG } from "@/lib/game/data/empire-wars";
import { BOOM_HEIST_CONFIG } from "@/lib/game/data/boom-heist";

// The platform's game shelf. Every surface that lists or starts games
// (sidebar, home page, start action) reads this — adding a game means
// adding an entry here plus its rules module (ADR-0004).
//
// Content convention: each game ships two assets under public/games/<id>/ —
// a square `logo` (sidebar + small chrome; 512×512 PNG, transparent bg)
// and a wide `cover` (card backgrounds; 1280×800 = 16:10, matches the
// aspect-[16/10] cards). A missing cover degrades to the plain card color.
export type GameDefinition = {
  /** Stored as Lobby.gameType / GameSession.gameType. */
  id: string;
  name: string;
  tagline: string;
  /** Square mark for the sidebar and small chrome. */
  logo: string | null;
  /** Wide art used as the card background. */
  cover: string | null;
  minPlayers: number;
  maxPlayers: number;
  /** CPUs top the table up to this many when people don't fill it. */
  cpuFill: number;
  /**
   * Short games repeat by themselves. After a long one the table is offered a
   * short one instead, and everyone gets longer to step out (ADR-0007).
   */
  length: "short" | "long";
  available: boolean;
};

export const GAME_CATALOG: GameDefinition[] = [
  {
    id: NUNO_CONFIG.gameType,
    name: "Nuno",
    tagline: "Match colors, shed cards, yell Nuno!",
    logo: "/games/nuno/nuno_logo.png",
    // Drop the art at this path (1280×800) and it appears everywhere.
    cover: "/games/nuno/cover.png",
    minPlayers: NUNO_CONFIG.minPlayers,
    maxPlayers: NUNO_CONFIG.maxPlayers,
    cpuFill: 4,
    length: "short",
    available: true,
  },
  {
    id: EMPIRE_WARS_CONFIG.gameType,
    name: "Empire Wars",
    tagline: "Build an empire. Collect the tribute.",
    logo: "/games/empire-wars/empirewars_logo.png",
    cover: "/games/empire-wars/cover.png",
    minPlayers: EMPIRE_WARS_CONFIG.minPlayers,
    maxPlayers: EMPIRE_WARS_CONFIG.maxPlayers,
    cpuFill: 4,
    length: "long",
    available: true,
  },
  {
    id: BOOM_HEIST_CONFIG.gameType,
    name: "Boom Heist",
    tagline: "Crack the vault. Grab the loot. Run.",
    logo: "/games/boom-heist/boomheist_logo.png",
    cover: "/games/boom-heist/cover.png",
    minPlayers: BOOM_HEIST_CONFIG.minPlayers,
    maxPlayers: BOOM_HEIST_CONFIG.maxPlayers,
    cpuFill: 4,
    length: "short",
    available: true,
  },
];

export function getGame(id: string): GameDefinition | null {
  return GAME_CATALOG.find((g) => g.id === id) ?? null;
}

export function availableGames(): GameDefinition[] {
  return GAME_CATALOG.filter((g) => g.available);
}

/** What **Play** opens for somebody who hasn't played anything yet. */
export const FIRST_GAME_ID = NUNO_CONFIG.gameType;

/** What a table plays next if nobody chooses, or null if nothing fits. */
export function nextGameAfter(gameType: string): GameDefinition | null {
  const played = getGame(gameType);
  if (played?.available && played.length === "short") return played;
  return availableGames().find((g) => g.length === "short") ?? null;
}
