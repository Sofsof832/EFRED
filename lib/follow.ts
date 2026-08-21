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
import type { Translations } from "./i18n";

export function toggleFollow(opts: {
  userId: string;
  currentlyFollowing: boolean;
  t: Translations;
  onSignupPrompt: () => void;
  applyOptimistic: (next: boolean) => void;
  rollback: (appliedNext: boolean) => void;
  setBusy: (busy: boolean) => void;
}): void {
  const { userId, currentlyFollowing, t, onSignupPrompt, applyOptimistic, rollback, setBusy } = opts;
  if (!useAuthStore.getState().user) {
    maybeShowSignupNudge(t, "follow", onSignupPrompt);
    return;
  }
  const next = !currentlyFollowing;
  setBusy(true);
  applyOptimistic(next);
  (next ? social.followUser(userId) : social.unfollowUser(userId))
    .catch(() => rollback(next))
    .finally(() => setBusy(false));
}
