// lib/blocking.ts
// The one user-facing block / unblock flow (App Store Guideline 1.2), used
// by every entry point: the ⋯ menu on answer cards (Feed, Heute, Party),
// the player profile's ⋯ menu, the report dialog, and the comment menu.
//
// Enforcement stays server-side (supabase/sql/block_enforcement.sql —
// interactions both ways, notifications, follows; notification_block_
// visibility.sql — notification history). This file only:
//   - asks for confirmation, naming who gets blocked and what it means,
//   - writes/deletes the blocked_users row (users.block / users.unblock),
//   - records the change in a small session store, so every mounted list
//     (Feed, Heute, Party, comments) hides — or shows again — that user's
//     content immediately, without waiting for its next fetch.
import { create } from "zustand";
import { users as usersApi } from "./supabase";
import { showAlert, confirmAlert } from "./alert";
import type { Translations } from "./i18n";

interface BlockSessionState {
  // Blocked / unblocked during this app session. Lists combine this with
  // the blocked ids they fetched themselves (users.getBlockedIds) — see
  // isUserBlocked.
  blockedIds: Set<string>;
  unblockedIds: Set<string>;
  markBlocked: (userId: string) => void;
  markUnblocked: (userId: string) => void;
}

export const useBlockStore = create<BlockSessionState>()((set) => ({
  blockedIds: new Set(),
  unblockedIds: new Set(),
  markBlocked: (userId) =>
    set((s) => {
      const blockedIds = new Set(s.blockedIds).add(userId);
      const unblockedIds = new Set(s.unblockedIds);
      unblockedIds.delete(userId);
      return { blockedIds, unblockedIds };
    }),
  markUnblocked: (userId) =>
    set((s) => {
      const blockedIds = new Set(s.blockedIds);
      blockedIds.delete(userId);
      const unblockedIds = new Set(s.unblockedIds).add(userId);
      return { blockedIds, unblockedIds };
    }),
}));

// Pure: is this author hidden for the viewer? `fetched` = ids the screen
// loaded via users.getBlockedIds (may be stale within a session).
export function isUserBlocked(
  userId: string | null | undefined,
  fetched: Set<string>,
  session: { blockedIds: Set<string>; unblockedIds: Set<string> },
): boolean {
  if (!userId) return false;
  if (session.blockedIds.has(userId)) return true;
  return fetched.has(userId) && !session.unblockedIds.has(userId);
}

// Pure: may the viewer block this author at all? (signed in, an account
// author, not themselves)
export function canBlockUser(viewerId: string | null | undefined, authorId: string | null | undefined): boolean {
  return !!viewerId && !!authorId && viewerId !== authorId;
}

export function confirmAndBlockUser(opts: {
  userId: string;
  username?: string | null;
  t: Translations;
  onBlocked?: (userId: string) => void;
}): void {
  const { userId, t, onBlocked } = opts;
  const name = opts.username ? `@${opts.username}` : t.safety.someUser;
  confirmAlert({
    title: t.safety.blockConfirmTitle(name),
    message: t.safety.blockConfirmMsg,
    confirmLabel: t.safety.blockUserBtn,
    cancelLabel: t.safety.cancelAction,
    destructive: true,
    onConfirm: async () => {
      try {
        await usersApi.block(userId);
        useBlockStore.getState().markBlocked(userId);
        onBlocked?.(userId);
        showAlert("", t.safety.blockedToastNamed(name));
      } catch {
        showAlert("", t.safety.blockFailedMsg);
      }
    },
  });
}

export async function unblockUser(opts: {
  userId: string;
  t: Translations;
  onUnblocked?: (userId: string) => void;
}): Promise<boolean> {
  const { userId, t, onUnblocked } = opts;
  try {
    await usersApi.unblock(userId);
    useBlockStore.getState().markUnblocked(userId);
    onUnblocked?.(userId);
    showAlert("", t.safety.unblockedToast);
    return true;
  } catch {
    showAlert("", t.safety.unblockFailedMsg);
    return false;
  }
}
