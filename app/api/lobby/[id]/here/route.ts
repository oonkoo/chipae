import { NextResponse } from "next/server";
import { markHere } from "@/lib/presence";
import { getOptionalUser } from "@/lib/user";

/**
 * "I'm still at this table" (ADR-0007). A route handler rather than a server
 * action on purpose: actions queue one at a time per page, and a heartbeat must
 * never hold up somebody's move.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getOptionalUser();
  if (!user) return NextResponse.json({ error: "Nobody we know" }, { status: 401 });
  const { id } = await params;
  const result = await markHere(id, user.id, { touched: false });
  return NextResponse.json(result, { status: result.seated ? 200 : 403 });
}
