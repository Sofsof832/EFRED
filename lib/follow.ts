// lib/follow.ts
// Shared follow/unfollow toggle for app/player/[id].tsx and app/search.tsx
// — same shape in both: gate on auth BEFORE anything else, so a guest's
// tap never flips the button and then snaps back (social.followUser()
// itself throws "Must be signed in to follow", which is what used to
// happen — the optimistic update ran first, then got silently rolled
// back). A signed-in caller gets the original behavior unchanged: apply
// the optimistic update immediately, roll it back only if the network
// call actually fails.
//
// Caller owns its own state shape (player/[id].tsx tracks a single
// boolean + follower count, search.tsx tracks a Set of followed ids) via
// the apply/rollback/setBusy callbacks — this only owns the auth gate and
// the follow/unfollow call itself.
import { social } from "./supabase";
import { useAuthStore } from "../store";
import { maybeShowSignupNudge } from "./signupNudge";
import { trackEvent } from "./analytics";
import type { Translations } from "./i18n";
import { showAlert } from "./alert";
import { ugcErrorMessage } from "./ugcErrors";

// follow_created — fired ONLY here, exactly once per successful follow
// mutation: the insert is awaited first, the event fires after it resolved,
// and a single call can't fire twice. No event when the insert fails —
// including a double tap / stale "Follow" button, which the
// unique (follower_id, following_id) constraint on follows rejects — and
// none on unfollow. A later follow after an unfollow is a new row and
// counts again (no dedupe across mutations). Every follow entry point
// (toggleFollow below, party.tsx's scoreboard, Heute's results cards) goes
// through this. `extra` carries context such as mode / room_id.
export async function followUserTracked(
  followedUserId: string,
  source: string,
  extra: Record<string, unknown> = {}
): Promise<void> {
  await social.followUser(followedUserId); // throws → no event
  void trackEvent("follow_created", { followed_user_id: followedUserId, source, ...extra });
}

export function toggleFollow(opts: {
  userId: string;
  currentlyFollowing: boolean;
  t: Translations;
  // Phase 6 P1 — which screen this toggle was tapped from (e.g.
  // "search", "player_profile"), since this helper itself has no way to
  // know that on its own. Required, not optional: every current caller
  // has an obvious value and a silently-missing source would just show
  // up as "undefined" in the data instead of a caller ever noticing.
  source: string;
  onSignupPrompt: () => void;
  applyOptimistic: (next: boolean) => void;
  rollback: (appliedNext: boolean) => void;
  setBusy: (busy: boolean) => void;
  // Optional extra follow_created properties (e.g. mode/room_id from
  // components/PartyDailyHandoff.tsx).
  trackProps?: Record<string, unknown>;
  // Optional — called only after a successful FOLLOW (same condition as
  // follow_created below), for callers that log a context-specific event
  // on top (components/PartyDailyHandoff.tsx's party_connection_created).
  onFollowed?: () => void;
}): void {
  const { userId, currentlyFollowing, t, source, onSignupPrompt, applyOptimistic, rollback, setBusy, onFollowed, trackProps } = opts;
  if (!useAuthStore.getState().user) {
    maybeShowSignupNudge(t, "follow", onSignupPrompt);
    return;
  }
  const next = !currentlyFollowing;
  setBusy(true);
  applyOptimistic(next);
  // follow_created fires inside followUserTracked (successful follow only);
  // unfollow fires nothing.
  (next ? followUserTracked(userId, source, trackProps) : social.unfollowUser(userId))
    .then(() => {
      if (next) onFollowed?.();
    })
    .catch((err) => {
      rollback(next);
      // Block / suspension (block_enforcement.sql, user_suspension.sql)
      const safetyMsg = ugcErrorMessage(err, t.safety);
      if (safetyMsg) showAlert("", safetyMsg);
    })
    .finally(() => setBusy(false));
}
