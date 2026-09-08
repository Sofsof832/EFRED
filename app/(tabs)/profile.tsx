import React, { useState, useEffect, useRef } from "react";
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
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, Typography, BorderRadius } from "../../constants/design";
import { auth, supabase, social, answers as answersApi, journeys as journeysApi, type UserBadge } from "../../lib/supabase";
import { useLangStore, useAuthStore, useProgressStore, type User } from "../../store";
import { translations, LANGS, type Lang } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { Avatar } from "../../components/Avatar";
import { CompanionShowcase } from "../../components/CompanionShowcase";
import { CompanionXPRing } from "../../components/CompanionXPRing";
import { BadgesShowcase } from "../../components/BadgesShowcase";
import { SectionHeaderLine } from "../../components/SectionHeaderLine";
import { rankForLevel } from "../../lib/ranks";
import { xpForLevel } from "../../lib/leveling";
import { useOwnCompanion } from "../../lib/useOwnCompanion";
import { showAlert } from "../../lib/alert";
import { RESET_PASSWORD_REDIRECT_URL } from "../../lib/deepLinks";
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from "../../lib/legal";
import { ReactionBar } from "../../components/ReactionBar";
import { CommentSection } from "../../components/CommentSection";

const HISTORY_STYLE_META: Record<string, { emoji: string; color: string }> = {
  funny:   { emoji: "😂", color: Colors.amber },
  honest:  { emoji: "💙", color: "#0F766E" },
  brave:   { emoji: "🔥", color: Colors.red },
  empathy: { emoji: "🤝", color: Colors.accent },
};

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
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  // Stats row (XP, Serie) derives from useProgressStore — synced from
  // users.xp/level/streak_days (see setFromDB in store/index.ts) — so it
  // can never disagree with the public profile's Supabase-backed numbers.
  const {
    xp: totalScore, level, streakDays,
    pendingEvolution, setPendingEvolution, pendingWin, setPendingWin,
  } = useProgressStore();

  const [showcaseVisible, setShowcaseVisible] = useState(false);
  const [badgesVisible, setBadgesVisible] = useState(false);

  // Dominant companion + its own progression stage (independent of player
  // level — see lib/useOwnCompanion.ts), for the small ring next to the
  // account avatar below.
  const { companion, companionStage, refetch: refetchCompanion } = useOwnCompanion();
  // Progress toward the NEXT level, not a flat xp % xpPerLevel — the curve
  // isn't uniform per level (see lib/leveling.ts's LEVEL_ANCHORS), so the
  // fraction has to be relative to this level's own start/end thresholds.
  const levelStartXp = xpForLevel(level);
  const levelEndXp = xpForLevel(level + 1);
  const levelXpProgress = levelEndXp > levelStartXp
    ? (totalScore - levelStartXp) / (levelEndXp - levelStartXp)
    : 0;

  const [phase,    setPhase]    = useState<Phase>("loading");
  const [mode,     setMode]     = useState<AuthMode>("login");
  const [profile,  setProfile]  = useState<UserProfile | null>(null);
  const [followerCount, setFollowerCount]   = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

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
  const [error,          setError]          = useState<string | null>(null);
  const [busy,           setBusy]           = useState(false);
  const [confirmedEmail, setConfirmedEmail] = useState("");

  // Profile no longer has a standalone companion display to animate a
  // reaction on (see components/CompanionShowcase.tsx for the collection
  // view instead) — these one-shot flags are still consumed here (their
  // designated consumer, per store/index.ts) so they don't linger, but no
  // longer trigger a visible reaction.
  useEffect(() => {
    if (!pendingEvolution || phase !== "profile") return;
    setPendingEvolution(false);
  }, [pendingEvolution, phase, setPendingEvolution]);

  useEffect(() => {
    if (!pendingWin || phase !== "profile") return;
    setPendingWin(false);
  }, [pendingWin, phase, setPendingWin]);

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

  // Answer history list — real backend rows (see OwnAnswer above), so each
  // card has a real answers.id to give CommentSection/ReactionBar.
  const [ownAnswers, setOwnAnswers] = useState<OwnAnswer[]>([]);
  const [ownAnswersLoading, setOwnAnswersLoading] = useState(true);
  const fetchOwnAnswers = async (isCancelled: () => boolean = () => false) => {
    try {
      const rows = await answersApi.getOwnHistory(20);
      if (isCancelled()) return;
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
      if (!isCancelled()) setOwnAnswers([]);
    }
  };
  useEffect(() => {
    let cancelled = false;
    if (!profile?.id) { setOwnAnswers([]); setOwnAnswersLoading(false); return; }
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
    setBusy(true);
    setError(null);
    try {
      await auth.signUp(email.trim(), password, username.trim());
      setConfirmedEmail(email.trim());
      setPhase("confirm");
    } catch (e: any) {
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
    const canSubmit = email.trim() && password && (!isSignup || username.trim());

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
            progress={companion ? levelXpProgress : 0}
            size={90}
          />
        </View>
        <Text style={styles.displayName}>{p.display_name ?? p.username}</Text>
        <Text style={styles.handle}>@{p.username}</Text>
        <Text style={[styles.rankLine, isRtl && styles.rtl]}>
          {t.ranks.titles[rankForLevel(level)]} · {t.player.levelLabel} {level}
        </Text>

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
      <BadgesShowcase
        visible={badgesVisible}
        onClose={() => setBadgesVisible(false)}
        lang={lang}
        badges={badges}
      />

      {/* ── Answer history ───────────────────────────────── */}
      <View style={styles.historySection}>
        <SectionHeaderLine emoji="📝" label={t.profile.historyTitle} color={Colors.pink} isRtl={isRtl} />

        {ownAnswersLoading ? (
          <ActivityIndicator size="small" color={Colors.accent} style={{ marginVertical: Spacing.md }} />
        ) : ownAnswers.length === 0 ? (
          <View style={styles.historyEmptyCard}>
            <Text style={[styles.historyEmptyTxt, isRtl && styles.rtl]}>{t.profile.historyEmpty}</Text>
          </View>
        ) : (
          ownAnswers.map((entry) => {
            const styleKey = entry.style ?? "";
            const meta = HISTORY_STYLE_META[styleKey] ?? { emoji: "💭", color: Colors.muted };
            const styleLabel = (t.common.styles as Record<string, string>)[styleKey] ?? styleKey;
            const dateLabel = new Date(entry.created_at).toLocaleDateString(
              lang === "AR" ? "ar" : lang === "DE" ? "de" : "en",
              { day: "2-digit", month: "short" }
            );
            return (
              <View key={entry.id} style={styles.historyCard}>
                {!!entry.question && (
                  <Text style={[styles.historyQuestion, isRtl && styles.rtl]} numberOfLines={2}>
                    {entry.question}
                  </Text>
                )}
                <Text style={[styles.historyAnswer, isRtl && styles.rtl]} numberOfLines={3}>
                  {entry.text}
                </Text>
                <View style={[styles.historyMetaRow, flexRow(isRtl)]}>
                  <View style={[styles.historyStyleBadge, { backgroundColor: meta.color + "22" }]}>
                    <Text style={styles.historyStyleEmoji}>{meta.emoji}</Text>
                    <Text style={[styles.historyStyleTxt, { color: meta.color }]}>{styleLabel}</Text>
                  </View>
                  <View style={[styles.historyMetaRight, flexRow(isRtl)]}>
                    {entry.is_winner && <Text style={styles.historyTrophy}>🏆</Text>}
                    <Text style={styles.historyDate}>{dateLabel}</Text>
                  </View>
                </View>
                {/* isOwn is always true here — every row in this list is the
                    signed-in user's own answer, so ReactionBar always
                    renders null (see components/ReactionBar.tsx). Mounted
                    anyway for the same footer shape as feed.tsx/index.tsx's
                    answer cards. */}
                <ReactionBar answerId={entry.id} isRtl={isRtl} isOwn />
                {/* Every answer on this screen is the signed-in player's
                    own — commenting on your own answer is allowed, same as
                    everywhere else CommentSection is mounted. */}
                <CommentSection answerId={entry.id} isRtl={isRtl} startExpanded={false} readOnly={false} />
              </View>
            );
          })
        )}
      </View>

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
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: Colors.bg },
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
  historyCard:       { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, marginBottom: Spacing.sm, gap: 6 },
  historyQuestion:   { ...Typography.caption, color: Colors.muted },
  historyAnswer:     { ...Typography.body, color: Colors.text, fontWeight: "700", lineHeight: 20 },
  historyMetaRow:    { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 2 },
  historyStyleBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  historyStyleEmoji: { fontSize: 12 },
  historyStyleTxt:   { fontSize: 11, fontWeight: "700" },
  historyMetaRight:  { flexDirection: "row", alignItems: "center", gap: 6 },
  historyDate:       { ...Typography.caption, color: Colors.muted },
  historyTrophy:     { fontSize: 14 },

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
