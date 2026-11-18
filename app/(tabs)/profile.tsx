import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  Linking,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, Typography, BorderRadius } from "../../constants/design";
import {
  auth, SignupConflictError, supabase, social, answers as answersApi, journeys as journeysApi, type UserBadge,
  companionEvolution, type PendingCompanionEvolution,
} from "../../lib/supabase";
import { useLangStore, useAuthStore, useProgressStore, type User } from "../../store";
import { translations, LANGS, type Lang } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { Avatar } from "../../components/Avatar";
import { CompanionShowcase } from "../../components/CompanionShowcase";
import { CompanionXPRing } from "../../components/CompanionXPRing";
import { Companion, CompanionEgg, type CompanionHandle } from "../../components/Companion";
import { ProfileQuestionSection } from "../../components/ProfileQuestionSection";
import { BadgesShowcase } from "../../components/BadgesShowcase";
import { SectionHeaderLine } from "../../components/SectionHeaderLine";
import { rankForLevel } from "../../lib/ranks";
import { xpForLevel } from "../../lib/leveling";
import { useOwnCompanion } from "../../lib/useOwnCompanion";
import { nextStyleCountThreshold, STYLE_COUNT_THRESHOLDS } from "../../lib/companions";
import { showAlert } from "../../lib/alert";
import { RESET_PASSWORD_REDIRECT_URL } from "../../lib/deepLinks";
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL, TERMS_VERSION, MIN_AGE } from "../../lib/legal";
import { checkBirthYear, toWesternDigits } from "../../lib/ageGate";
import { trackEvent } from "../../lib/analytics";
import { CompanionEvolutionOverlay } from "../../components/CompanionEvolutionOverlay";
import { NotificationBell } from "../../components/NotificationBell";
import { CharacterCard } from "../../components/CharacterCard";
import { CreatorStageEntry } from "../../components/CreatorStageEntry";
import { PlusEntry } from "../../components/PlusEntry";
import { AdBanner } from "../../components/AdBanner";
import { PlusBadge } from "../../components/PlusBadge";
import { CompanionLookView } from "../../components/CompanionLookView";
import { usePlus } from "../../lib/usePlus";
import { frameById } from "../../lib/plus";

// Sammlung tiles + stat cards restyle (2026-08 "bring color back" pass) —
// one fixed color per tile, matching the Heute Zeitkapsel/Reisen tile
// pattern (diagonal gradient, ~35%-opacity border, flourish emoji, light-
// color label). Kept as plain (non-Animated) LinearGradients — nothing
// here needs a native/JS-driver-safe treatment since nothing animates.
const SAMMLUNG_TILES = [
  { key: "companion",   color: Colors.accent, emoji: "✨" },
  { key: "badges",      color: Colors.amber,  emoji: "🏅" },
  { key: "leaderboard", color: Colors.teal,   emoji: "🏆" },
] as const;
const XP_STAT_COLOR = Colors.accent;
const STREAK_STAT_COLOR = Colors.amber;

// ── Types ──────────────────────────────────────────────────────
type Phase    = "loading" | "auth" | "confirm" | "forgotPassword" | "forgotSent" | "profile";
type AuthMode = "login"   | "signup";

interface UserProfile {
  id:            string;
  username:      string;
  display_name?: string;
  avatar_url?:   string | null;
  bio?:          string | null;
  level?:        number;
  xp?:           number;
  streak_days?:  number;
  total_answers?: number;
  total_wins?:   number;
  // Defaults true server-side (supabase/sql/notify_engagement.sql) — the
  // `?? true` at the read site below covers a profile row fetched before
  // that column existed, same reasoning as the edge function's own
  // fail-open check.
  notify_on_engagement?: boolean;
}

// Real answers.id rows for the answer-history list — distinct from
// AnswerHistoryEntry (store/index.ts), which is device-local only and has
// no id at all, so nothing in it can be passed to CommentSection/
// ReactionBar (both require a real FK-able answer id). See
// answers.getOwnHistory in lib/supabase.ts.
interface OwnAnswer {
  id: string;
  text: string;
  style: string | null;
  vote_count: number | null;
  is_winner: boolean | null;
  created_at: string;
  question: string | null;
}

// ── Component ──────────────────────────────────────────────────
export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { plus: isPlus, founder: isFounder, look: ownLook } = usePlus();
  const nameFrame = frameById(ownLook.frame);
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const langKey = lang.toLowerCase() as "de" | "ar" | "en";
  // Stats row (XP, Serie) derives from useProgressStore — synced from
  // users.xp/level/streak_days (see setFromDB in store/index.ts) — so it
  // can never disagree with the public profile's Supabase-backed numbers.
  const {
    xp: totalScore, level, streakDays,
    pendingWin, setPendingWin,
  } = useProgressStore();

  const [showcaseVisible, setShowcaseVisible] = useState(false);
  const [badgesVisible, setBadgesVisible] = useState(false);

  // Dominant companion + its own progression stage (independent of player
  // level — see lib/useOwnCompanion.ts), for the small ring next to the
  // account avatar below, AND for the new prominent companion card
  // further down (Companion UX pass) — styleCounts is the same data
  // CompanionShowcase/Heute's companion row already derive count/
  // threshold from, just also read here now.
  const { companion, companionStage, styleCounts, refetch: refetchCompanion } = useOwnCompanion();
  // Progress toward the NEXT level, not a flat xp % xpPerLevel — the curve
  // isn't uniform per level (see lib/leveling.ts's LEVEL_ANCHORS), so the
  // fraction has to be relative to this level's own start/end thresholds.
  const levelStartXp = xpForLevel(level);
  const levelEndXp = xpForLevel(level + 1);
  const levelXpProgress = levelEndXp > levelStartXp
    ? (totalScore - levelStartXp) / (levelEndXp - levelStartXp)
    : 0;
  const xpToNextLevel = levelEndXp - totalScore;

  // Companion's OWN progress (received reactions in its style / next
  // threshold) — a different axis than levelXpProgress above (player
  // level vs. this one companion's stage). Same derivation as Heute's own
  // companion row (app/(tabs)/index.tsx) and CompanionShowcase's
  // getCompanionState — no new calculation, just read here too for the
  // new prominent card below.
  const companionCount = companion ? styleCounts[companion.style] ?? 0 : 0;
  const companionNextThreshold = nextStyleCountThreshold(companionCount);
  const companionBandStart = companionNextThreshold == null
    ? 0
    : STYLE_COUNT_THRESHOLDS[STYLE_COUNT_THRESHOLDS.indexOf(companionNextThreshold as typeof STYLE_COUNT_THRESHOLDS[number]) - 1] ?? 0;
  const companionProgressFraction = companionNextThreshold == null
    ? 1
    : Math.max(0, Math.min(1, (companionCount - companionBandStart) / (companionNextThreshold - companionBandStart)));

  // Companion UX pass — celebrates a genuine STAGE change (not a level-up:
  // useProgressStore's existing pendingEvolution flag is level-based, a
  // different signal — see its own comment in store/index.ts — and is
  // left exactly as already consumed below, untouched). Purely a local,
  // component-lifetime observation of companionStage's already-computed
  // value; no companion/threshold calculation changed. Limitation: only
  // fires for a stage-up noticed while this screen is mounted (e.g. after
  // pull-to-refresh) — a stage that already advanced before Profile was
  // ever opened this session plays no catch-up celebration, same
  // trade-off this component already accepts elsewhere for one-shot
  // signals it doesn't own the producer of.
  const companionCardRef = useRef<CompanionHandle>(null);
  const priorCompanionStageRef = useRef(companionStage);
  useEffect(() => {
    if (priorCompanionStageRef.current !== companionStage) {
      if (companionStage > priorCompanionStageRef.current) {
        companionCardRef.current?.triggerReaction("evolve");
      }
      priorCompanionStageRef.current = companionStage;
    }
  }, [companionStage]);

  const [phase,    setPhase]    = useState<Phase>("loading");
  const [mode,     setMode]     = useState<AuthMode>("login");
  const [profile,  setProfile]  = useState<UserProfile | null>(null);
  const [followerCount, setFollowerCount]   = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Forces ProfileQuestionSection (self-fetching, no imperative refetch of
  // its own — see that component's header comment) to remount and refetch
  // on pull-to-refresh, same trick this codebase already uses for
  // SubmitQuestionPrompt/SubmitQuestionTile.
  const [refreshKey, setRefreshKey] = useState(0);

  // ── Bio: free-text field, max 150 chars (see supabase/sql/profile_bio.sql)
  // — bioDraft is the live input value, savedBioRef the last value actually
  // persisted, so handleSaveBio can skip the round trip when nothing changed
  // (e.g. blurring without having typed anything).
  const [bioDraft,  setBioDraft]  = useState("");
  const [bioSaving, setBioSaving] = useState(false);
  const savedBioRef = useRef("");

  const [email,          setEmail]          = useState("");
  const [password,       setPassword]       = useState("");
  const [username,       setUsername]       = useState("");
  // Explicit acceptance of the Terms/Privacy Policy at signup (App Store
  // Guideline 1.2 — users must agree to terms that forbid objectionable
  // content). Recorded with TERMS_VERSION in auth.signUp.
  const [acceptedTerms,  setAcceptedTerms]  = useState(false);
  // Age check at signup (lib/ageGate.ts) — year only, as typed.
  const [birthYear,      setBirthYear]      = useState("");
  const [error,          setError]          = useState<string | null>(null);
  const [busy,           setBusy]           = useState(false);
  const [confirmedEmail, setConfirmedEmail] = useState("");

  // pendingEvolution (a player LEVEL increase, see store/index.ts) is no
  // longer consumed here — it used to be cleared on Profile with no visible
  // effect, which silently swallowed every level-up that happened outside
  // Heute. Heute (app/(tabs)/index.tsx) now owns it and plays its regular
  // "Level N!" celebration. Still deliberately not a companion reaction:
  // a level-up is not the companion growing.

  // pendingWin — set the instant the player's own answer is revealed as a
  // round's winner (Home/Solo/Party), for whenever Profile is next opened
  // (see its own comment in store/index.ts). This companion reaction was
  // orphaned when Profile's old standalone companion display was removed
  // (the flag kept being consumed-and-cleared with no visible effect);
  // restored now that companionCardRef exists again, using the same "win"
  // tier already used for other in-app win moments (Companion.tsx) — a
  // real round win, medium feedback, deliberately not the stronger
  // "evolve" tier reserved for an actual companion stage change above.
  useEffect(() => {
    if (!pendingWin || phase !== "profile") return;
    companionCardRef.current?.triggerReaction("win");
    setPendingWin(false);
  }, [pendingWin, phase, setPendingWin]);

  // Companion EVOLUTION notification/celebration (QA pass, 2026-09-22) —
  // server-detected (a trigger on public.reactions, see supabase/sql/
  // engagement_notifications_v2.sql), not this component's own
  // stage-while-mounted observation above: this is what actually satisfies
  // "nach App-Neustart"/"auch wenn offline" — companion_evolutions rows
  // persist regardless of whether this screen was ever open when the
  // evolution happened, unlike the companionCardRef effect above (which,
  // per its own comment, only ever catches a change noticed while
  // mounted). Re-checked on every focus of this tab (not just once), so a
  // reaction landing on the player's answer while they're sitting on
  // Heute is still caught the next time they glance at Profile, without a
  // realtime subscription — same "polled on focus" spec every other
  // notification surface in this app already follows.
  //
  // Fall A (stage-up, same companion) reuses the existing
  // companionCardRef animation above — no separate UI. Fall B (a real
  // companion swap) shows CompanionEvolutionOverlay, the one new piece of
  // celebration UI this pass adds. Both paths end by acknowledging the
  // WHOLE backlog at once (markCelebrated has no per-event granularity —
  // see companionEvolution's own comment in lib/supabase.ts for why),
  // never leaving a fetched-but-unacknowledged event that could reappear
  // on the next focus.
  const [pendingEvolutionSwap, setPendingEvolutionSwap] = useState<PendingCompanionEvolution | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (phase !== "profile") return;
      let cancelled = false;
      companionEvolution.getPending()
        .then((evo) => {
          if (cancelled || !evo) return;
          if (evo.is_companion_change && evo.previous_style && evo.new_style) {
            setPendingEvolutionSwap(evo);
          } else {
            companionCardRef.current?.triggerReaction("evolve");
            companionEvolution.markCelebrated().catch(() => {});
          }
        })
        .catch(() => {});
      return () => { cancelled = true; };
    }, [phase])
  );

  // ── Auth state listener ────────────────────────────────────
  useEffect(() => {
    supabase.auth.getSession()
      .then(({ data: { session } }) => {
        if (session?.user) {
          loadProfile();
        } else {
          setPhase("auth");
        }
      })
      .catch(() => {
        setPhase("auth");
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        loadProfile();
      } else {
        setProfile(null);
        setPhase("auth");
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const loadProfile = async () => {
    try {
      const data = await auth.getUser();
      if (data) {
        setProfile(data as UserProfile);
        setBioDraft((data as UserProfile).bio ?? "");
        savedBioRef.current = (data as UserProfile).bio ?? "";
        useAuthStore.getState().setUser(data as User);
        // Keep useProgressStore in lockstep with the row this screen just
        // fetched — same reasoning as the login-time seed in app/_layout.tsx.
        useProgressStore.getState().setFromDB(
          data.xp,
          data.level,
          data.streak_days,
          data.total_answers,
          data.streak_last ?? null,
          data.win_streak ?? undefined
        );
        setPhase("profile");
      } else {
        setPhase("auth");
      }
    } catch {
      setPhase("auth");
    }
  };

  // Follower/following counts — same source (social.*) as the public
  // profile screen, fetched once we know who's logged in.
  const fetchFollowCounts = async (profileId: string, isCancelled: () => boolean = () => false) => {
    try {
      const [followers, following] = await Promise.all([
        social.getFollowers(profileId),
        social.getFollowing(profileId),
      ]);
      if (isCancelled()) return;
      setFollowerCount(followers);
      setFollowingCount(following);
    } catch {
      // Best-effort; counts just keep their previous values.
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!profile?.id) { setFollowerCount(0); setFollowingCount(0); return; }
    fetchFollowCounts(profile.id, () => cancelled);
    return () => { cancelled = true; };
  }, [profile?.id]);

  // Journey badges — see components/JourneyCard.tsx / supabase/sql/
  // category_journeys.sql. Refetched whenever profile?.id changes (same
  // trigger as followers/following above), which also covers coming back
  // here right after completing a journey elsewhere in the same session.
  const [badges, setBadges] = useState<UserBadge[]>([]);
  const fetchBadges = async (isCancelled: () => boolean = () => false) => {
    try {
      const rows = await journeysApi.getBadges();
      if (!isCancelled()) setBadges(rows);
    } catch (err) {
      console.error("[Profile] getBadges failed:", err);
      if (!isCancelled()) setBadges([]);
    }
  };
  useEffect(() => {
    let cancelled = false;
    if (!profile?.id) { setBadges([]); return; }
    fetchBadges(() => cancelled);
    return () => { cancelled = true; };
  }, [profile?.id]);

  // Answer history — UX pass, 2026-09-23: this screen now shows only a
  // compact summary (total count + the single newest answer as a
  // preview), not the full list — see app/my-answers.tsx for the full,
  // paginated view that opens from it. `ownAnswers` here holds at most one
  // row (the newest), fetched via the same answers.getOwnHistory(1) every
  // other caller of that function uses, just with limit=1 instead of 20;
  // `ownAnswersCount` is a separate lightweight count-only query
  // (answers.getOwnHistoryCount — no new backend, same header-count
  // pattern already used elsewhere in lib/supabase.ts) so "47 Antworten"
  // doesn't require fetching all 47 rows just to count them.
  const [ownAnswers, setOwnAnswers] = useState<OwnAnswer[]>([]);
  const [ownAnswersCount, setOwnAnswersCount] = useState(0);
  const [ownAnswersLoading, setOwnAnswersLoading] = useState(true);
  const fetchOwnAnswers = async (isCancelled: () => boolean = () => false) => {
    try {
      const [rows, count] = await Promise.all([
        answersApi.getOwnHistory(1),
        answersApi.getOwnHistoryCount(),
      ]);
      if (isCancelled()) return;
      setOwnAnswersCount(count);
      setOwnAnswers(
        (rows ?? []).map((row: any) => {
          const q = Array.isArray(row.questions) ? row.questions[0] : row.questions;
          return {
            id: row.id,
            text: row.text,
            style: row.style,
            vote_count: row.vote_count,
            is_winner: row.is_winner,
            created_at: row.created_at,
            // Same 3-lang pick as app/answer/[id].tsx: AR prefers its own
            // text (falling back to DE), DE/EN prefer text_en (falling
            // back to DE) — text_en isn't populated on every row.
            question: lang === "AR" ? (q?.text_ar ?? q?.text_de) : (q?.text_en ?? q?.text_de),
          };
        })
      );
    } catch {
      if (!isCancelled()) { setOwnAnswers([]); setOwnAnswersCount(0); }
    }
  };
  useEffect(() => {
    let cancelled = false;
    if (!profile?.id) { setOwnAnswers([]); setOwnAnswersCount(0); setOwnAnswersLoading(false); return; }
    (async () => {
      setOwnAnswersLoading(true);
      await fetchOwnAnswers(() => cancelled);
      if (!cancelled) setOwnAnswersLoading(false);
    })();
    return () => { cancelled = true; };
  }, [profile?.id, lang]);

  const handleRefresh = async () => {
    if (!profile?.id) return;
    // loadProfile() overwrites bioDraft with the server value — preserve an
    // in-progress, not-yet-saved edit instead of silently discarding it.
    const dirtyBio = bioDraft !== savedBioRef.current ? bioDraft : null;
    setRefreshing(true);
    try {
      refetchCompanion();
      setRefreshKey((k) => k + 1);
      await Promise.all([
        loadProfile(),
        fetchFollowCounts(profile.id),
        fetchBadges(),
        fetchOwnAnswers(),
      ]);
      if (dirtyBio !== null) setBioDraft(dirtyBio);
    } finally {
      setRefreshing(false);
    }
  };

  // ── Auth actions ────────────────────────────────────────────
  const handleLogin = async () => {
    if (!email.trim() || !password) return;
    setBusy(true);
    setError(null);
    try {
      await auth.signIn(email.trim(), password);
    } catch (e: any) {
      setError(e?.message ?? t.profile.submitLogin);
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async () => {
    if (!email.trim() || !password || !username.trim()) return;
    if (!acceptedTerms) { setError(t.safety.consentRequiredMsg); return; }
    const age = checkBirthYear(birthYear);
    if (age === "invalid") { setError(t.profile.birthYearInvalidMsg); return; }
    if (age === "too_young") {
      setError(t.profile.tooYoungMsg(MIN_AGE));
      void trackEvent("signup_blocked_age", {});
      return;
    }
    setBusy(true);
    setError(null);
    const hasAnswerDraft = !!useAuthStore.getState().pendingAnswerDraft;
    void trackEvent("signup_submitted", { has_answer_draft: hasAnswerDraft });
    try {
      if (await auth.isUsernameTaken(username.trim())) {
        setError(t.profile.usernameTakenMsg);
        return;
      }
      const res = await auth.signUp(email.trim(), password, username.trim(), TERMS_VERSION, Number(birthYear.trim()));
      // With "Confirm email" switched off in Supabase, signUp already
      // returns a session: the auth listener above loads the profile, so the
      // "check your email" screen must not cover it (Baustein 3). A guest
      // who was answering goes straight back to Heute, where the held draft
      // is restored (pendingAnswerDraft).
      const signedIn = !!res.session;
      void trackEvent(
        "signup_completed",
        { email_confirmation_required: !signedIn, has_answer_draft: hasAnswerDraft },
        { userId: signedIn ? res.user?.id ?? null : null }
      );
      if (signedIn) {
        if (hasAnswerDraft) router.navigate("/(tabs)");
        return;
      }
      setConfirmedEmail(email.trim());
      setPhase("confirm");
    } catch (e: any) {
      if (e instanceof SignupConflictError) {
        setError(e.reason === "email_taken" ? t.profile.emailTakenMsg : t.profile.usernameTakenMsg);
        if (e.reason === "email_taken") setMode("login");
        return;
      }
      setError(e?.message ?? t.profile.submitSignup);
    } finally {
      setBusy(false);
    }
  };

  const handleBackToLogin = () => {
    setMode("login");
    setPassword("");
    setUsername("");
    setError(null);
    setPhase("auth");
  };

  // ── Self-service password reset ────────────────────────────
  // resetPasswordForEmail is Supabase Auth's own endpoint — it sends the
  // email and generates/validates the token itself, nothing custom here.
  // redirectTo points at this app's own deep link (lib/deepLinks.ts); the
  // link lands on app/reset-password.tsx, which does the actual token
  // handoff into a recovery session.
  const handleForgotPassword = async () => {
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await auth.requestPasswordReset(email.trim(), RESET_PASSWORD_REDIRECT_URL);
      setPhase("forgotSent");
    } catch (e: any) {
      setError(e?.message ?? t.profile.forgotFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  // ── Avatar upload ────────────────────────────────────────────
  // Downscaled before upload — the picker's own `quality: 0.7` only
  // compresses, it doesn't touch pixel dimensions, so a straight-from-camera
  // photo (easily 3000px+ per side even after the 1:1 crop below) used to go
  // out exactly as full-res as it came in, decoded at that size everywhere
  // Avatar renders it (26-80px circles). Longest edge capped at 512 — well
  // past every current display size, leaving headroom for a future larger
  // use without needing to touch this path again.
  const handlePickAvatar = async () => {
    if (!profile?.id || avatarUploading) return;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return;

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
      });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset) return;

      setAvatarUploading(true);
      const longEdge = asset.width >= asset.height ? "width" : "height";
      const resized = await ImageManipulator.manipulate(asset.uri)
        .resize({ [longEdge]: 512 })
        .renderAsync();
      const saved = await resized.saveAsync({ compress: 0.8, format: SaveFormat.JPEG, base64: true });
      if (!saved.base64) return;

      const url = await auth.uploadAvatar(profile.id, saved.base64);
      setProfile((prev) => (prev ? { ...prev, avatar_url: url } : prev));
      const current = useAuthStore.getState().user;
      if (current) useAuthStore.getState().setUser({ ...current, avatar_url: url });
    } catch {
      showAlert(t.profile.avatarUploadFailedMsg);
    } finally {
      setAvatarUploading(false);
    }
  };

  // ── Bio ───────────────────────────────────────────────────────
  const handleSaveBio = async () => {
    if (!profile?.id || bioSaving) return;
    if (bioDraft === savedBioRef.current) return; // nothing changed — skip the round trip
    setBioSaving(true);
    try {
      await auth.updateProfile({ bio: bioDraft });
      savedBioRef.current = bioDraft;
      setProfile((prev) => (prev ? { ...prev, bio: bioDraft } : prev));
    } catch (err) {
      console.error("[Profile] bio save failed:", err);
      showAlert("", t.profile.bioSaveFailedMsg);
    } finally {
      setBioSaving(false);
    }
  };

  const switchMode = (m: AuthMode) => {
    setMode(m);
    setError(null);
  };

  // ── Render: loading ────────────────────────────────────────
  if (phase === "loading") {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Colors.accent} />
      </View>
    );
  }

  // ── Render: confirm ───────────────────────────────────────
  if (phase === "confirm") {
    return (
      <View style={[styles.root, styles.confirmRoot]}>
        {/* Lang selector */}
        <View style={[styles.confirmLangRow, flexRow(isRtl), { paddingTop: insets.top + 16 }]}>
          {LANGS.map((l) => (
            <TouchableOpacity
              key={l}
              style={[styles.langBtn, lang === l && styles.langBtnOn]}
              onPress={() => setLang(l)}
              activeOpacity={0.7}
            >
              <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Mail icon */}
        <View style={styles.mailIconWrap}>
          <Text style={styles.mailIcon}>✉️</Text>
          <View style={styles.mailGlow} />
        </View>

        <Text style={[styles.confirmTitle, isRtl && styles.rtl]}>{t.profile.confirmTitle}</Text>

        <View style={styles.confirmCard}>
          <Text style={[styles.confirmMsg, isRtl && styles.rtl]}>{t.profile.confirmMsg(confirmedEmail)}</Text>
          <Text style={[styles.confirmHint, isRtl && styles.rtl]}>{t.profile.spamHint}</Text>
        </View>

        <TouchableOpacity style={styles.backBtn} onPress={handleBackToLogin} activeOpacity={0.85}>
          <Text style={styles.backTxt}>{t.profile.backToLogin}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Render: forgotPassword ────────────────────────────────
  if (phase === "forgotPassword") {
    return (
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView
          contentContainerStyle={[styles.authContent, { paddingTop: insets.top + 24 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.authHeader}>
            <View style={styles.logoCircle}>
              <Text style={styles.logoEmoji}>🔑</Text>
            </View>
            <Text style={styles.logoTitle}>{t.profile.forgotTitle}</Text>
            <Text style={[styles.logoSub, isRtl && styles.rtl]}>{t.profile.forgotSubtitle}</Text>
          </View>

          <View style={styles.formCard}>
            <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>{t.profile.emailLabel}</Text>
              <TextInput
                style={[styles.fieldInput, isRtl && styles.rtl]}
                placeholder={t.profile.emailPlaceholder}
                placeholderTextColor={Colors.muted}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                autoCorrect={false}
              />
            </View>

            {error && (
              <View style={styles.errorBox}>
                <Text style={styles.errorTxt}>{error}</Text>
              </View>
            )}

            <TouchableOpacity
              style={[styles.submitBtn, (!email.trim() || busy) && styles.submitBtnOff]}
              onPress={handleForgotPassword}
              disabled={!email.trim() || busy}
              activeOpacity={0.85}
            >
              {busy
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.submitTxt}>{t.profile.forgotSubmitBtn}</Text>
              }
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.backBtn} onPress={handleBackToLogin} activeOpacity={0.85}>
            <Text style={styles.backTxt}>{t.profile.backToLogin}</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ── Render: forgotSent ────────────────────────────────────
  if (phase === "forgotSent") {
    return (
      <View style={[styles.root, styles.confirmRoot]}>
        {/* Lang selector */}
        <View style={[styles.confirmLangRow, flexRow(isRtl), { paddingTop: insets.top + 16 }]}>
          {LANGS.map((l) => (
            <TouchableOpacity
              key={l}
              style={[styles.langBtn, lang === l && styles.langBtnOn]}
              onPress={() => setLang(l)}
              activeOpacity={0.7}
            >
              <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Mail icon */}
        <View style={styles.mailIconWrap}>
          <Text style={styles.mailIcon}>✉️</Text>
          <View style={styles.mailGlow} />
        </View>

        <Text style={[styles.confirmTitle, isRtl && styles.rtl]}>{t.profile.forgotSentTitle}</Text>

        <View style={styles.confirmCard}>
          <Text style={[styles.confirmMsg, isRtl && styles.rtl]}>{t.profile.forgotSentMsg(email.trim())}</Text>
          <Text style={[styles.confirmHint, isRtl && styles.rtl]}>{t.profile.spamHint}</Text>
        </View>

        <TouchableOpacity style={styles.backBtn} onPress={handleBackToLogin} activeOpacity={0.85}>
          <Text style={styles.backTxt}>{t.profile.backToLogin}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Render: auth ───────────────────────────────────────────
  if (phase === "auth") {
    const isSignup = mode === "signup";
    const canSubmit = email.trim() && password && (!isSignup || (username.trim() && acceptedTerms && birthYear.trim().length === 4));

    return (
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScrollView
          contentContainerStyle={[styles.authContent, { paddingTop: insets.top + 24 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Lang selector */}
          <View style={[styles.authLangRow, flexRow(isRtl)]}>
            {LANGS.map((l) => (
              <TouchableOpacity
                key={l}
                style={[styles.langBtn, lang === l && styles.langBtnOn]}
                onPress={() => setLang(l)}
                activeOpacity={0.7}
              >
                <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Logo / headline */}
          <View style={styles.authHeader}>
            <View style={styles.logoCircle}>
              <Text style={styles.logoEmoji}>⚡</Text>
            </View>
            <Text style={styles.logoTitle}>efred</Text>
            <Text style={[styles.logoSub, isRtl && styles.rtl]}>
              {isSignup ? t.profile.logoSubSignup : t.profile.logoSubLogin}
            </Text>
          </View>

          {/* Mode toggle */}
          <View style={[styles.modePill, flexRow(isRtl)]}>
            {(["login", "signup"] as AuthMode[]).map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.modeBtn, mode === m && styles.modeBtnOn]}
                onPress={() => switchMode(m)}
                activeOpacity={0.8}
              >
                <Text style={[styles.modeTxt, mode === m && styles.modeTxtOn]}>
                  {m === "login" ? t.profile.loginTab : t.profile.signupTab}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Form */}
          <View style={styles.formCard}>
            {isSignup && (
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>{t.profile.usernameLabel}</Text>
                <TextInput
                  style={[styles.fieldInput, isRtl && styles.rtl]}
                  placeholder={t.profile.usernamePlaceholder}
                  placeholderTextColor={Colors.muted}
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
            )}

            {isSignup && (
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>{t.profile.birthYearLabel}</Text>
                <TextInput
                  style={[styles.fieldInput, isRtl && styles.rtl]}
                  placeholder={t.profile.birthYearPlaceholder}
                  placeholderTextColor={Colors.muted}
                  value={birthYear}
                  onChangeText={(v) => setBirthYear(toWesternDigits(v).replace(/[^0-9]/g, "").slice(0, 4))}
                  keyboardType="number-pad"
                  maxLength={4}
                />
              </View>
            )}

            <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>{t.profile.emailLabel}</Text>
              <TextInput
                style={[styles.fieldInput, isRtl && styles.rtl]}
                placeholder={t.profile.emailPlaceholder}
                placeholderTextColor={Colors.muted}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                autoCorrect={false}
              />
            </View>

            <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>{t.profile.passwordLabel}</Text>
              <TextInput
                style={[styles.fieldInput, isRtl && styles.rtl]}
                placeholder="••••••••"
                placeholderTextColor={Colors.muted}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
              />
            </View>

            {!isSignup && (
              <TouchableOpacity
                style={{ alignSelf: isRtl ? "flex-start" : "flex-end" }}
                onPress={() => { setError(null); setPhase("forgotPassword"); }}
                activeOpacity={0.7}
              >
                <Text style={[styles.forgotLink, isRtl && styles.rtl]}>{t.profile.forgotPasswordLink}</Text>
              </TouchableOpacity>
            )}

            {error && (
              <View style={styles.errorBox}>
                <Text style={styles.errorTxt}>{error}</Text>
              </View>
            )}

            <TouchableOpacity
              style={[styles.submitBtn, (!canSubmit || busy) && styles.submitBtnOff]}
              onPress={isSignup ? handleSignup : handleLogin}
              disabled={!canSubmit || busy}
              activeOpacity={0.85}
            >
              {busy
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.submitTxt}>
                    {isSignup ? t.profile.submitSignup : t.profile.submitLogin}
                  </Text>
              }
            </TouchableOpacity>
          </View>

          {isSignup ? (
            // Signup: an explicit checkbox, not just an informative line.
            <TouchableOpacity
              style={[styles.consentRow, flexRow(isRtl)]}
              onPress={() => setAcceptedTerms((v) => !v)}
              activeOpacity={0.8}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: acceptedTerms }}
            >
              <View style={[styles.consentBox, acceptedTerms && styles.consentBoxOn]}>
                {acceptedTerms && <Text style={styles.consentCheck}>✓</Text>}
              </View>
              <Text style={[styles.consentTxt, isRtl && styles.rtl]}>
                {t.safety.consentBefore}
                <Text style={styles.legalLink} onPress={() => Linking.openURL(TERMS_OF_SERVICE_URL)}>
                  {t.profile.legalTextTerms}
                </Text>
                {t.profile.legalTextBetween}
                <Text style={styles.legalLink} onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}>
                  {t.profile.legalTextPrivacy}
                </Text>
                {t.safety.consentAfter}
              </Text>
            </TouchableOpacity>
          ) : (
          <Text style={[styles.legalTxt, isRtl && styles.rtl]}>
            {t.profile.legalTextBefore}
            <Text style={styles.legalLink} onPress={() => Linking.openURL(TERMS_OF_SERVICE_URL)}>
              {t.profile.legalTextTerms}
            </Text>
            {t.profile.legalTextBetween}
            <Text style={styles.legalLink} onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}>
              {t.profile.legalTextPrivacy}
            </Text>
            {t.profile.legalTextAfter}
          </Text>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ── Render: profile ────────────────────────────────────────
  // Defensive: phase reaching here should mean profile is loaded (every
  // other phase branch returns above), but phase/profile are two separate
  // useState calls, not one atomic value — a render caught between them
  // (e.g. mid-logout) must not crash on a null profile. One blank frame
  // beats "cannot read property 'avatar_url' of null".
  if (!profile) return null;
  // Identity (name/handle/avatar) still comes from Supabase (`p`).
  const p = profile;

  return (
    // Plain wrapper, added only so the floating Feed button below (a
    // fixed screen-corner overlay, not part of the scrollable content)
    // has something to anchor position:"absolute" against — ScrollView
    // itself can't host a non-scrolling child. Nothing about the existing
    // ScrollView/content below changed.
    <View style={styles.root}>
      <ScrollView
        style={styles.root}
        contentContainerStyle={[styles.profileContent, { paddingTop: insets.top + 16 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={Colors.accent}
            colors={[Colors.accent]}
            progressBackgroundColor={Colors.surface}
          />
        }
      >
      {/* ── Header: avatar, identity, rank, bio, follow counts ── */}
      <View style={styles.avatarSection}>
        <View style={[styles.avatarRow, flexRow(isRtl)]}>
          <TouchableOpacity style={styles.avatarRing} onPress={handlePickAvatar} activeOpacity={0.8} disabled={avatarUploading}>
            <View style={styles.avatarCircle}>
              <Avatar uri={p.avatar_url} label={p.display_name ?? p.username} size={80} />
              {avatarUploading && (
                <View style={styles.avatarUploadOverlay}>
                  <ActivityIndicator color="#fff" />
                </View>
              )}
            </View>
            <View style={styles.avatarEditBadge}>
              <Text style={styles.avatarEditIcon}>📷</Text>
            </View>
          </TouchableOpacity>
          <CompanionXPRing
            companion={companion}
            stage={companionStage}
            level={level}
            levelPrefix={t.progress.levelShort}
            // Level progress regardless of companion — this ring is the
            // player-level readout; it used to sit at 0 while still an egg.
            progress={levelXpProgress}
            size={90}
          />
        </View>
        <Text style={[styles.displayName, nameFrame && { color: nameFrame.colors[0] }]}>{p.display_name ?? p.username}</Text>
        {isPlus && <PlusBadge founder={isFounder} />}
        <Text style={styles.handle}>@{p.username}</Text>
        <Text style={[styles.rankLine, isRtl && styles.rtl]}>
          {t.ranks.titles[rankForLevel(level)]} · {t.player.levelLabel} {level}
        </Text>
        {/* Reward Step 0 — the next level as a concrete number, same curve
            as the ring (lib/leveling.ts). Hidden when not positive: that
            only happens while the server's level_thresholds still lag the
            client curve (see supabase/sql/level_thresholds_align_curve.sql),
            and a negative/zero "Noch X XP" would be worse than nothing. */}
        {xpToNextLevel > 0 && (
          <Text style={[styles.nextLevelLine, isRtl && styles.rtl]}>
            {t.progress.xpToNextLevel(xpToNextLevel, level + 1)}
          </Text>
        )}

        <View style={[styles.followCountsRow, flexRow(isRtl)]}>
          <TouchableOpacity
            onPress={() => router.push({ pathname: "/followers", params: { userId: p.id, type: "followers", username: p.username } })}
            activeOpacity={0.7}
          >
            <Text style={[styles.followCounts, isRtl && styles.rtl]}>{followerCount} {t.player.followersLabel}</Text>
          </TouchableOpacity>
          <Text style={styles.followCountsDot}>·</Text>
          <TouchableOpacity
            onPress={() => router.push({ pathname: "/followers", params: { userId: p.id, type: "following", username: p.username } })}
            activeOpacity={0.7}
          >
            <Text style={[styles.followCounts, isRtl && styles.rtl]}>{followingCount} {t.player.followingLabel}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.bioSection}>
          <View style={[styles.bioHeaderRow, flexRow(isRtl)]}>
            <Text style={[styles.fieldLabel, isRtl && styles.rtl]}>{t.profile.bioLabel}</Text>
            <Text style={styles.bioCounter}>{bioDraft.length}/150</Text>
          </View>
          <TextInput
            style={[styles.bioInput, isRtl && styles.rtl]}
            value={bioDraft}
            onChangeText={setBioDraft}
            onBlur={handleSaveBio}
            placeholder={t.profile.bioPlaceholder}
            placeholderTextColor={Colors.muted}
            maxLength={150}
            multiline
          />
          {bioDraft !== savedBioRef.current && (
            <TouchableOpacity
              style={[styles.bioSaveBtn, { alignSelf: isRtl ? "flex-start" : "flex-end" }]}
              onPress={handleSaveBio}
              activeOpacity={0.85}
              disabled={bioSaving}
            >
              {bioSaving
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.bioSaveBtnTxt}>{t.profile.bioSaveBtn}</Text>}
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* ── Companion identity card (Companion UX pass) ──────────────────
          Was previously represented on Profile only by the small
          CompanionXPRing next to the avatar (a level-progress ring with a
          companion portrait, not a companion-progress display — see that
          component's own header comment) — the companion itself had no
          prominent presence here at all, unlike the public player profile
          (app/player/[id].tsx), which already shows it large. This card
          brings Profile's own companion up to the same "part of your
          identity" weight: portrait large, name + stage, one short line
          explaining the mechanic, then this companion's OWN progress bar
          (received reactions in its style / next threshold — a different
          number than the XP ring's level progress). Tapping it opens the
          same CompanionShowcase already wired to the Sammlung tile below —
          two entry points to the same modal, not a second one. The
          CompanionXPRing next to the avatar above is untouched — the
          brief explicitly allows it to stay, just not be the only
          representation. */}
      <TouchableOpacity
        style={styles.companionCard}
        onPress={() => setShowcaseVisible(true)}
        activeOpacity={0.85}
      >
        <View style={styles.companionCardPortrait}>
          {companion ? (
            <CompanionLookView look={ownLook} size={110}>
              <Companion ref={companionCardRef} type={companion.id} stage={companionStage} size={110} render3d autoSignature={22} outfit={ownLook.emblem} skin={ownLook.skin} />
            </CompanionLookView>
          ) : (
            <CompanionEgg size={110} />
          )}
        </View>
        <Text style={[styles.companionCardName, isRtl && styles.centerRtl]}>
          {companion
            ? t.companion.stageLine(companion.stageNames[langKey][companionStage - 1], companionStage)
            : t.companion.mysteryHint}
        </Text>
        <Text style={[styles.companionCardHint, isRtl && styles.centerRtl]}>{t.companion.growthHint}</Text>
        {companion && (
          companionNextThreshold != null ? (
            <View style={styles.companionCardProgress}>
              <View style={[styles.companionCardProgressTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                <View
                  style={[
                    styles.companionCardProgressFill,
                    { width: `${Math.round(companionProgressFraction * 100)}%`, backgroundColor: companion.colors[1] },
                  ]}
                />
              </View>
              <Text style={[styles.companionCardProgressTxt, isRtl && styles.centerRtl]}>
                {t.companion.progressLabel(companionCount, companionNextThreshold, companionStage + 1)}
              </Text>
            </View>
          ) : (
            <Text style={[styles.companionCardProgressTxt, styles.companionCardMaxTxt, isRtl && styles.centerRtl]}>{t.companion.maxStageLabel}</Text>
          )
        )}
      </TouchableOpacity>

      {/* ── Today's Question (Profile hierarchy pass) — Identity >
          Companion > Today's Question > Social/Stats > History >
          Collection. Same shared component as app/player/[id].tsx (public
          profile) — see components/ProfileQuestionSection.tsx. isOwnProfile
          is always true here: this IS the signed-in user's own profile, so
          they get the composer/empty-state, never the answer-input (an
          owner can't answer their own question — enforced server-side
          regardless, this UI just never shows it). */}
      <ProfileQuestionSection userId={p.id} isOwnProfile lang={lang} key={`pq-${refreshKey}`} />

      <View style={styles.divider} />

      {/* ── Stats row: XP, Serie ─────────────────────────────── */}
      <View style={[styles.statsRow, flexRow(isRtl)]}>
        <LinearGradient
          colors={[XP_STAT_COLOR + "22", Colors.surface]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.statCard}
        >
          <Text style={[styles.statVal, { color: XP_STAT_COLOR }]}>{totalScore.toLocaleString()}</Text>
          <Text style={styles.statLbl}>{t.profile.totalScore}</Text>
        </LinearGradient>
        <LinearGradient
          colors={[STREAK_STAT_COLOR + "22", Colors.surface]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.statCard}
        >
          <Text style={[styles.statVal, { color: STREAK_STAT_COLOR }]}>{streakDays}</Text>
          <Text style={styles.statLbl}>
            {streakDays === 1 ? t.profile.streakSingular : t.profile.streakPlural}
          </Text>
        </LinearGradient>
      </View>

      {/* ── Dein Charakter (+ KI-Zwilling, opt-in) — app/character.tsx ── */}
      <CharacterCard t={t} lang={lang} isRtl={isRtl} refreshKey={refreshKey} />

      {/* ── Sammlung: Begleiter / Abzeichen / Rangliste ─────────── */}
      <View style={styles.sammlungSection}>
        <SectionHeaderLine emoji="🎒" label={t.profile.sammlungSectionTitle} color={Colors.accent} isRtl={isRtl} />
        <View style={[styles.tileRow, flexRow(isRtl)]}>
          {(
            [
              { tile: SAMMLUNG_TILES[0], onPress: () => setShowcaseVisible(true), label: t.companion.tileLabel },
              { tile: SAMMLUNG_TILES[1], onPress: () => setBadgesVisible(true), label: t.badges.tileLabel },
              { tile: SAMMLUNG_TILES[2], onPress: () => router.push("/leaderboard"), label: t.leaderboard.tileLabel },
            ] as const
          ).map(({ tile, onPress, label }) => (
            <TouchableOpacity
              key={tile.key}
              style={[styles.tile, { borderColor: tile.color + "59" }]}
              onPress={onPress}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={[tile.color + "33", Colors.surface]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFillObject}
              />
              <Text style={[styles.tileFlourish, { [isRtl ? "left" : "right"]: -6 } as any]}>
                {tile.emoji}
              </Text>
              <Text style={styles.tileIcon}>{tile.emoji}</Text>
              <Text style={[styles.tileLabel, { color: tile.color }]} numberOfLines={1}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <CompanionShowcase
        visible={showcaseVisible}
        onClose={() => setShowcaseVisible(false)}
        lang={lang}
      />
      {pendingEvolutionSwap?.previous_style && pendingEvolutionSwap?.new_style && (
        <CompanionEvolutionOverlay
          visible
          previousStyle={pendingEvolutionSwap.previous_style}
          newStyle={pendingEvolutionSwap.new_style}
          previousStage={pendingEvolutionSwap.previous_stage}
          newStage={pendingEvolutionSwap.new_stage}
          lang={lang}
          onDone={() => {
            setPendingEvolutionSwap(null);
            companionEvolution.markCelebrated().catch(() => {});
          }}
        />
      )}
      <BadgesShowcase
        visible={badgesVisible}
        onClose={() => setBadgesVisible(false)}
        lang={lang}
        badges={badges}
      />

      {/* ── Answer history: compact summary (UX pass, 2026-09-23) ──
          Used to render every answer inline here; now just a title +
          count + a single newest-answer preview, tapping through to
          app/my-answers.tsx for the full, paginated list. */}
      <View style={styles.historySection}>
        <SectionHeaderLine emoji="📝" label={t.profile.historyTitle} color={Colors.pink} isRtl={isRtl} />

        {ownAnswersLoading ? (
          <ActivityIndicator size="small" color={Colors.accent} style={{ marginVertical: Spacing.md }} />
        ) : ownAnswersCount === 0 ? (
          <View style={styles.historyEmptyCard}>
            <Text style={[styles.historyEmptyTxt, isRtl && styles.rtl]}>{t.profile.historyEmpty}</Text>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.historySummaryCard}
            onPress={() => router.push("/my-answers")}
            activeOpacity={0.85}
          >
            <View style={[styles.historySummaryRow, flexRow(isRtl)]}>
              <Text style={[styles.historySummaryCount, isRtl && styles.rtl]}>{t.profile.historyCount(ownAnswersCount)}</Text>
              <Text style={styles.historySummaryChevron}>{isRtl ? "‹" : "›"}</Text>
            </View>
            {!!ownAnswers[0] && (
              <Text style={[styles.historySummaryPreview, isRtl && styles.rtl]} numberOfLines={2}>
                “{ownAnswers[0].text}”
              </Text>
            )}
          </TouchableOpacity>
        )}
      </View>

      {/* ── EFRED Plus (members always; offer only while switched on) ── */}
      <PlusEntry isRtl={isRtl} />
      <AdBanner />

      {/* ── Creator-Bühne (approved creators/admins only) ────── */}
      <CreatorStageEntry isRtl={isRtl} />

      {/* ── Einstellungen entry point ────────────────────────── */}
      <TouchableOpacity
        style={styles.settingsRow}
        onPress={() => router.push("/settings")}
        activeOpacity={0.7}
      >
        <View style={[styles.settingsRowInner, flexRow(isRtl)]}>
          <Text style={[styles.settingsRowLabel, isRtl && styles.rtl]}>{t.profile.settingsSectionTitle}</Text>
          <Text style={styles.settingsRowChevron}>{isRtl ? "‹" : "›"}</Text>
        </View>
      </TouchableOpacity>
      </ScrollView>

      {/* Global notification entry point (UX revision, 2026-09-23) — same
          shared component every other main tab's header uses; an
          absolute-positioned overlay here since this screen has no
          existing header row to fold it into. Only rendered on this
          "signed-in profile loaded" branch — a guest sees the login/
          signup form instead (phase === "auth", a separate render branch
          above), which intentionally has no bell: nothing to notify a
          session-less visitor about. */}
      <View style={[styles.notifBellOverlay, { top: insets.top + 16 }, isRtl ? { left: Spacing.md } : { right: Spacing.md }]}>
        <NotificationBell lang={lang} />
      </View>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: Colors.bg },
  notifBellOverlay: { position: "absolute", zIndex: 10 },
  center: { flex: 1, backgroundColor: Colors.bg, justifyContent: "center", alignItems: "center" },

  authContent: { paddingHorizontal: Spacing.md, paddingBottom: 60, gap: Spacing.lg },
  authLangRow: { flexDirection: "row", gap: 6, justifyContent: "flex-end" },
  authHeader:  { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.md },
  logoCircle:  { width: 72, height: 72, borderRadius: 36, backgroundColor: Colors.accent, justifyContent: "center", alignItems: "center", shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.45, shadowRadius: 20, elevation: 8 },
  logoEmoji:   { fontSize: 34 },
  logoTitle:   { fontSize: 32, fontWeight: "900", color: Colors.text, letterSpacing: -1 },
  logoSub:     { ...Typography.body, color: Colors.muted, textAlign: "center" },

  modePill:  { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: 4, gap: 4 },
  modeBtn:   { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: BorderRadius.md },
  modeBtnOn: { backgroundColor: Colors.accent, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 },
  modeTxt:   { ...Typography.button, color: Colors.muted },
  modeTxtOn: { color: "#fff" },

  formCard:   { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.border, gap: Spacing.md },
  fieldWrap:  { gap: 6 },
  fieldLabel: { ...Typography.label, color: Colors.sub, textTransform: "uppercase", letterSpacing: 0.8 },
  fieldInput: { ...Typography.body, color: Colors.text, backgroundColor: Colors.surfaceHigh, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.md, paddingVertical: 12, borderWidth: 1, borderColor: Colors.border },
  forgotLink: { ...Typography.caption, color: Colors.accent },
  errorBox:   { backgroundColor: Colors.redDim, borderRadius: BorderRadius.md, padding: Spacing.sm, borderWidth: 1, borderColor: Colors.red },
  errorTxt:   { ...Typography.caption, color: Colors.red },
  submitBtn:  { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", shadowColor: Colors.accent, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 6 },
  submitBtnOff:{ opacity: 0.35, shadowOpacity: 0 },
  submitTxt:  { ...Typography.button, color: "#fff", fontSize: 16 },

  legalTxt: { ...Typography.caption, color: Colors.muted, textAlign: "center" },
  consentRow: { alignItems: "flex-start", gap: Spacing.sm, paddingVertical: Spacing.xs },
  consentBox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: Colors.border, alignItems: "center", justifyContent: "center", marginTop: 1 },
  consentBoxOn: { borderColor: Colors.accent, backgroundColor: Colors.accent },
  consentCheck: { color: "#fff", fontSize: 14, fontWeight: "800" },
  consentTxt: { ...Typography.caption, color: Colors.sub, flex: 1 },
  legalLink: { color: Colors.accent, fontWeight: "700" },

  confirmRoot:    { justifyContent: "center", alignItems: "center", paddingHorizontal: Spacing.lg, gap: Spacing.lg },
  confirmLangRow: { flexDirection: "row", gap: 6, marginBottom: Spacing.sm },
  langBtn:        { paddingHorizontal: 14, paddingVertical: 6, borderRadius: BorderRadius.full, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  langBtnOn:      { backgroundColor: Colors.accent, borderColor: Colors.accent },
  langTxt:        { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  langTxtOn:      { color: "#fff" },
  mailIconWrap:   { position: "relative", alignItems: "center", justifyContent: "center", marginBottom: Spacing.sm },
  mailIcon:       { fontSize: 72 },
  mailGlow:       { position: "absolute", width: 100, height: 100, borderRadius: 50, backgroundColor: Colors.accentGlow, zIndex: -1 },
  confirmTitle:   { fontSize: 26, fontWeight: "900", color: Colors.text, letterSpacing: -0.5, textAlign: "center" },
  confirmCard:    { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.border, gap: Spacing.sm, width: "100%" },
  confirmMsg:     { ...Typography.body, color: Colors.text, lineHeight: 22, textAlign: "center" },
  confirmHint:    { ...Typography.caption, color: Colors.muted, textAlign: "center" },
  backBtn:        { width: "100%", backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", shadowColor: Colors.accent, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 6 },
  backTxt:        { ...Typography.button, color: "#fff", fontSize: 16 },
  rtl:            { textAlign: "right", writingDirection: "rtl" },
  // For text centered regardless of language (companionCard* below) — RTL
  // still needs writingDirection for correct Arabic shaping, but must NOT
  // also flip textAlign to "right" the way `rtl` does, or a centered line
  // shifts to the reading-direction edge instead of staying centered.
  centerRtl:      { writingDirection: "rtl" },

  profileContent: { paddingHorizontal: Spacing.md, paddingBottom: 60, gap: Spacing.lg },

  avatarSection: { position: "relative", alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.md },
  avatarRow:     { alignItems: "center", gap: Spacing.lg },
  avatarRing:    { width: 92, height: 92, borderRadius: 46, padding: 3, backgroundColor: Colors.accent, justifyContent: "center", alignItems: "center", shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 20, elevation: 8 },
  avatarCircle:  { width: 86, height: 86, borderRadius: 43, backgroundColor: Colors.surfaceHigh, justifyContent: "center", alignItems: "center", overflow: "hidden" },
  avatarUploadOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", alignItems: "center" },
  avatarEditBadge: { position: "absolute", bottom: -2, right: -2, width: 28, height: 28, borderRadius: 14, backgroundColor: Colors.accent, borderWidth: 2, borderColor: Colors.bg, justifyContent: "center", alignItems: "center" },
  avatarEditIcon:  { fontSize: 12 },
  displayName:   { fontSize: 24, fontWeight: "800", color: Colors.text, letterSpacing: -0.5 },
  handle:        { ...Typography.body, color: Colors.muted },
  followCountsRow: { alignItems: "center", gap: 6, marginTop: 2 },
  followCounts:  { ...Typography.body, color: Colors.sub, fontWeight: "600" },
  followCountsDot: { ...Typography.body, color: Colors.muted },

  bioSection:    { width: "100%", gap: 6, marginTop: Spacing.sm },
  bioHeaderRow:  { alignItems: "center", justifyContent: "space-between" },
  bioCounter:    { ...Typography.caption, color: Colors.muted },
  bioInput: {
    ...Typography.body,
    color: Colors.text,
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    minHeight: 60,
    textAlignVertical: "top",
  },
  bioSaveBtn: {
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 8,
    minWidth: 90,
    alignItems: "center",
    justifyContent: "center",
  },
  bioSaveBtnTxt: { ...Typography.button, color: "#fff" },

  rankLine: { ...Typography.label, color: Colors.accent, fontWeight: "800", marginTop: 2 },
  nextLevelLine: { ...Typography.caption, color: Colors.muted, marginTop: 2 },

  // Companion UX pass — the new prominent companion identity card between
  // the avatar/name/bio block and the stats row. Purple-based (VISUAL
  // RULE: "kein neues Farbsystem") with the companion's own accent color
  // only on the small bits meant to carry its personality (progress fill,
  // name-adjacent accents come from the Companion art itself, not new
  // chrome) — the card shell stays neutral surface/border like every
  // other card on this screen, so it supports the companion rather than
  // competing with it.
  companionCard: {
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.accent + "30",
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    gap: 4,
  },
  companionCardPortrait: { marginBottom: Spacing.xs },
  companionCardName: { ...Typography.h3, color: Colors.text, fontWeight: "800", textAlign: "center" },
  companionCardHint: { ...Typography.caption, color: Colors.muted, textAlign: "center", marginTop: 2, marginBottom: Spacing.sm, lineHeight: 17 },
  companionCardProgress: { width: "80%", gap: 4 },
  companionCardProgressTrack: { height: 5, borderRadius: 3, backgroundColor: Colors.surfaceHigh, overflow: "hidden", width: "100%" },
  companionCardProgressFill: { height: "100%", borderRadius: 3 },
  companionCardProgressTxt: { ...Typography.label, color: Colors.muted, textAlign: "center" },
  companionCardMaxTxt: { marginTop: 4, fontWeight: "700", color: Colors.amber },

  divider: { height: 1, backgroundColor: Colors.border, marginVertical: Spacing.md },

  statsRow: { flexDirection: "row", gap: Spacing.sm },
  statCard:  { flex: 1, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingVertical: Spacing.md, alignItems: "center", gap: 2, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  statVal:   { fontSize: 26, fontWeight: "900", color: Colors.text, letterSpacing: -1 },
  statLbl:   { ...Typography.caption, color: Colors.muted, textAlign: "center" },


  sammlungSection: { marginTop: Spacing.lg },
  tileRow: { gap: Spacing.sm },
  tile: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: Spacing.md,
    alignItems: "center",
    gap: 4,
    overflow: "hidden",
  },
  tileFlourish: { position: "absolute", bottom: -14, fontSize: 48, opacity: 0.15 },
  tileIcon: { fontSize: 22 },
  tileLabel: { ...Typography.caption, fontWeight: "700" },

  historySection:    { marginTop: Spacing.lg },
  historyEmptyCard:  { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.lg, alignItems: "center" },
  historyEmptyTxt:   { ...Typography.body, color: Colors.muted, textAlign: "center" },
  // Compact summary card (UX pass, 2026-09-23) — replaces the old inline
  // per-answer list (now app/my-answers.tsx): just a count + a one-line
  // preview of the newest answer, the whole card tappable through to the
  // full list.
  historySummaryCard: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.xl,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.lg, gap: 6,
  },
  historySummaryRow: { alignItems: "center", justifyContent: "space-between" },
  historySummaryCount: { ...Typography.body, fontWeight: "800", color: Colors.text },
  historySummaryChevron: { fontSize: 18, color: Colors.muted },
  historySummaryPreview: { ...Typography.caption, color: Colors.muted, fontStyle: "italic" },

  settingsRow: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    marginTop: Spacing.lg,
  },
  settingsRowInner: { alignItems: "center", justifyContent: "space-between" },
  settingsRowLabel: { ...Typography.body, color: Colors.text, fontWeight: "700" },
  settingsRowChevron: { fontSize: 20, color: Colors.muted },
});
