import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Animated,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Switch,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { Colors, Spacing, Typography, BorderRadius, type StyleKey } from "../../constants/design";
import { auth, supabase, social, answers as answersApi, journeys as journeysApi, type UserBadge } from "../../lib/supabase";
import { useLangStore, useAuthStore, useProgressStore, useNotificationStore, useSoundStore, type User } from "../../store";
import { translations, LANGS, type Lang } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { xpForLevel } from "../../lib/leveling";
import { Avatar } from "../../components/Avatar";
import { Companion, CompanionEgg, type CompanionHandle } from "../../components/Companion";
import { CompanionShowcase } from "../../components/CompanionShowcase";
import { useOwnCompanion } from "../../lib/useOwnCompanion";
import { rankForLevel } from "../../lib/ranks";
import { requestPermissionAndEnable, setDailyReminderEnabled } from "../../lib/notifications";
import { showAlert } from "../../lib/alert";
import { ReactionBar } from "../../components/ReactionBar";
import { CommentSection } from "../../components/CommentSection";

const HISTORY_STYLE_META: Record<string, { emoji: string; color: string }> = {
  funny:   { emoji: "😂", color: Colors.amber },
  honest:  { emoji: "💙", color: "#0F766E" },
  brave:   { emoji: "🔥", color: Colors.red },
  empathy: { emoji: "🤝", color: Colors.accent },
};

// ── Types ──────────────────────────────────────────────────────
type Phase    = "loading" | "auth" | "confirm" | "profile";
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
  // Stats grid (Level, Streak, Antworten) and the XP bar all derive from
  // useProgressStore — synced from users.xp/level/streak_days/total_answers
  // (see setFromDB in store/index.ts) — so they can never disagree with the
  // public profile's Supabase-backed numbers. answerHistory is kept only
  // for the answer-list cards below (and for totalWins, which Supabase
  // doesn't track per-round).
  const answerHistory = useAuthStore((s) => s.answerHistory);
  const {
    xp: totalScore, level, streakDays, totalAnswers,
    pendingEvolution, setPendingEvolution, pendingWin, setPendingWin,
  } = useProgressStore();
  const totalWins     = answerHistory.filter((e) => e.won).length;
  const nextLevelXp   = xpForLevel(level + 1);

  // Both which companion and its stage now come from useOwnCompanion's own
  // DB-backed get_style_counts fetch (with a local answerHistory fallback
  // for guests / while that fetch is in flight) — the same RPC
  // components/CompanionShowcase.tsx uses, so this headline always matches
  // the showcase modal for the same companion.
  const { companion, companionStage } = useOwnCompanion();
  const langKey = lang.toLowerCase() as "de" | "ar" | "en";
  const companionRef = useRef<CompanionHandle>(null);
  const [showcaseVisible, setShowcaseVisible] = useState(false);

  // ── Settings: daily reminder toggle ──
  const dailyReminderEnabled = useNotificationStore((s) => s.dailyReminderEnabled);
  const [reminderToggleBusy, setReminderToggleBusy] = useState(false);

  const handleToggleReminder = async (value: boolean) => {
    setReminderToggleBusy(true);
    try {
      if (value) {
        const granted = await requestPermissionAndEnable(lang);
        if (!granted) showAlert("", t.notifications.permissionDeniedMsg);
      } else {
        await setDailyReminderEnabled(false, lang);
      }
    } catch (err) {
      console.error("[Profile] toggle daily reminder failed:", err);
    } finally {
      setReminderToggleBusy(false);
    }
  };

  // ── Settings: comment/reaction push notifications toggle (default ON
  // server-side — see supabase/sql/notify_engagement.sql) ──
  const [engagementToggleBusy, setEngagementToggleBusy] = useState(false);
  const handleToggleEngagementNotify = async (value: boolean) => {
    const previous = profile?.notify_on_engagement ?? true;
    setEngagementToggleBusy(true);
    setProfile((prev) => (prev ? { ...prev, notify_on_engagement: value } : prev));
    try {
      await auth.setNotifyOnEngagement(value);
    } catch (err) {
      console.error("[Profile] toggle engagement notifications failed:", err);
      setProfile((prev) => (prev ? { ...prev, notify_on_engagement: previous } : prev));
    } finally {
      setEngagementToggleBusy(false);
    }
  };

  // ── Settings: sound effects toggle ──
  const soundEffectsEnabled = useSoundStore((s) => s.soundEffectsEnabled);
  const setSoundEffectsEnabled = useSoundStore((s) => s.setSoundEffectsEnabled);

  const [phase,    setPhase]    = useState<Phase>("loading");
  const [mode,     setMode]     = useState<AuthMode>("login");
  const [profile,  setProfile]  = useState<UserProfile | null>(null);
  const [followerCount, setFollowerCount]   = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);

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

  const xpAnim = useRef(new Animated.Value(0)).current;

  // 'evolve' reaction: fired once by app/_layout.tsx detecting a level
  // increase since this device's last session (see pendingEvolution's
  // definition in store/index.ts). Consumed here since this is where the
  // mounted Companion instance actually lives.
  useEffect(() => {
    // Only consume the flag once the Companion is actually mounted (profile
    // phase + a resolved companion) — otherwise the ref is still null and
    // the reaction would be silently dropped instead of shown next visit.
    if (!pendingEvolution || phase !== "profile" || !companion) return;
    companionRef.current?.triggerReaction("evolve");
    setPendingEvolution(false);
  }, [pendingEvolution, phase, companion, setPendingEvolution]);

  // 'win' reaction: fired by Home/Solo/Party the instant the local player's
  // own answer is revealed as a winner — profile.tsx is usually *not*
  // mounted at that moment (the player is on the play screen), so this
  // reads the same durable pendingWin flag those screens set, exactly like
  // pendingEvolution above, instead of watching answerHistory (which would
  // only fire if Profile happened to already be mounted in the background).
  useEffect(() => {
    if (!pendingWin || phase !== "profile" || !companion) return;
    companionRef.current?.triggerReaction("win");
    setPendingWin(false);
  }, [pendingWin, phase, companion, setPendingWin]);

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
  useEffect(() => {
    let cancelled = false;
    if (!profile?.id) { setFollowerCount(0); setFollowingCount(0); return; }
    (async () => {
      try {
        const [followers, following] = await Promise.all([
          social.getFollowers(profile.id),
          social.getFollowing(profile.id),
        ]);
        if (cancelled) return;
        setFollowerCount(followers);
        setFollowingCount(following);
      } catch {
        // Best-effort; counts just keep their previous values.
      }
    })();
    return () => { cancelled = true; };
  }, [profile?.id]);

  // Journey badges — see components/JourneyCard.tsx / supabase/sql/
  // category_journeys.sql. Refetched whenever profile?.id changes (same
  // trigger as followers/following above), which also covers coming back
  // here right after completing a journey elsewhere in the same session.
  const [badges, setBadges] = useState<UserBadge[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (!profile?.id) { setBadges([]); return; }
    journeysApi.getBadges()
      .then((rows) => { if (!cancelled) setBadges(rows); })
      .catch((err) => {
        console.error("[Profile] getBadges failed:", err);
        if (!cancelled) setBadges([]);
      });
    return () => { cancelled = true; };
  }, [profile?.id]);

  // Answer history list — real backend rows (see OwnAnswer above), not the
  // local answerHistory store, so each card has a real answers.id to give
  // CommentSection/ReactionBar. Everything else on this screen (streak,
  // totalWins, the XP bar effect below) still reads answerHistory
  // unchanged; only this list's rendering swaps source.
  const [ownAnswers, setOwnAnswers] = useState<OwnAnswer[]>([]);
  const [ownAnswersLoading, setOwnAnswersLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    if (!profile?.id) { setOwnAnswers([]); setOwnAnswersLoading(false); return; }
    (async () => {
      setOwnAnswersLoading(true);
      try {
        const rows = await answersApi.getOwnHistory(20);
        if (cancelled) return;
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
        if (!cancelled) setOwnAnswers([]);
      } finally {
        if (!cancelled) setOwnAnswersLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [profile?.id, lang]);

  // Bar fill tracks the local totalScore/level (not Supabase) — re-animates
  // whenever answerHistory changes, e.g. right after a new answer is added.
  useEffect(() => {
    if (phase !== "profile") return;
    const fill = nextLevelXp > 0 ? Math.min(totalScore / nextLevelXp, 1) : 1;
    xpAnim.setValue(0);
    Animated.timing(xpAnim, {
      toValue: fill,
      duration: 900,
      delay: 200,
      useNativeDriver: false,
    }).start();
  }, [phase, level, totalScore, nextLevelXp]);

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

  const handleLogout = async () => {
    await auth.signOut();
    useAuthStore.getState().resetAuth();
    // Drive phase/profile back to the login screen directly, in the same
    // tick as resetAuth() above — don't wait on the SIGNED_OUT event from
    // supabase.auth.onAuthStateChange (below) to do it. That listener still
    // fires and is harmless (setProfile(null) again, setPhase("auth")
    // again), but it's a separate async callback with no ordering guarantee
    // relative to this handler, and this is the actual sign-out action —
    // it shouldn't depend on an echo of itself to reach a consistent state.
    setProfile(null);
    setPhase("auth");
    setEmail("");
    setPassword("");
    setUsername("");
    setMode("login");
  };

  // ── Avatar upload ────────────────────────────────────────────
  const handlePickAvatar = async () => {
    if (!profile?.id || avatarUploading) return;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return;

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
      });
      if (result.canceled) return;
      const base64 = result.assets?.[0]?.base64;
      if (!base64) return;

      setAvatarUploading(true);
      const url = await auth.uploadAvatar(profile.id, base64);
      setProfile((prev) => (prev ? { ...prev, avatar_url: url } : prev));
      const current = useAuthStore.getState().user;
      if (current) useAuthStore.getState().setUser({ ...current, avatar_url: url });
    } catch {
      Alert.alert(t.profile.avatarUploadFailedMsg);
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

  // ── Delete account ───────────────────────────────────────────
  const handleDeleteAccount = () => {
    Alert.alert(
      t.profile.deleteAccountConfirmTitle,
      t.profile.deleteAccountConfirmMsg,
      [
        { text: t.profile.deleteAccountCancelBtn, style: "cancel" },
        {
          text: t.profile.deleteAccountConfirmBtn,
          style: "destructive",
          onPress: async () => {
            setDeleting(true);
            try {
              await auth.deleteAccount();
              await auth.signOut();
              useAuthStore.getState().resetAuth();
              router.replace("/onboarding");
            } catch {
              Alert.alert(t.profile.deleteAccountConfirmTitle, t.profile.deleteAccountFailedMsg);
            } finally {
              setDeleting(false);
            }
          },
        },
      ]
    );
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

          <Text style={[styles.legalTxt, isRtl && styles.rtl]}>{t.profile.legalText}</Text>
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
  // Identity (name/handle/avatar) still comes from Supabase (`p`); every
  // stat below comes from the local answerHistory computed above.
  const p = profile;

  const xpWidth = xpAnim.interpolate({
    inputRange:  [0, 1],
    outputRange: ["0%", "100%"],
  });

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.profileContent, { paddingTop: insets.top + 16 }]}
      showsVerticalScrollIndicator={false}
    >
      {/* ── Avatar + identity ─────────────────────────────── */}
      <View style={styles.avatarSection}>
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
        <Text style={styles.displayName}>{p.display_name ?? p.username}</Text>
        <Text style={styles.handle}>@{p.username}</Text>
        <Text style={[styles.followCounts, isRtl && styles.rtl]}>
          {followerCount} {t.player.followersLabel} · {followingCount} {t.player.followingLabel}
        </Text>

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

      {/* ── Level + XP bar ───────────────────────────────── */}
      <View style={styles.xpCard}>
        <View style={[styles.xpHeader, flexRow(isRtl)]}>
          <View style={[styles.levelRow, flexRow(isRtl)]}>
            <View style={[styles.levelBadge, flexRow(isRtl)]}>
              <Text style={styles.levelIcon}>⚡</Text>
              <Text style={styles.levelTxt}>Level {level}</Text>
            </View>
            <View style={[styles.scoreBadge, flexRow(isRtl)]}>
              <Text style={styles.scoreIcon}>🏆</Text>
              <Text style={styles.scoreTxt}>{totalScore.toLocaleString()}</Text>
              <Text style={styles.scoreLbl}>{t.profile.totalScore}</Text>
            </View>
          </View>
          <Text style={styles.xpNumbers}>
            {totalScore.toLocaleString()} / {nextLevelXp.toLocaleString()} XP
          </Text>
        </View>
        <View style={styles.xpTrack}>
          <Animated.View style={[styles.xpFill, { width: xpWidth }]} />
        </View>
        <Text style={[styles.xpHint, isRtl && styles.rtl]}>
          {t.profile.xpHint(nextLevelXp - totalScore, level + 1)}
        </Text>
      </View>

      {/* ── Soul companion ───────────────────────────────── */}
      <View style={styles.companionSection}>
        {companion ? (
          <>
            <Companion ref={companionRef} type={companion.id} stage={companionStage} size={140} />
            <Text style={[styles.companionName, isRtl && styles.rtl]}>
              {t.companion.stageLine(companion.stageNames[langKey][companionStage - 1], companionStage)}
            </Text>
          </>
        ) : (
          <>
            <CompanionEgg size={140} />
            <Text style={[styles.companionName, isRtl && styles.rtl]}>{t.companion.eggHint}</Text>
          </>
        )}
      </View>

      {/* ── Stats grid ───────────────────────────────────── */}
      <View style={styles.statsGrid}>
        <View style={[styles.statCard, styles.statCardAccent]}>
          <Text style={styles.statIcon}>🏆</Text>
          <Text style={styles.statVal}>{level}</Text>
          <Text style={styles.statLbl}>Level</Text>
          <Text style={styles.rankTitle}>{t.ranks.titles[rankForLevel(level)]}</Text>
        </View>

        <View style={[styles.statCard, streakDays > 0 && styles.statCardAmber]}>
          <Text style={styles.statIcon}>🔥</Text>
          <Text style={[styles.statVal, streakDays > 0 && styles.statValAmber]}>{streakDays}</Text>
          <Text style={styles.statLbl}>
            {streakDays === 1 ? t.profile.streakSingular : t.profile.streakPlural}
          </Text>
        </View>

        <View style={styles.statCard}>
          <Text style={styles.statIcon}>💬</Text>
          <Text style={styles.statVal}>{totalAnswers}</Text>
          <Text style={styles.statLbl}>{t.profile.answersLabel}</Text>
        </View>

        <View style={styles.statCard}>
          <Text style={styles.statIcon}>⭐</Text>
          <Text style={styles.statVal}>{totalWins}</Text>
          <Text style={styles.statLbl}>{t.profile.winsLabel}</Text>
        </View>
      </View>

      {/* ── Companion showcase entry point ──────────────────── */}
      <TouchableOpacity
        style={styles.showcaseBtn}
        onPress={() => setShowcaseVisible(true)}
        activeOpacity={0.85}
      >
        <View style={[styles.showcaseBtnRow, flexRow(isRtl)]}>
          <Text style={styles.showcaseBtnIcon}>✨</Text>
          <Text style={styles.showcaseBtnTxt}>{t.companion.showcaseBtn}</Text>
        </View>
      </TouchableOpacity>

      <CompanionShowcase
        visible={showcaseVisible}
        onClose={() => setShowcaseVisible(false)}
        lang={lang}
      />

      {/* ── Badges: earned journey badges (components/JourneyCard.tsx) ── */}
      <View style={styles.badgesSection}>
        <Text style={[styles.sectionTitle, isRtl && styles.rtl]}>{t.badges.sectionTitle}</Text>
        {badges.length === 0 ? (
          <Text style={[styles.badgesEmptyTxt, isRtl && styles.rtl]}>{t.badges.emptyMsg}</Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.badgesRow, flexRow(isRtl)]}>
            {badges.map((b) => (
              <View key={b.badge_type} style={styles.badgeChip}>
                <Text style={styles.badgeIcon}>{b.icon}</Text>
                <Text style={[styles.badgeTitle, isRtl && styles.rtl]} numberOfLines={2}>
                  {lang === "DE" ? b.title_de : lang === "AR" ? b.title_ar : b.title_en ?? b.title_de}
                </Text>
              </View>
            ))}
          </ScrollView>
        )}
      </View>

      {/* ── Einstellungen: sound + daily reminder ──────────── */}
      {/* Grouped under one clearly-titled section and placed above the
          (up to 20-card-long) answer history — previously these two
          toggles sat at the very bottom of the scroll, past history,
          leaderboard, and submit-question, effectively undiscoverable. */}
      <View style={styles.settingsSection}>
        <Text style={[styles.sectionTitle, isRtl && styles.rtl]}>{t.profile.settingsSectionTitle}</Text>

        <View style={styles.settingsCard}>
          <View style={[styles.settingsRow, flexRow(isRtl)]}>
            <View style={styles.settingsTextWrap}>
              <Text style={[styles.settingsLabel, isRtl && styles.rtl]}>{t.notifications.settingsLabel}</Text>
              <Text style={[styles.settingsHint, isRtl && styles.rtl]}>{t.notifications.settingsHint}</Text>
            </View>
            {reminderToggleBusy ? (
              <ActivityIndicator size="small" color={Colors.accent} />
            ) : (
              <Switch
                value={dailyReminderEnabled}
                onValueChange={handleToggleReminder}
                trackColor={{ false: Colors.border, true: Colors.accent }}
                thumbColor="#fff"
              />
            )}
          </View>
        </View>

        <View style={styles.settingsCard}>
          <View style={[styles.settingsRow, flexRow(isRtl)]}>
            <View style={styles.settingsTextWrap}>
              <Text style={[styles.settingsLabel, isRtl && styles.rtl]}>{t.notifications.engagementSettingsLabel}</Text>
              <Text style={[styles.settingsHint, isRtl && styles.rtl]}>{t.notifications.engagementSettingsHint}</Text>
            </View>
            {engagementToggleBusy ? (
              <ActivityIndicator size="small" color={Colors.accent} />
            ) : (
              <Switch
                value={profile?.notify_on_engagement ?? true}
                onValueChange={handleToggleEngagementNotify}
                trackColor={{ false: Colors.border, true: Colors.accent }}
                thumbColor="#fff"
              />
            )}
          </View>
        </View>

        <View style={styles.settingsCard}>
          <View style={[styles.settingsRow, flexRow(isRtl)]}>
            <View style={styles.settingsTextWrap}>
              <Text style={[styles.settingsLabel, isRtl && styles.rtl]}>{t.sound.settingsLabel}</Text>
              <Text style={[styles.settingsHint, isRtl && styles.rtl]}>{t.sound.settingsHint}</Text>
            </View>
            <Switch
              value={soundEffectsEnabled}
              onValueChange={setSoundEffectsEnabled}
              trackColor={{ false: Colors.border, true: Colors.accent }}
              thumbColor="#fff"
            />
          </View>
        </View>
      </View>

      {/* ── Answer history ───────────────────────────────── */}
      <View style={styles.historySection}>
        <Text style={[styles.sectionTitle, isRtl && styles.rtl]}>{t.profile.historyTitle}</Text>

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
                    own — readOnly hides the input, they can still read
                    what others left. */}
                <CommentSection answerId={entry.id} isRtl={isRtl} startExpanded={false} readOnly />
              </View>
            );
          })
        )}
      </View>

      {/* ── Friends leaderboard entry point ─────────────────── */}
      <TouchableOpacity
        style={styles.leaderboardBtn}
        onPress={() => router.push("/leaderboard")}
        activeOpacity={0.85}
      >
        <Text style={styles.leaderboardBtnTxt}>{t.leaderboard.entryPoint}</Text>
      </TouchableOpacity>

      {/* ── Community question submission entry point ───────── */}
      <TouchableOpacity
        style={styles.showcaseBtn}
        onPress={() => router.push("/submit-question")}
        activeOpacity={0.85}
      >
        <View style={[styles.showcaseBtnRow, flexRow(isRtl)]}>
          <Text style={styles.showcaseBtnTxt}>{t.profile.submitQuestionBtn}</Text>
        </View>
      </TouchableOpacity>

      {/* ── Logout ───────────────────────────────────────── */}
      <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
        <Text style={styles.logoutTxt}>{t.profile.logout}</Text>
      </TouchableOpacity>

      {/* ── Delete account ──────────────────────────────────── */}
      <TouchableOpacity
        style={styles.deleteBtn}
        onPress={handleDeleteAccount}
        activeOpacity={0.7}
        disabled={deleting}
      >
        {deleting
          ? <ActivityIndicator size="small" color={Colors.red} />
          : <Text style={styles.deleteBtnTxt}>{t.profile.deleteAccountBtn}</Text>
        }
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
  errorBox:   { backgroundColor: Colors.redDim, borderRadius: BorderRadius.md, padding: Spacing.sm, borderWidth: 1, borderColor: Colors.red },
  errorTxt:   { ...Typography.caption, color: Colors.red },
  submitBtn:  { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", shadowColor: Colors.accent, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 6 },
  submitBtnOff:{ opacity: 0.35, shadowOpacity: 0 },
  submitTxt:  { ...Typography.button, color: "#fff", fontSize: 16 },

  legalTxt: { ...Typography.caption, color: Colors.muted, textAlign: "center" },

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

  avatarSection: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.md },
  avatarRing:    { width: 92, height: 92, borderRadius: 46, padding: 3, backgroundColor: Colors.accent, justifyContent: "center", alignItems: "center", shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 20, elevation: 8 },
  avatarCircle:  { width: 86, height: 86, borderRadius: 43, backgroundColor: Colors.surfaceHigh, justifyContent: "center", alignItems: "center", overflow: "hidden" },
  avatarUploadOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", alignItems: "center" },
  avatarEditBadge: { position: "absolute", bottom: -2, right: -2, width: 28, height: 28, borderRadius: 14, backgroundColor: Colors.accent, borderWidth: 2, borderColor: Colors.bg, justifyContent: "center", alignItems: "center" },
  avatarEditIcon:  { fontSize: 12 },
  displayName:   { fontSize: 24, fontWeight: "800", color: Colors.text, letterSpacing: -0.5 },
  handle:        { ...Typography.body, color: Colors.muted },
  followCounts:  { ...Typography.body, color: Colors.sub, fontWeight: "600", marginTop: 2 },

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

  xpCard:    { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.border, gap: Spacing.sm },
  xpHeader:  { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 },
  levelRow:  { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  levelBadge:{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: Colors.accentDim, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 1, borderColor: Colors.accent + "55" },
  levelIcon: { fontSize: 14 },
  levelTxt:  { fontSize: 14, fontWeight: "800", color: Colors.accent },
  scoreBadge:{ flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: Colors.amberDim, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 1, borderColor: Colors.amber + "55" },
  scoreIcon: { fontSize: 13 },
  scoreTxt:  { fontSize: 14, fontWeight: "800", color: Colors.amber },
  scoreLbl:  { fontSize: 11, fontWeight: "600", color: Colors.amber, opacity: 0.85 },
  xpNumbers: { ...Typography.caption, color: Colors.muted, fontWeight: "600" },
  xpTrack:   { height: 8, backgroundColor: Colors.surfaceHigh, borderRadius: BorderRadius.full, overflow: "hidden" },
  xpFill:    { height: "100%", backgroundColor: Colors.accent, borderRadius: BorderRadius.full, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.6, shadowRadius: 6 },
  xpHint:    { ...Typography.caption, color: Colors.muted },

  companionSection: { alignItems: "center", gap: Spacing.xs, paddingVertical: Spacing.sm },
  companionName: { ...Typography.body, color: Colors.sub, fontWeight: "700" },

  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  statCard:  { flex: 1, minWidth: "45%", backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, alignItems: "center", gap: 4, borderWidth: 1, borderColor: Colors.border },
  statCardAccent:{ borderColor: Colors.accent + "55", backgroundColor: Colors.accentDim },
  statCardAmber: { borderColor: Colors.amber + "55", backgroundColor: Colors.amberDim },
  statIcon:  { fontSize: 22 },
  statVal:   { fontSize: 28, fontWeight: "900", color: Colors.text, letterSpacing: -1 },
  statValAmber:{ color: Colors.amber },
  statLbl:   { ...Typography.caption, color: Colors.muted, textAlign: "center" },
  rankTitle: { ...Typography.label, color: Colors.accent, fontWeight: "800", textAlign: "center", marginTop: 2 },

  sectionTitle:      { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
  settingsSection:   {},
  historySection:    {},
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

  leaderboardBtn: {
    backgroundColor: Colors.accentDim,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.accent + "55",
    paddingVertical: 14,
    alignItems: "center",
    marginTop: Spacing.lg,
  },
  leaderboardBtnTxt: { ...Typography.button, color: Colors.accent, fontWeight: "800" },

  showcaseBtn: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 14,
    marginTop: Spacing.md,
  },
  showcaseBtnRow: { alignItems: "center", justifyContent: "center", gap: Spacing.sm },
  showcaseBtnIcon: { fontSize: 18 },
  showcaseBtnTxt: { ...Typography.button, color: Colors.text, fontWeight: "800" },

  badgesSection: { marginTop: Spacing.lg },
  badgesEmptyTxt: { ...Typography.caption, color: Colors.muted },
  badgesRow: { gap: Spacing.sm, paddingVertical: 2 },
  badgeChip: {
    width: 84,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    alignItems: "center",
    gap: 4,
  },
  badgeIcon: { fontSize: 26 },
  badgeTitle: { ...Typography.label, color: Colors.sub, textAlign: "center" },

  settingsCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, marginTop: Spacing.md },
  settingsRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.md },
  settingsTextWrap: { flex: 1, gap: 2 },
  settingsLabel: { ...Typography.body, color: Colors.text, fontWeight: "700" },
  settingsHint: { ...Typography.caption, color: Colors.muted },

  logoutBtn: { backgroundColor: Colors.redDim, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: Colors.red + "44", marginTop: Spacing.sm },
  logoutTxt: { ...Typography.button, color: Colors.red },

  deleteBtn:    { paddingVertical: 14, alignItems: "center", marginTop: Spacing.xs },
  deleteBtnTxt: { ...Typography.caption, color: Colors.red, opacity: 0.7, fontWeight: "600" },
});
