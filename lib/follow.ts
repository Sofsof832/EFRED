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
}): void {
  const { userId, currentlyFollowing, t, source, onSignupPrompt, applyOptimistic, rollback, setBusy } = opts;
  if (!useAuthStore.getState().user) {
    maybeShowSignupNudge(t, "follow", onSignupPrompt);
    return;
  }
  const next = !currentlyFollowing;
  setBusy(true);
  applyOptimistic(next);
  (next ? social.followUser(userId) : social.unfollowUser(userId))
    .then(() => {
      // Only on a successful FOLLOW (not unfollow, not a failed call
      // that gets rolled back below) — there's no "unfollow" event
      // defined, and firing follow_created for one would misrepresent
      // what happened.
      if (next) void trackEvent("follow_created", { followed_user_id: userId, source });
    })
    .catch(() => rollback(next))
    .finally(() => setBusy(false));
}
