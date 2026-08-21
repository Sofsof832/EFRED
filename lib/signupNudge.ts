// lib/signupNudge.ts
// Sell-focused prompt shown the first time a guest touches an action that
// requires an account — answering (style pick or input focus, whichever
// comes first — app/(tabs)/index.tsx, components/WeeklyArchive.tsx),
// reacting (ReactionBar.tsx), commenting (CommentSection.tsx), following
// (lib/follow.ts), or reporting/blocking (ReportModal.tsx,
// CommentSection.tsx) — once per app session, across ALL of these
// (useAuthStore.hasShownSignupNudge is a single shared flag, deliberately
// left out of persist's partialize, see store/index.ts). Whichever the
// guest touches first wins the prompt; every other trigger for the rest of
// the session is a no-op — a guest browsing and tapping several blocked
// actions sees this once, not once per action.
//
// Purely a nudge: it never blocks anything, and dismissing it ("Später")
// just lets the guest keep browsing. Reading (question, other people's
// answers, feed, profiles) never goes through this at all — only actions
// that leave a trace do. The one exception is the answer flow, where the
// actual submit is enforced server-side too (RLS) and reuses this same
// copy as an unauthenticated safety net alongside draft preservation.
import { useAuthStore } from "../store";
import { confirmAlert } from "./alert";
import type { Translations } from "./i18n";

export type SignupNudgeReason = "answer" | "vote" | "react" | "comment" | "follow" | "report" | "block";

function copyFor(t: Translations, reason: SignupNudgeReason): { title: string; message: string } {
  switch (reason) {
    case "answer":
    case "vote":
      // Same copy as answering — for a guest, voting and answering both
      // boil down to "you need an account to play," not two separate
      // pitches. Casting a vote also requires having answered (see
      // hasAnsweredCurrent, app/(tabs)/index.tsx), so a signed-in-but-
      // unanswered voter never reaches this reason at all — they get a
      // short inert-tap explanation instead (home.voteRequiresAnswerMsg).
      return { title: t.home.answerRequiresAccountTitle, message: t.home.answerRequiresAccountMsg };
    case "react":
    case "comment":
      return { title: t.signupNudge.conversationTitle, message: t.signupNudge.conversationMsg };
    case "follow":
      return { title: t.signupNudge.followTitle, message: t.signupNudge.followMsg };
    case "report":
    case "block":
      return { title: t.signupNudge.reportTitle, message: t.signupNudge.reportMsg };
  }
}

export function maybeShowSignupNudge(t: Translations, reason: SignupNudgeReason, onConfirm: () => void) {
  if (useAuthStore.getState().user) return;
  if (useAuthStore.getState().hasShownSignupNudge) return;
  useAuthStore.getState().setHasShownSignupNudge(true);
  const { title, message } = copyFor(t, reason);
  confirmAlert({
    title,
    message,
    confirmLabel: t.home.createAccountCta,
    cancelLabel: t.notifications.prePromptLater,
    onConfirm,
  });
}
