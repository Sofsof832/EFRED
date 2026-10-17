// app/(tabs)/community.tsx
// Bottom tab (QA fix 2026-09-22, "Bühne" redesign 2026-09-23) —
// Heute | Feed | Party | Community | Profil.
//
// "Bühne" pass: the screen now reads top-down as one dominant social
// stage, not a stack of equal-weight cards. The stage itself is a gradient
// backdrop wrapping — unchanged internally —
// components/ProfileQuestionSection.tsx (the existing "Frag die
// Community" flow, same component app/(tabs)/profile.tsx and
// app/player/[id].tsx already use, just pointed at the signed-in player's
// own profile here). That component's own hero card already IS "the
// question at the center" with a visible answer CTA and the live list of
// answers underneath it (= visible participant/answer activity) — nothing
// about its logic, RPCs, or internal layout changed; only what wraps it
// did. No new backend: same profileQuestions.get/publish/submitAnswer
// RPCs, same reactions/comments, same signup-nudge guards.
//
// Below the stage ("Danach"): the existing DiscoverCard (Feed link) —
// deliberately just the one card, per "nicht zu viele Cards, elegant und
// ruhig." No separate "current discussions across the whole community"
// list was added — there is no existing RPC that lists OTHER users'
// active profile questions (only get_profile_question(p_user_id), one
// user at a time), and building one would be a new backend structure this
// pass explicitly rules out. Feed (via DiscoverCard) already surfaces the
// wider community's answers (profile-question answers are ordinary
// `answers` rows, not excluded from get_feed/get_for_you_feed), so it's
// the existing, reused path to "more" — see this feature's report.
import React from "react";
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, Typography, BorderRadius } from "../../constants/design";
import { useLangStore, useAuthStore } from "../../store";
import { translations, type Lang } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { ProfileQuestionSection } from "../../components/ProfileQuestionSection";
import { NotificationBell } from "../../components/NotificationBell";
import { Companion, CompanionEgg } from "../../components/Companion";
import { useOwnCompanion } from "../../lib/useOwnCompanion";

export default function CommunityScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);
  // Companion/Avatar identity, subtle (spec: "darf subtil integriert
  // werden") — same hook profile.tsx/index.tsx already use, read-only
  // here, no new fetch. Guests never have one (no dominant style without
  // an account), so the peek is skipped entirely for them rather than
  // showing an egg that means nothing without a profile behind it.
  const { companion, companionStage } = useOwnCompanion();

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.root}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Bühne / Hero ──────────────────────────────────────
            One gradient-backed "stage": eyebrow + title + bell in the top
            row, a companion peek, a one-line tagline, then the actual
            question surface (ProfileQuestionSection / guest card) sitting
            on top of the same backdrop — no border between the tagline
            and the question, so the whole block reads as one stage rather
            than a header followed by a separate card. */}
        <View style={styles.stage}>
          <LinearGradient
            colors={[Colors.accent + "40", Colors.pink + "22", "transparent"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFillObject}
          />
          <View style={[styles.stageTopRow, flexRow(isRtl)]}>
            <View style={styles.stageTitleWrap}>
              <Text style={[styles.stageEyebrow, isRtl && styles.rtl]} numberOfLines={1}>{t.community.stageEyebrow}</Text>
              <Text style={[styles.stageTitle, isRtl && styles.rtl]} numberOfLines={1}>{t.tabs.community}</Text>
            </View>
            <View style={styles.stageTopRight}>
              <NotificationBell lang={lang} />
              {currentUser && (
                <View style={styles.companionPeek}>
                  {companion
                    ? <Companion type={companion.id} stage={companionStage} size={36} />
                    : <CompanionEgg size={36} />}
                </View>
              )}
            </View>
          </View>

          <Text style={[styles.stageTagline, isRtl && styles.rtl]}>{t.community.stageTagline}</Text>

          {currentUser ? (
            <ProfileQuestionSection userId={currentUser.id} isOwnProfile lang={lang} />
          ) : (
            // The card itself IS the signup surface here (not an
            // interruption of some other action), so it routes straight to
            // login/signup rather than going through the once-per-session
            // maybeShowSignupNudge — a guest who already saw that nudge
            // elsewhere this session must still get somewhere on tap.
            <TouchableOpacity
              style={styles.guestCard}
              onPress={() => router.push("/(tabs)/profile")}
              activeOpacity={0.85}
            >
              <Text style={styles.guestIcon}>💬</Text>
              <Text style={[styles.guestTitle, isRtl && styles.centerRtl]}>{t.profileQuestion.emptyTitle}</Text>
              <Text style={[styles.guestSubtitle, isRtl && styles.centerRtl]}>{t.community.guestSubtitle}</Text>
              <View style={styles.guestCta}>
                <Text style={styles.guestCtaTxt}>{t.home.createAccountCta}</Text>
              </View>
            </TouchableOpacity>
          )}
        </View>

        {/* ── Danach: Discover / bestehende Feed-Verknüpfung ── */}
        <DiscoverCard lang={lang} />
      </ScrollView>
    </View>
  );
}

// Same CTA index.tsx's FeedDiscoverCard renders (same i18n key, same
// destination) — see this file's header comment for why it's not
// imported from there. Guests get nothing here for the same reason
// index.tsx's own version hides itself for them: Feed's content is
// follows-based (and its "for you" tab is also gated on a signed-in
// user), so there is nothing to discover yet without an account — the
// guest card above is this screen's one CTA for that visitor.
function DiscoverCard({ lang }: { lang: Lang }) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const t = translations[lang];
  const isRtl = lang === "AR";
  if (!user) return null;
  return (
    <TouchableOpacity
      style={[styles.discoverCard, flexRow(isRtl)]}
      onPress={() => router.push("/(tabs)/feed")}
      activeOpacity={0.85}
    >
      <Text style={styles.discoverIcon}>🧭</Text>
      <Text style={[styles.discoverTxt, isRtl && styles.rtl]}>{t.home.discoverFeedCta}</Text>
      <Text style={styles.discoverChevron}>{isRtl ? "‹" : "›"}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.lg },
  rtl: { writingDirection: "rtl" },
  centerRtl: { writingDirection: "rtl" },

  // The stage itself — deliberately just a gradient wash + typography, no
  // illustration (spec: "keine riesige Illustration, die Inhalt
  // verdrängt"). overflow:hidden so the gradient never bleeds past the
  // rounded corners; padding on all sides gives the eyebrow/title/tagline
  // room to breathe before the question card (its own opaque `surface`
  // background, from ProfileQuestionSection) takes over visually.
  stage: {
    borderRadius: BorderRadius.xl,
    overflow: "hidden",
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.lg,
    marginBottom: Spacing.lg,
    gap: Spacing.sm,
  },
  stageTopRow: { alignItems: "flex-start", justifyContent: "space-between" },
  stageTitleWrap: { flexShrink: 1 },
  stageEyebrow: { ...Typography.label, color: Colors.accent, fontWeight: "800", letterSpacing: 1.2 },
  stageTitle: { fontSize: 24, fontWeight: "900", color: Colors.text, letterSpacing: -0.5, marginTop: 2 },
  stageTopRight: { alignItems: "center", gap: 6 },
  // Purely decorative identity marker, not a button — no border/
  // background chrome, just the creature/egg art at a small size so it
  // reads as "this stage belongs to you" without competing with the bell.
  companionPeek: { alignItems: "center", justifyContent: "center" },
  stageTagline: { ...Typography.body, color: Colors.sub, fontWeight: "600" },

  guestCard: {
    alignItems: "center",
    gap: Spacing.xs,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.lg,
  },
  guestIcon: { fontSize: 28, marginBottom: Spacing.xs },
  guestTitle: { ...Typography.body, fontWeight: "800", color: Colors.text, textAlign: "center" },
  guestSubtitle: { ...Typography.caption, color: Colors.sub, textAlign: "center", marginBottom: Spacing.sm },
  guestCta: {
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  guestCtaTxt: { ...Typography.body, fontWeight: "800", color: "#fff" },

  discoverCard: {
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  discoverIcon: { fontSize: 18 },
  discoverTxt: { ...Typography.body, fontWeight: "700", color: Colors.text, flex: 1 },
  discoverChevron: { fontSize: 18, color: Colors.muted },
});
