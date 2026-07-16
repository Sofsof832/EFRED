# REVIEW_D_screens.md

## app/(tabs)/profile.tsx

```tsx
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
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { Colors, Spacing, Typography, BorderRadius } from "../../constants/design";
import { auth, supabase, social } from "../../lib/supabase";
import { useLangStore, useAuthStore, useProgressStore, computeStreakDays, type AnswerHistoryEntry, type User } from "../../store";
import { translations, LANGS, type Lang } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { xpForLevel, levelForXP } from "../../lib/leveling";
import { Avatar } from "../../components/Avatar";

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
  level?:        number;
  xp?:           number;
  streak_days?:  number;
  total_answers?: number;
  total_wins?:   number;
}

// ── Component ──────────────────────────────────────────────────
export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  // Stats grid (Level, Streak, Antworten, Wins) and the XP bar all derive
  // from this one array — never from Supabase — so they can't disagree
  // with what the answer-history list below actually shows.
  const answerHistory = useAuthStore((s) => s.answerHistory);
  const totalScore    = answerHistory.reduce((sum, e) => sum + e.xp, 0);
  const level         = levelForXP(totalScore);
  const streakDays    = computeStreakDays(answerHistory);
  const totalAnswers  = answerHistory.length;
  const totalWins     = answerHistory.filter((e) => e.won).length;
  const nextLevelXp   = xpForLevel(level + 1);

  const [phase,    setPhase]    = useState<Phase>("loading");
  const [mode,     setMode]     = useState<AuthMode>("login");
  const [profile,  setProfile]  = useState<UserProfile | null>(null);
  const [followerCount, setFollowerCount]   = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [email,          setEmail]          = useState("");
  const [password,       setPassword]       = useState("");
  const [username,       setUsername]       = useState("");
  const [error,          setError]          = useState<string | null>(null);
  const [busy,           setBusy]           = useState(false);
  const [confirmedEmail, setConfirmedEmail] = useState("");

  const xpAnim = useRef(new Animated.Value(0)).current;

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
        useAuthStore.getState().setUser(data as User);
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
    useAuthStore.getState().setUser(null);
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
              useProgressStore.getState().reset();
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
  // Identity (name/handle/avatar) still comes from Supabase (`p`); every
  // stat below comes from the local answerHistory computed above.
  const p = profile!;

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

      {/* ── Stats grid ───────────────────────────────────── */}
      <View style={styles.statsGrid}>
        <View style={[styles.statCard, styles.statCardAccent]}>
          <Text style={styles.statIcon}>🏆</Text>
          <Text style={styles.statVal}>{level}</Text>
          <Text style={styles.statLbl}>Level</Text>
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

      {/* ── Answer history ───────────────────────────────── */}
      <View style={styles.historySection}>
        <Text style={[styles.sectionTitle, isRtl && styles.rtl]}>{t.profile.historyTitle}</Text>

        {answerHistory.length === 0 ? (
          <View style={styles.historyEmptyCard}>
            <Text style={[styles.historyEmptyTxt, isRtl && styles.rtl]}>{t.profile.historyEmpty}</Text>
          </View>
        ) : (
          answerHistory.slice(0, 20).map((entry: AnswerHistoryEntry, i: number) => {
            const meta = HISTORY_STYLE_META[entry.style] ?? { emoji: "💭", color: Colors.muted };
            const styleLabel = (t.common.styles as Record<string, string>)[entry.style] ?? entry.style;
            const dateLabel = new Date(entry.date).toLocaleDateString(
              lang === "AR" ? "ar" : lang === "DE" ? "de" : "en",
              { day: "2-digit", month: "short" }
            );
            return (
              <View key={`${entry.date}-${i}`} style={styles.historyCard}>
                <Text style={[styles.historyQuestion, isRtl && styles.rtl]} numberOfLines={2}>
                  {entry.question}
                </Text>
                <Text style={[styles.historyAnswer, isRtl && styles.rtl]} numberOfLines={3}>
                  {entry.answer}
                </Text>
                <View style={[styles.historyMetaRow, flexRow(isRtl)]}>
                  <View style={[styles.historyStyleBadge, { backgroundColor: meta.color + "22" }]}>
                    <Text style={styles.historyStyleEmoji}>{meta.emoji}</Text>
                    <Text style={[styles.historyStyleTxt, { color: meta.color }]}>{styleLabel}</Text>
                  </View>
                  <View style={[styles.historyMetaRight, flexRow(isRtl)]}>
                    {entry.won && <Text style={styles.historyTrophy}>🏆</Text>}
                    <Text style={styles.historyDate}>{dateLabel}</Text>
                  </View>
                </View>
              </View>
            );
          })
        )}
      </View>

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

  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  statCard:  { flex: 1, minWidth: "45%", backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, alignItems: "center", gap: 4, borderWidth: 1, borderColor: Colors.border },
  statCardAccent:{ borderColor: Colors.accent + "55", backgroundColor: Colors.accentDim },
  statCardAmber: { borderColor: Colors.amber + "55", backgroundColor: Colors.amberDim },
  statIcon:  { fontSize: 22 },
  statVal:   { fontSize: 28, fontWeight: "900", color: Colors.text, letterSpacing: -1 },
  statValAmber:{ color: Colors.amber },
  statLbl:   { ...Typography.caption, color: Colors.muted, textAlign: "center" },

  sectionTitle:      { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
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

  logoutBtn: { backgroundColor: Colors.redDim, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: Colors.red + "44", marginTop: Spacing.sm },
  logoutTxt: { ...Typography.button, color: Colors.red },

  deleteBtn:    { paddingVertical: 14, alignItems: "center", marginTop: Spacing.xs },
  deleteBtnTxt: { ...Typography.caption, color: Colors.red, opacity: 0.7, fontWeight: "600" },
});
```

---

## app/(tabs)/feed.tsx

```tsx
import React, { useEffect, useRef, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet, Animated } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius, StyleColors, type StyleKey } from "../../constants/design";
import { social } from "../../lib/supabase";
import { useLangStore, useAuthStore } from "../../store";
import { translations } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { Avatar } from "../../components/Avatar";

const STYLE_EMOJI: Record<StyleKey, string> = { funny: "😂", honest: "💙", brave: "🔥", empathy: "🤝" };

interface FeedEntry {
  id: string;
  text: string;
  style: string | null;
  created_at: string;
  userId: string | null;
  username: string | null;
  avatarUrl: string | null;
  question: string | null;
}

export default function FeedScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const user = useAuthStore((s) => s.user);

  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState<FeedEntry[]>([]);

  const [toastVisible, setToastVisible] = useState(false);
  const toastAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;
    if (!user) { setEntries([]); setLoading(false); return; }
    (async () => {
      setLoading(true);
      try {
        const rows = await social.getFeed(user.id);
        if (cancelled) return;
        setEntries(
          (rows ?? []).map((row: any) => {
            const q = Array.isArray(row.questions) ? row.questions[0] : row.questions;
            const u = Array.isArray(row.users) ? row.users[0] : row.users;
            return {
              id: row.id,
              text: row.text,
              style: row.style,
              created_at: row.created_at,
              userId: row.user_id ?? null,
              username: u?.username ?? null,
              avatarUrl: u?.avatar_url ?? null,
              question: q?.text_de ?? q?.text_ar ?? null,
            };
          })
        );
      } catch {
        if (!cancelled) setEntries([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  const showToast = () => {
    setToastVisible(true);
    toastAnim.setValue(0);
    Animated.sequence([
      Animated.timing(toastAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.delay(1600),
      Animated.timing(toastAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => setToastVisible(false));
  };

  if (loading) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={Colors.accent} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.header, flexRow(isRtl)]}>
          <Text style={[styles.title, isRtl && styles.rtl]}>{t.tabs.feed}</Text>
          <TouchableOpacity style={styles.searchBtn} onPress={() => router.push("/search")} activeOpacity={0.7}>
            <Text style={styles.searchIcon}>🔍</Text>
          </TouchableOpacity>
        </View>

        {entries.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyIcon}>👥</Text>
            <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.feed.empty}</Text>
          </View>
        ) : (
          entries.map((entry) => {
            const meta = entry.style && (entry.style as StyleKey) in StyleColors
              ? { emoji: STYLE_EMOJI[entry.style as StyleKey], color: StyleColors[entry.style as StyleKey] }
              : { emoji: "💭", color: Colors.muted };
            const styleLabel = entry.style
              ? (t.common.styles as Record<string, string>)[entry.style] ?? entry.style
              : "";
            const dateLabel = new Date(entry.created_at).toLocaleDateString(
              lang === "AR" ? "ar" : lang === "DE" ? "de" : "en",
              { day: "2-digit", month: "short" }
            );
            return (
              <View key={entry.id} style={styles.card}>
                <TouchableOpacity
                  style={[styles.userRow, flexRow(isRtl)]}
                  onPress={() => entry.userId && router.push(`/player/${entry.userId}`)}
                  activeOpacity={0.7}
                  disabled={!entry.userId}
                >
                  <Avatar uri={entry.avatarUrl} label={entry.username ?? "?"} size={30} />
                  <Text style={styles.username}>@{entry.username ?? "?"}</Text>
                </TouchableOpacity>

                {entry.question && (
                  <Text style={[styles.question, isRtl && styles.rtl]} numberOfLines={2}>
                    {entry.question}
                  </Text>
                )}
                <Text style={[styles.answer, isRtl && styles.rtl]}>{entry.text}</Text>

                <View style={[styles.metaRow, flexRow(isRtl)]}>
                  <View style={[styles.styleBadge, { backgroundColor: meta.color + "22" }]}>
                    <Text style={styles.styleBadgeEmoji}>{meta.emoji}</Text>
                    {!!styleLabel && <Text style={[styles.styleBadgeTxt, { color: meta.color }]}>{styleLabel}</Text>}
                  </View>
                  <View style={[styles.metaRight, flexRow(isRtl)]}>
                    <Text style={styles.date}>{dateLabel}</Text>
                    <TouchableOpacity style={styles.giftBtn} onPress={showToast} activeOpacity={0.7}>
                      <Text style={styles.giftIcon}>🎁</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {toastVisible && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.toast,
            {
              bottom: insets.bottom + 24,
              opacity: toastAnim,
              transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
            },
          ]}
        >
          <Text style={styles.toastTxt}>{t.feed.giftToast}</Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  center:  { flex: 1, backgroundColor: Colors.bg, justifyContent: "center", alignItems: "center" },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 40 },

  header: { alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.lg },
  title:  { fontSize: 22, fontWeight: "800", color: Colors.text, letterSpacing: -0.5 },
  searchBtn:  { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  searchIcon: { fontSize: 16 },

  emptyCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    alignItems: "center",
    gap: Spacing.sm,
    marginTop: Spacing.xl,
  },
  emptyIcon: { fontSize: 36 },
  emptyTxt:  { ...Typography.body, color: Colors.muted, textAlign: "center" },

  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  userRow:  { alignItems: "center", gap: Spacing.sm, alignSelf: "flex-start" },
  username: { ...Typography.body, fontWeight: "700", color: Colors.text },

  question: { ...Typography.caption, color: Colors.muted },
  answer:   { ...Typography.body, color: Colors.text, fontWeight: "700", lineHeight: 20 },

  metaRow:   { alignItems: "center", justifyContent: "space-between", marginTop: 2 },
  metaRight: { alignItems: "center", gap: Spacing.sm },

  styleBadge:      { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  styleBadgeEmoji: { fontSize: 12 },
  styleBadgeTxt:   { fontSize: 11, fontWeight: "700" },

  date: { ...Typography.caption, color: Colors.muted },

  giftBtn:  { width: 28, height: 28, borderRadius: 14, backgroundColor: Colors.surfaceHigh, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: Colors.border },
  giftIcon: { fontSize: 14 },

  toast: {
    position: "absolute",
    alignSelf: "center",
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 8,
  },
  toastTxt: { ...Typography.body, color: Colors.text, fontWeight: "600" },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
```

---

## app/player/[id].tsx

```tsx
import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius, StyleColors, type StyleKey } from "../../constants/design";
import { auth, answers as answersApi, social } from "../../lib/supabase";
import { useLangStore, useAuthStore } from "../../store";
import { translations } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { Avatar } from "../../components/Avatar";

const STYLE_ORDER: StyleKey[] = ["funny", "honest", "brave", "empathy"];
const STYLE_EMOJI: Record<StyleKey, string> = { funny: "😂", honest: "💙", brave: "🔥", empathy: "🤝" };

interface PublicProfile {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  level: number | null;
  xp: number | null;
  streak_days: number | null;
}

interface PublicAnswer {
  id: string;
  text: string;
  style: string | null;
  vote_count: number | null;
  is_winner: boolean | null;
  created_at: string;
  question: string | null;
}

function computeStylePercents(rows: { style: string | null }[]): Record<StyleKey, number> {
  const counts: Record<StyleKey, number> = { funny: 0, honest: 0, brave: 0, empathy: 0 };
  let total = 0;
  rows.forEach((r) => {
    if (r.style && (r.style as StyleKey) in counts) {
      counts[r.style as StyleKey] += 1;
      total += 1;
    }
  });
  const pct: Record<StyleKey, number> = { funny: 0, honest: 0, brave: 0, empathy: 0 };
  if (total === 0) return pct;
  STYLE_ORDER.forEach((k) => { pct[k] = Math.round((counts[k] / total) * 100); });
  return pct;
}

export default function PlayerProfileScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);
  const isOwnProfile = !!currentUser && currentUser.id === id;

  const [loading, setLoading]   = useState(true);
  const [profile, setProfile]   = useState<PublicProfile | null>(null);
  const [stylePct, setStylePct] = useState<Record<StyleKey, number>>({ funny: 0, honest: 0, brave: 0, empathy: 0 });
  const [history, setHistory]   = useState<PublicAnswer[]>([]);

  const [followerCount, setFollowerCount]   = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [isFollowingUser, setIsFollowingUser] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!id) { setLoading(false); return; }
    (async () => {
      try {
        const [profileRow, styleRows, historyRows] = await Promise.all([
          auth.getPublicProfile(id),
          answersApi.getStyleCounts(id),
          answersApi.getPublicForUser(id, 10),
        ]);
        if (cancelled) return;
        setProfile(profileRow as PublicProfile | null);
        setStylePct(computeStylePercents((styleRows ?? []) as { style: string | null }[]));
        setHistory(
          ((historyRows ?? []) as any[]).map((row) => {
            const q = Array.isArray(row.questions) ? row.questions[0] : row.questions;
            return {
              id: row.id,
              text: row.text,
              style: row.style,
              vote_count: row.vote_count,
              is_winner: row.is_winner,
              created_at: row.created_at,
              question: q?.text_de ?? q?.text_ar ?? null,
            };
          })
        );
      } catch {
        if (!cancelled) setProfile(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  // Separate from the profile/history load above so switching auth state
  // (e.g. logging in while viewing this screen) doesn't re-fetch everything.
  useEffect(() => {
    let cancelled = false;
    if (!id) return;
    (async () => {
      try {
        const [followers, following, followingFlag] = await Promise.all([
          social.getFollowers(id),
          social.getFollowing(id),
          currentUser && currentUser.id !== id ? social.isFollowing(id) : Promise.resolve(false),
        ]);
        if (cancelled) return;
        setFollowerCount(followers);
        setFollowingCount(following);
        setIsFollowingUser(followingFlag);
      } catch {
        // Best-effort; counts/button just keep their previous values.
      }
    })();
    return () => { cancelled = true; };
  }, [id, currentUser?.id]);

  const handleToggleFollow = async () => {
    if (!id || followBusy) return;
    const next = !isFollowingUser;
    setFollowBusy(true);
    setIsFollowingUser(next);
    setFollowerCount((c) => Math.max(0, c + (next ? 1 : -1)));
    try {
      if (next) await social.followUser(id);
      else await social.unfollowUser(id);
    } catch {
      // Roll back the optimistic update on failure.
      setIsFollowingUser(!next);
      setFollowerCount((c) => Math.max(0, c + (next ? -1 : 1)));
    } finally {
      setFollowBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={Colors.accent} />
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={[styles.center, { paddingTop: insets.top, paddingHorizontal: Spacing.xl }]}>
        <TouchableOpacity
          style={[styles.backBtn, { top: insets.top + 12 }, isRtl ? { right: Spacing.md } : { left: Spacing.md }]}
          onPress={() => router.back()}
          activeOpacity={0.7}
        >
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <Text style={[styles.notFoundTitle, isRtl && styles.rtl]}>{t.player.notFoundTitle}</Text>
        <Text style={[styles.notFoundMsg, isRtl && styles.rtl]}>{t.player.notFoundMsg}</Text>
      </View>
    );
  }

  const streak = profile.streak_days ?? 0;
  const hasStyleData = STYLE_ORDER.some((k) => stylePct[k] > 0);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }]}
      showsVerticalScrollIndicator={false}
    >
      <TouchableOpacity
        style={[styles.backBtnInline, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}
        onPress={() => router.back()}
        activeOpacity={0.7}
      >
        <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
      </TouchableOpacity>

      {/* ── Avatar + identity ─────────────────────────────── */}
      <View style={styles.avatarSection}>
        <View style={styles.avatarRing}>
          <View style={styles.avatarCircle}>
            <Avatar uri={profile.avatar_url} label={profile.display_name ?? profile.username} size={80} />
          </View>
        </View>
        <Text style={styles.displayName}>{profile.display_name ?? profile.username}</Text>
        <Text style={styles.handle}>@{profile.username}</Text>

        <Text style={[styles.followCounts, isRtl && styles.rtl]}>
          {followerCount} {t.player.followersLabel} · {followingCount} {t.player.followingLabel}
        </Text>

        {!isOwnProfile && (
          <TouchableOpacity
            style={[styles.followBtn, isFollowingUser && styles.followBtnOn]}
            onPress={handleToggleFollow}
            disabled={followBusy}
            activeOpacity={0.85}
          >
            {followBusy ? (
              <ActivityIndicator size="small" color={isFollowingUser ? Colors.accent : "#fff"} />
            ) : (
              <Text style={[styles.followBtnTxt, isFollowingUser && styles.followBtnTxtOn]}>
                {isFollowingUser ? t.player.followingBtn : t.player.followBtn}
              </Text>
            )}
          </TouchableOpacity>
        )}
      </View>

      {/* ── Stats: level / streak / XP ──────────────────────── */}
      <View style={styles.statsGrid}>
        <View style={[styles.statCard, styles.statCardAccent]}>
          <Text style={styles.statIcon}>⚡</Text>
          <Text style={styles.statVal}>{profile.level ?? 1}</Text>
          <Text style={styles.statLbl}>{t.player.levelLabel}</Text>
        </View>
        <View style={[styles.statCard, streak > 0 && styles.statCardAmber]}>
          <Text style={styles.statIcon}>🔥</Text>
          <Text style={[styles.statVal, streak > 0 && styles.statValAmber]}>{streak}</Text>
          <Text style={styles.statLbl}>{streak === 1 ? t.player.streakSingular : t.player.streakPlural}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statIcon}>🏆</Text>
          <Text style={styles.statVal}>{(profile.xp ?? 0).toLocaleString()}</Text>
          <Text style={styles.statLbl}>{t.player.xpLabel}</Text>
        </View>
      </View>

      {/* ── Style identity bar ──────────────────────────────── */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, isRtl && styles.rtl]}>{t.player.identityTitle}</Text>
        {!hasStyleData ? (
          <View style={styles.emptyCard}>
            <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.player.identityEmpty}</Text>
          </View>
        ) : (
          <View style={styles.identityCard}>
            <View style={[styles.identityTrack, flexRow(isRtl)]}>
              {STYLE_ORDER.map((k) => stylePct[k] > 0 && (
                <View key={k} style={{ width: `${stylePct[k]}%`, backgroundColor: StyleColors[k] }} />
              ))}
            </View>
            <View style={styles.identityLegend}>
              {STYLE_ORDER.map((k) => (
                <View key={k} style={[styles.legendItem, flexRow(isRtl)]}>
                  <View style={[styles.legendDot, { backgroundColor: StyleColors[k] }]} />
                  <Text style={[styles.legendTxt, isRtl && styles.rtl]}>
                    {stylePct[k]}% {t.common.styles[k]}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </View>

      {/* ── Public answers ──────────────────────────────────── */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, isRtl && styles.rtl]}>{t.player.historyTitle}</Text>
        {history.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.player.historyEmpty}</Text>
          </View>
        ) : (
          history.map((entry) => {
            const meta = entry.style && (entry.style as StyleKey) in StyleColors
              ? { emoji: STYLE_EMOJI[entry.style as StyleKey], color: StyleColors[entry.style as StyleKey] }
              : { emoji: "💭", color: Colors.muted };
            const styleLabel = entry.style
              ? (t.common.styles as Record<string, string>)[entry.style] ?? entry.style
              : "";
            const dateLabel = new Date(entry.created_at).toLocaleDateString(
              lang === "AR" ? "ar" : lang === "DE" ? "de" : "en",
              { day: "2-digit", month: "short" }
            );
            return (
              <View key={entry.id} style={styles.historyCard}>
                {entry.question && (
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
                    {!!styleLabel && <Text style={[styles.historyStyleTxt, { color: meta.color }]}>{styleLabel}</Text>}
                  </View>
                  <View style={[styles.historyMetaRight, flexRow(isRtl)]}>
                    {entry.is_winner && <Text style={styles.historyTrophy}>🏆</Text>}
                    <Text style={styles.historyDate}>{dateLabel}</Text>
                  </View>
                </View>
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: Colors.bg },
  center: { flex: 1, backgroundColor: Colors.bg, justifyContent: "center", alignItems: "center" },
  content:{ paddingHorizontal: Spacing.md, gap: Spacing.lg },

  backBtn: { position: "absolute", width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backBtnInline: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },

  notFoundTitle: { fontSize: 22, fontWeight: "800", color: Colors.text, textAlign: "center", marginBottom: Spacing.sm },
  notFoundMsg:   { ...Typography.body, color: Colors.muted, textAlign: "center" },

  avatarSection: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.sm },
  avatarRing:    { width: 92, height: 92, borderRadius: 46, padding: 3, backgroundColor: Colors.accent, justifyContent: "center", alignItems: "center", shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 20, elevation: 8 },
  avatarCircle:  { width: 86, height: 86, borderRadius: 43, backgroundColor: Colors.surfaceHigh, justifyContent: "center", alignItems: "center", overflow: "hidden" },
  displayName:   { fontSize: 24, fontWeight: "800", color: Colors.text, letterSpacing: -0.5 },
  handle:        { ...Typography.body, color: Colors.muted },

  followCounts: { ...Typography.body, color: Colors.sub, fontWeight: "600", marginTop: 2 },

  followBtn: {
    marginTop: Spacing.xs,
    minWidth: 150,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 5,
  },
  followBtnOn: {
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.accent + "55",
    shadowOpacity: 0,
    elevation: 0,
  },
  followBtnTxt:   { ...Typography.button, color: "#fff" },
  followBtnTxtOn: { color: Colors.accent },

  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  statCard:  { flex: 1, minWidth: "30%", backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, alignItems: "center", gap: 4, borderWidth: 1, borderColor: Colors.border },
  statCardAccent:{ borderColor: Colors.accent + "55", backgroundColor: Colors.accentDim },
  statCardAmber: { borderColor: Colors.amber + "55", backgroundColor: Colors.amberDim },
  statIcon:  { fontSize: 20 },
  statVal:   { fontSize: 22, fontWeight: "900", color: Colors.text, letterSpacing: -1 },
  statValAmber:{ color: Colors.amber },
  statLbl:   { ...Typography.caption, color: Colors.muted, textAlign: "center" },

  section:      { gap: Spacing.sm },
  sectionTitle: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2 },

  emptyCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.lg, alignItems: "center" },
  emptyTxt:  { ...Typography.body, color: Colors.muted, textAlign: "center" },

  identityCard:  { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: Spacing.sm },
  identityTrack: { height: 12, borderRadius: BorderRadius.full, overflow: "hidden", backgroundColor: Colors.surfaceHigh },
  identityLegend:{ gap: 6 },
  legendItem:    { alignItems: "center", gap: 6 },
  legendDot:     { width: 8, height: 8, borderRadius: 4 },
  legendTxt:     { ...Typography.caption, color: Colors.sub },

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

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
```

---

## app/search.tsx

```tsx
import React, { useEffect, useRef, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList, ActivityIndicator, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { social } from "../lib/supabase";
import { useLangStore, useAuthStore } from "../store";
import { translations } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { Avatar } from "../components/Avatar";

interface SearchResult {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  level: number | null;
}

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);

  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = query.trim();
    if (!q) { setResults([]); setLoading(false); return; }

    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const rows = await social.searchUsers(q, currentUser?.id ?? null, 20);
        const users = (rows ?? []) as SearchResult[];
        setResults(users);
        if (currentUser) {
          const following = await social.getFollowingAmong(currentUser.id, users.map((u) => u.id));
          setFollowingIds(following);
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [query, currentUser?.id]);

  const handleToggleFollow = async (userId: string) => {
    if (busyId) return;
    const isFollowing = followingIds.has(userId);
    setBusyId(userId);
    setFollowingIds((prev) => {
      const next = new Set(prev);
      if (isFollowing) next.delete(userId); else next.add(userId);
      return next;
    });
    try {
      if (isFollowing) await social.unfollowUser(userId);
      else await social.followUser(userId);
    } catch {
      setFollowingIds((prev) => {
        const next = new Set(prev);
        if (isFollowing) next.add(userId); else next.delete(userId);
        return next;
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={[styles.topBar, flexRow(isRtl)]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <TextInput
          style={[styles.input, isRtl && styles.rtl]}
          placeholder={t.search.placeholder}
          placeholderTextColor={Colors.muted}
          value={query}
          onChangeText={setQuery}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.accent} />
        </View>
      ) : query.trim() === "" ? (
        <View style={styles.center}>
          <Text style={styles.promptIcon}>🔍</Text>
          <Text style={[styles.promptTxt, isRtl && styles.rtl]}>{t.search.prompt}</Text>
        </View>
      ) : results.length === 0 ? (
        <View style={styles.center}>
          <Text style={[styles.promptTxt, isRtl && styles.rtl]}>{t.search.noResults}</Text>
        </View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const isFollowing = followingIds.has(item.id);
            return (
              <TouchableOpacity
                style={[styles.row, flexRow(isRtl)]}
                onPress={() => router.push(`/player/${item.id}`)}
                activeOpacity={0.7}
              >
                <Avatar uri={item.avatar_url} label={item.display_name ?? item.username} size={40} />
                <View style={styles.rowBody}>
                  <View style={[styles.nameRow, flexRow(isRtl)]}>
                    <Text style={styles.username}>@{item.username}</Text>
                    <View style={styles.levelBadge}>
                      <Text style={styles.levelTxt}>Lv {item.level ?? 1}</Text>
                    </View>
                  </View>
                  {!!item.display_name && item.display_name !== item.username && (
                    <Text style={styles.displayName}>{item.display_name}</Text>
                  )}
                </View>
                <TouchableOpacity
                  style={[styles.followBtn, isFollowing && styles.followBtnOn]}
                  onPress={() => handleToggleFollow(item.id)}
                  disabled={busyId === item.id}
                  activeOpacity={0.85}
                >
                  {busyId === item.id ? (
                    <ActivityIndicator size="small" color={isFollowing ? Colors.accent : "#fff"} />
                  ) : (
                    <Text style={[styles.followBtnTxt, isFollowing && styles.followBtnTxtOn]}>
                      {isFollowing ? t.player.followingBtn : t.player.followBtn}
                    </Text>
                  )}
                </TouchableOpacity>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  topBar: { alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },
  input: {
    flex: 1,
    ...Typography.body,
    color: Colors.text,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
  },

  center: { flex: 1, justifyContent: "center", alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.xl },
  promptIcon: { fontSize: 36 },
  promptTxt: { ...Typography.body, color: Colors.muted, textAlign: "center" },

  list: { paddingHorizontal: Spacing.md, paddingBottom: 40, gap: Spacing.sm },
  row: {
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  rowBody: { flex: 1, gap: 2 },
  nameRow: { alignItems: "center", gap: 6 },
  username: { ...Typography.body, fontWeight: "700", color: Colors.text },
  displayName: { ...Typography.caption, color: Colors.muted },
  levelBadge: { backgroundColor: Colors.accentDim, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1, borderColor: Colors.accent + "55" },
  levelTxt: { fontSize: 11, fontWeight: "700", color: Colors.accent },

  followBtn: {
    minWidth: 96,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
  },
  followBtnOn: { backgroundColor: Colors.surfaceHigh, borderWidth: 1, borderColor: Colors.accent + "55" },
  followBtnTxt: { ...Typography.caption, fontWeight: "700", color: "#fff" },
  followBtnTxtOn: { color: Colors.accent },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
```

---

## app/onboarding.tsx

```tsx
import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Animated,
  Dimensions,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useLangStore } from "../store";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";

export const ONBOARDED_KEY = "efred_onboarded";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const NUM_INTRO_CARDS = 3;
const LANGUAGE_PAGE = NUM_INTRO_CARDS; // 4th page

const INTRO_CARDS = [
  { icon: "🤔", titleKey: "card1Title", subtitleKey: "card1Subtitle" },
  { icon: "🗳️", titleKey: "card2Title", subtitleKey: "card2Subtitle" },
  { icon: "🔥", titleKey: "card3Title", subtitleKey: "card3Subtitle" },
] as const;

const LANGUAGE_OPTIONS: { code: Lang; label: string; tagline: string; flag: string }[] = [
  { code: "DE", label: "Deutsch",  tagline: "Auf Deutsch spielen", flag: "🇩🇪" },
  { code: "AR", label: "العربية",  tagline: "العب بالعربية",       flag: "🇸🇦" },
  { code: "EN", label: "English",  tagline: "Play in English",     flag: "🇬🇧" },
];

export default function OnboardingScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];

  const isRtl = lang === "AR";
  const [currentPage, setCurrentPage] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const cardAnim  = useRef(new Animated.Value(0)).current;
  const dotProgress = useRef(new Animated.Value(0)).current;

  // Entrance fade/slide-up whenever the active page changes
  useEffect(() => {
    cardAnim.setValue(0);
    Animated.timing(cardAnim, { toValue: 1, duration: 450, useNativeDriver: true }).start();
  }, [currentPage]);

  // Dot indicator glides smoothly between pages
  useEffect(() => {
    Animated.spring(dotProgress, {
      toValue: currentPage,
      useNativeDriver: false,
      bounciness: 6,
      speed: 14,
    }).start();
  }, [currentPage]);

  const scrollToPage = (page: number) => {
    setCurrentPage(page);
    scrollRef.current?.scrollTo({ x: page * SCREEN_WIDTH, animated: true });
  };

  const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const page = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
    if (page !== currentPage) setCurrentPage(page);
  };

  const handleCardTap = () => {
    if (currentPage < LANGUAGE_PAGE) scrollToPage(currentPage + 1);
  };

  const selectLanguage = async (code: Lang) => {
    setLang(code);
    await AsyncStorage.setItem(ONBOARDED_KEY, "true");
    router.replace("/(tabs)");
  };

  const contentStyle = {
    opacity: cardAnim,
    transform: [{ translateY: cardAnim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
  };

  return (
    <View style={styles.root}>
      {currentPage < LANGUAGE_PAGE && (
        <TouchableOpacity
          style={[styles.skipBtn, { top: insets.top + 12 }]}
          onPress={() => scrollToPage(LANGUAGE_PAGE)}
          activeOpacity={0.7}
        >
          <Text style={styles.skipTxt}>{t.onboarding.skip}</Text>
        </TouchableOpacity>
      )}

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        onMomentumScrollEnd={handleMomentumEnd}
        scrollEventThrottle={16}
      >
        {/* ── Intro cards ────────────────────────────────── */}
        {INTRO_CARDS.map((card, i) => (
          <TouchableOpacity
            key={i}
            style={styles.page}
            activeOpacity={0.9}
            onPress={handleCardTap}
          >
            <Animated.View style={[styles.introContent, contentStyle]}>
              <View style={styles.iconWrap}>
                <Text style={styles.icon}>{card.icon}</Text>
              </View>
              <Text style={styles.title}>{t.onboarding[card.titleKey]}</Text>
              <Text style={styles.subtitle}>{t.onboarding[card.subtitleKey]}</Text>
            </Animated.View>
          </TouchableOpacity>
        ))}

        {/* ── Language picker ────────────────────────────── */}
        <View style={styles.page}>
          <Animated.View style={[styles.langContent, contentStyle, { paddingTop: insets.top + 40 }]}>
            <Text style={styles.langHeading}>{t.onboarding.chooseLanguage}</Text>
            <View style={styles.langCards}>
              {LANGUAGE_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.code}
                  style={[styles.langCard, flexRow(isRtl)]}
                  onPress={() => selectLanguage(opt.code)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.langFlag}>{opt.flag}</Text>
                  <View style={styles.langMeta}>
                    <Text style={[styles.langLabel, isRtl && styles.rtl]}>{opt.label}</Text>
                    <Text style={[styles.langTagline, isRtl && styles.rtl]}>{opt.tagline}</Text>
                  </View>
                  <Text style={styles.langChevron}>{isRtl ? "‹" : "›"}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </Animated.View>
        </View>
      </ScrollView>

      {/* ── Pagination dots ──────────────────────────────── */}
      {currentPage < LANGUAGE_PAGE && (
        <View style={[styles.dots, { bottom: insets.bottom + 32 }]}>
          {INTRO_CARDS.map((_, i) => (
            <Animated.View
              key={i}
              style={[
                styles.dot,
                {
                  width: dotProgress.interpolate({
                    inputRange: [i - 1, i, i + 1],
                    outputRange: [8, 22, 8],
                    extrapolate: "clamp",
                  }),
                  opacity: dotProgress.interpolate({
                    inputRange: [i - 1, i, i + 1],
                    outputRange: [0.3, 1, 0.3],
                    extrapolate: "clamp",
                  }),
                },
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },

  page: { width: SCREEN_WIDTH, flex: 1, justifyContent: "center", alignItems: "center" },

  skipBtn: {
    position: "absolute",
    right: Spacing.md,
    zIndex: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  skipTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "600" },

  introContent: { alignItems: "center", paddingHorizontal: Spacing.xl, gap: Spacing.md },
  iconWrap: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: Colors.accentDim,
    borderWidth: 1,
    borderColor: Colors.accent,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: Spacing.sm,
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 24,
    elevation: 8,
  },
  icon:  { fontSize: 44 },
  title: { ...Typography.h1, color: Colors.text, textAlign: "center" },
  subtitle: { ...Typography.body, color: Colors.sub, textAlign: "center", lineHeight: 22, maxWidth: 300 },

  dots: { position: "absolute", left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 6 },
  dot: { height: 8, borderRadius: 4, backgroundColor: Colors.accent },

  langContent: { flex: 1, width: "100%", paddingHorizontal: Spacing.lg, gap: Spacing.xl },
  langHeading: { ...Typography.h1, color: Colors.text, textAlign: "center", marginBottom: Spacing.md },
  langCards: { gap: Spacing.md },
  langCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.lg,
  },
  langFlag:  { fontSize: 34 },
  langMeta:  { flex: 1, gap: 2 },
  langLabel: { fontSize: 19, fontWeight: "700", color: Colors.text },
  langTagline: { ...Typography.caption, color: Colors.muted },
  langChevron: { fontSize: 26, color: Colors.muted, fontWeight: "300" },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
```

---

## app/_layout.tsx

```tsx
import "react-native-url-polyfill/auto";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { Stack, useRouter, useRootNavigationState } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Colors } from "../constants/design";
import { ONBOARDED_KEY } from "./onboarding";
import { supabase, auth } from "../lib/supabase";
import { useAuthStore, type User } from "../store";

// Kept dependency-free (no Colors/theme import) so it still renders even if
// something else in the startup chain is what's broken.
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack: string }) {
    console.error("Startup error:", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: 80, backgroundColor: "#1a0000" }}
        >
          <Text style={{ color: "#ff6b6b", fontSize: 18, fontWeight: "700", marginBottom: 12 }}>
            App failed to start
          </Text>
          <Text style={{ color: "#fff", fontFamily: "monospace", fontSize: 13 }}>
            {this.state.error.message}
            {"\n\n"}
            {this.state.error.stack}
          </Text>
        </ScrollView>
      );
    }
    return this.props.children;
  }
}

function RootLayout() {
  const [ready, setReady] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const didRedirect = useRef(false);

  const router = useRouter();
  const navState = useRootNavigationState();

  useEffect(() => {
    AsyncStorage.getItem(ONBOARDED_KEY).then((v) => {
      setNeedsOnboarding(v !== "true");
      setReady(true);
    });
  }, []);

  // Keeps useAuthStore's `user` in sync with the real Supabase session,
  // independent of which tab (e.g. Today vs Profile) happens to mount
  // first — screens like ProfileBanner in app/(tabs)/index.tsx read from
  // this store and must never see a stale/never-set null while logged in.
  useEffect(() => {
    const syncUser = async () => {
      try {
        const data = await auth.getUser();
        useAuthStore.getState().setUser(data as User | null);
      } catch {
        useAuthStore.getState().setUser(null);
      }
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) syncUser();
      else useAuthStore.getState().setUser(null);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) syncUser();
      else useAuthStore.getState().setUser(null);
    });

    return () => subscription.unsubscribe();
  }, []);

  // One-shot redirect on cold start only. URL resolution (esp. on web)
  // always wins over Stack's initialRouteName, so gating has to happen
  // imperatively once the navigator is mounted. Guarded to fire at most
  // once so it doesn't bounce the user back after onboarding completes
  // and navigates onward to the tabs.
  useEffect(() => {
    if (!ready || !navState?.key || didRedirect.current) return;
    didRedirect.current = true;
    if (needsOnboarding) {
      router.replace("/onboarding");
    }
  }, [ready, navState?.key]);

  return (
    <SafeAreaProvider>
      {!ready ? (
        <View style={{ flex: 1, backgroundColor: Colors.bg }} />
      ) : (
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.bg } }} />
      )}
    </SafeAreaProvider>
  );
}

export default function RootLayoutWithErrorBoundary() {
  return (
    <ErrorBoundary>
      <RootLayout />
    </ErrorBoundary>
  );
}
```

---

## app/(tabs)/_layout.tsx

```tsx
import { Tabs } from "expo-router";
import { Colors, Typography } from "../../constants/design";
import { Text } from "react-native";
import { useLangStore } from "../../store";
import { translations } from "../../lib/i18n";

export default function TabLayout() {
  const { lang } = useLangStore();
  const t = translations[lang];

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: Colors.purple,
        tabBarInactiveTintColor: Colors.muted,
        tabBarStyle: {
          backgroundColor: "#13131F",
          borderTopColor: "#1E1E2E",
          borderTopWidth: 1,
          height: 60,
          paddingBottom: 8,
        },
        tabBarLabelStyle: { ...Typography.caption, fontWeight: "600" },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t.tabs.heute,
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>🏠</Text>,
        }}
      />
      <Tabs.Screen
        name="feed"
        options={{
          title: t.tabs.feed,
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>👥</Text>,
        }}
      />
      <Tabs.Screen
        name="play/party"
        options={{
          title: t.tabs.party,
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>🎉</Text>,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t.tabs.profil,
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>👤</Text>,
        }}
      />
      <Tabs.Screen name="play/solo" options={{ href: null }} />
      <Tabs.Screen name="play/fanstage" options={{ href: null }} />
      <Tabs.Screen name="play/starduell" options={{ href: null }} />
    </Tabs>
  );
}
```
