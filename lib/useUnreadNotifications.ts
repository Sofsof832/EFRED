// lib/useUnreadNotifications.ts
// Boolean-only "does this player have any unread notification" — the
// single source of truth behind components/NotificationBell.tsx, the one
// notification entry point shared by every main tab's header (Heute,
// Feed, Party, Community, Profil — UX revision, 2026-09-23). Count-less
// by design (spec: "kein großer Counter") — every screen shows the same
// small red dot or nothing, never a numeric badge.
//
// One hook, one call site of notifications.getUnreadCount() per screen
// that needs the dot — previously index.tsx and party.tsx (and, before
// NotificationBell existed, Feed's own bell with its own local
// unreadCount state) would each have hand-rolled their own condition,
// which is exactly the kind of drift that caused a real bug in an
// earlier QA pass (two copies of a "when does X show" condition silently
// going out of sync — see supabase/sql/reaction_xp_regression_fix.sql's
// sibling fix in app/(tabs)/index.tsx's canShareAll for the other
// instance of that same class of bug).
//
// Read-only by design: this NEVER calls markAllRead — only opening
// app/notifications.tsx does that (unchanged). Rendering this dot
// anywhere must not itself clear the unread state it's reporting.
//
// Persistence: "State muss persistent sein / funktioniert nach App-
// Neustart" is satisfied for free — get_unread_notification_count is a
// live server query (supabase/sql/notifications.sql), not client-cached
// state, so there is nothing to persist or rehydrate here.
import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { notifications as notificationsApi } from "./supabase";
import { useAuthStore } from "../store";

export function useUnreadNotifications(): boolean {
  const currentUser = useAuthStore((s) => s.user);
  const [hasUnread, setHasUnread] = useState(false);

  const refresh = useCallback(() => {
    if (!currentUser) { setHasUnread(false); return; }
    let cancelled = false;
    notificationsApi.getUnreadCount()
      .then((count) => { if (!cancelled) setHasUnread(count > 0); })
      .catch(() => { if (!cancelled) setHasUnread(false); });
    return () => { cancelled = true; };
  }, [currentUser]);

  // Mount + whenever currentUser changes (login/logout).
  useEffect(() => refresh(), [refresh]);

  // Re-poll on focus too — same "polled on mount/focus, not realtime"
  // spec the Feed bell itself already follows (notifications.sql's own
  // get_unread_notification_count comment), so a dot cleared by opening
  // app/notifications.tsx (which calls markAllRead) disappears again the
  // next time a screen using this hook comes back into focus, without
  // needing a shared store or a realtime subscription.
  useFocusEffect(refresh);

  return hasUnread;
}
