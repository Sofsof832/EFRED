// components/QuestionAttribution.tsx
// The "💡 von @username" credit line, shared everywhere a question's text
// appears. Replaces two independent hand-copies of the same logic
// (app/(tabs)/index.tsx and app/(tabs)/play/party.tsx both had their own
// `show_author && submitted_by_user_id && submitter.username` gate before
// this existed) and adds the two states neither of them had:
//
//   - attributed:  "💡 von @username", tappable to /player/{id}
//   - opted-out:   "💡 Von einem Spieler" — was the real gap. Both prior
//     implementations rendered nothing at all when show_author was false,
//     making an anonymous submission indistinguishable from an editorial
//     question and erasing the community credit entirely.
//   - own question: "💡 Deine Frage!" — warm, non-interactive. The actual
//     reward for submitting, so it gets its own visual weight rather than
//     just reusing the attributed row's styling with different text.
//
// Renders nothing when submittedByUserId is null — covers both editorial
// questions (never had a submitter) and community questions whose
// submitter's account has since been deleted (questions.submitted_by_user_id
// ON DELETE SET NULL — see supabase/sql/question_attribution_fk_fix.sql):
// the question survives, falls back to looking editorial, no special
// casing needed here for "used to have a submitter."
//
// Username is always resolved via each call site's own submitter join
// (submitted_by_user_id(username)) at read time — never denormalized onto
// the question row itself, so a renamed account is never stale here.

import React from "react";
import { Text, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Colors, Typography, Spacing, BorderRadius } from "../constants/design";
import { useAuthStore } from "../store";
import { translations, type Lang } from "../lib/i18n";

interface QuestionAttributionProps {
  lang: Lang;
  submittedByUserId: string | null | undefined;
  showAuthor: boolean | null | undefined;
  submitterUsername: string | null | undefined;
  // Most call sites render this directly beneath the question text and
  // want the default top margin; a couple of tighter layouts (e.g. a
  // compact archive card) can drop it.
  style?: object;
}

export function QuestionAttribution({
  lang, submittedByUserId, showAuthor, submitterUsername, style,
}: QuestionAttributionProps) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const router = useRouter();
  const currentUserId = useAuthStore((s) => s.user?.id);

  if (!submittedByUserId) return null;

  if (currentUserId === submittedByUserId) {
    return (
      <Text
        style={[styles.own, { alignSelf: isRtl ? "flex-end" : "flex-start" }, isRtl && styles.rtl, style]}
        numberOfLines={1}
      >
        {t.questionCredit.ownQuestion}
      </Text>
    );
  }

  if (showAuthor && submitterUsername) {
    return (
      <TouchableOpacity onPress={() => router.push(`/player/${submittedByUserId}`)} activeOpacity={0.7}>
        <Text style={[styles.credit, isRtl && styles.rtl, style]} numberOfLines={1}>
          {t.questionCredit.by(submitterUsername)}
        </Text>
      </TouchableOpacity>
    );
  }

  return (
    <Text style={[styles.anonymous, isRtl && styles.rtl, style]} numberOfLines={1}>
      {t.questionCredit.anonymous}
    </Text>
  );
}

const styles = StyleSheet.create({
  rtl: { textAlign: "right", writingDirection: "rtl" },

  credit: { ...Typography.caption, color: Colors.accent, fontWeight: "700", marginTop: 6 },
  anonymous: { ...Typography.caption, color: Colors.muted, fontWeight: "600", marginTop: 6 },
  own: {
    ...Typography.caption,
    color: Colors.pink,
    fontWeight: "800",
    marginTop: 6,
    backgroundColor: Colors.pink + "1F",
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    overflow: "hidden",
  },
});
