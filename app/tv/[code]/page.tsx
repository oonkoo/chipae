import type { Metadata } from "next";
import QRCode from "qrcode";
import { db } from "@/lib/db";
import { getGame } from "@/lib/game/catalog";
import { getGameModule } from "@/lib/game/registry";
import { decorateStandings } from "@/lib/game/session";
import { getRenderableGameSession, lobbyInclude, nextGameOf } from "@/lib/lobbies";
import { siteOrigin } from "@/lib/origin";
import { isAway, isHere, isPerson } from "@/lib/presence-rules";
import { TvScreen } from "./tv-screen";

export const metadata: Metadata = { title: "The big table" };

/**
 * A table on a shared screen (ADR-0007). Anyone with the code can open it, the
 * same people who could sit down with it, so it only ever shows what a
 * bystander could see: `viewFor(state, null)`, which the game contract test
 * holds every game to.
 */
export default async function TvTablePage({ params }: { params: Promise<{ code: string }> }) {
  const { code: rawCode } = await params;
  const code = decodeURIComponent(rawCode).toUpperCase();
  const lobby = await db.lobby.findUnique({ where: { code }, include: lobbyInclude });
  if (!lobby || lobby.status === "CLOSED") return <TvScreen table={null} />;

  const joinUrl = `${await siteOrigin()}/join/${code}`;
  const [qr, session] = await Promise.all([
    QRCode.toString(joinUrl, { type: "svg", margin: 1, errorCorrectionLevel: "M" }),
    getRenderableGameSession(lobby.id),
  ]);
  const gameModule = session ? getGameModule(session.gameType) : null;
  const state = session && gameModule ? gameModule.parseState(session.state) : null;
  // A request-time page: "now" is when this was asked for.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();

  return (
    <TvScreen
      table={{
        lobbyId: lobby.id,
        name: lobby.name,
        code,
        qrSvg: qr,
        hostId: lobby.hostId,
        people: lobby.members.filter(isPerson).map((m) => ({
          id: m.id,
          seat: m.seat,
          name: m.user?.displayName || `@${m.user?.username}`,
          avatarId: m.user?.avatarId ?? "chip-gold",
          here: isHere(m, now),
        })),
        next: nextGameOf(lobby),
        game:
          session && gameModule && state
            ? {
                sessionId: session.id,
                gameType: session.gameType,
                name: getGame(session.gameType)?.name ?? session.gameType,
                view: gameModule.viewFor(state, null),
                finished: gameModule.winnerId(state) !== null,
                standings: decorateStandings(gameModule.standings(state), lobby.members).map(
                  (s) => ({
                    id: s.memberId,
                    name: s.name,
                    seat: s.seat,
                    avatarId: s.avatarId,
                    detail: s.detail,
                  })
                ),
                members: lobby.members.map((m) => ({
                  id: m.id,
                  userId: m.userId,
                  isBot: m.isBot,
                  botName: m.botName,
                  username: m.user?.username ?? null,
                  displayName: m.user?.displayName ?? null,
                  avatarId: m.user?.avatarId ?? null,
                  seat: m.seat,
                  away: isAway(m, now),
                })),
              }
            : null,
      }}
    />
  );
}
