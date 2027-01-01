// Who may type at a table (ADR-0007). Pure, and shared by both chats and the
// screens that show them.

/**
 * Guests chat freely at private tables, where somebody gave them the link.
 * Public tables are open to strangers, so typing there takes an account —
 * something that can be reported, and that costs more than a tap to replace.
 */
export function mayChat(
  user: { isGuest: boolean },
  lobby: { visibility: "PUBLIC" | "PRIVATE" }
): boolean {
  return !user.isGuest || lobby.visibility === "PRIVATE";
}

export const GUEST_CHAT_ERROR = "Save your progress to chat at public tables";
