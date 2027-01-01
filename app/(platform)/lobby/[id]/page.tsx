import { redirect } from "next/navigation";
import { getOnboardedUser } from "@/lib/user";
import {
  getLatestGameSession,
  getLobbyWithMembers,
  listLobbyGameHistory,
  listLobbyMessages,
  nextGameOf,
} from "@/lib/lobbies";
import { mayChat } from "@/lib/chat-rules";
import { isHere } from "@/lib/presence-rules";
import { canChoose } from "@/lib/roster-rules";
import { getGameModule } from "@/lib/game/registry";
import { getGame } from "@/lib/game/catalog";
import { listFriends } from "@/lib/friends";
import { LobbyRoom, type LobbyView } from "./lobby-room";

export const metadata = { title: "Lobby" };

export default async function LobbyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getOnboardedUser();
  const { id } = await params;

  const lobby = await getLobbyWithMembers(id);
  if (!lobby || lobby.status === "CLOSED") {
    redirect("/dashboard");
  }

  const isMember = lobby.members.some((m) => m.userId === user.id);
  if (!isMember) {
    // Walk-ins go through the join door (public) or bounce (private).
    redirect(
      lobby.visibility === "PUBLIC" ? `/join/${lobby.code}` : "/dashboard"
    );
  }

  const [friends, messages, session, history] = await Promise.all([
    listFriends(user.id),
    listLobbyMessages(lobby.id),
    getLatestGameSession(lobby.id),
    listLobbyGameHistory(lobby.id),
  ]);
  // Full game state stays server-side. The room only needs to know whether
  // a game is live and how the last one finished — the standings the game's
  // module reports (ADR-0005), never its state.
  const gameModule = session ? getGameModule(session.gameType) : null;
  const gameState =
    session && gameModule ? gameModule.parseState(session.state) : null;
  const myMemberId =
    lobby.members.find((m) => m.userId === user.id)?.id ?? null;
  const standings =
    gameModule && gameState ? gameModule.standings(gameState) : null;
  const stillIn = new Set(
    standings?.filter((s) => !s.eliminated).map((s) => s.memberId)
  );
  const game =
    session && standings
      ? {
          active: session.endedAt === null,
          standings,
          youPlaying: myMemberId !== null && stillIn.has(myMemberId),
          cpuSeatFree: lobby.members.some((m) => m.isBot && stillIn.has(m.id)),
        }
      : null;
  // A request-time page: "now" is when this was asked for.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const seatedIds = new Set(
    lobby.members.map((m) => m.userId).filter(Boolean)
  );

  const view: LobbyView = {
    id: lobby.id,
    code: lobby.code,
    name: lobby.name,
    hostId: lobby.hostId,
    visibility: lobby.visibility,
    status: lobby.status,
    maxPlayers: lobby.maxPlayers,
    cpuFill: lobby.cpuFill,
    gameType: lobby.gameType,
    members: lobby.members.map((m) => ({
      id: m.id,
      userId: m.userId,
      isBot: m.isBot,
      botName: m.botName,
      seat: m.seat,
      here: isHere(m, now),
      sitOut: m.sitOut,
      username: m.user?.username ?? null,
      displayName: m.user?.displayName ?? null,
      avatarId: m.user?.avatarId ?? null,
    })),
  };

  return (
    <LobbyRoom
      lobby={view}
      viewerId={user.id}
      canChoose={canChoose(lobby, user.id, now)}
      mayChat={mayChat(user, lobby)}
      next={nextGameOf(lobby)}
      initialMessages={messages}
      game={game}
      history={history.map((h) => ({
        id: h.id,
        gameName: getGame(h.gameType)?.name ?? h.gameType,
        gameLogo: getGame(h.gameType)?.logo ?? null,
        winnerName: h.winner.name,
        winnerAvatarId: h.winner.avatarId,
        playedAt: h.createdAt.toISOString(),
        players: h.players.map((p) => ({
          name: p.name,
          avatarId: p.avatarId,
          isBot: p.isBot,
        })),
      }))}
      invitableFriends={friends
        .filter((f) => !seatedIds.has(f.id))
        .map((f) => ({
          id: f.id,
          username: f.username!,
          displayName: f.displayName,
          avatarId: f.avatarId,
        }))}
    />
  );
}
