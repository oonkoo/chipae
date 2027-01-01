-- ADR-0007: guests, presence and the room loop.
-- Everything here is additive or loosens a constraint, so the version of the
-- app that is already running keeps working while this is applied. Apply it
-- BEFORE deploying the code that needs it.

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "kindeId" DROP NOT NULL,
ALTER COLUMN "email" DROP NOT NULL,
ADD COLUMN     "isGuest" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "guestTokenHash" TEXT,
ADD COLUMN     "gamesPlayed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastGameType" TEXT;

-- AlterTable
ALTER TABLE "Lobby" ADD COLUMN     "nextGameType" TEXT,
ADD COLUMN     "startsAt" TIMESTAMP(3),
ADD COLUMN     "cpuFill" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "LobbyMember" ADD COLUMN     "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "missedTurns" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sitOut" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "benched" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "User_guestTokenHash_key" ON "User"("guestTokenHash");
