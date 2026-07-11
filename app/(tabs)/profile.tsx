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
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Spacing, Typography, BorderRadius } from "../../constants/design";
import { auth, supabase } from "../../lib/supabase";
import { useLangStore } from "../../store";
import { translations, LANGS, type Lang } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";

// ── Types ──────────────────────────────────────────────────────
type Phase    = "loading" | "auth" | "confirm" | "profile";
type AuthMode = "login"   | "signup";

interface UserProfile {
  id:            string;
  username:      string;
  display_name?: string;
  avatar_url?:   string;
  level?:        number;
  xp?:           number;
  streak_days?:  number;
  total_answers?: number;
  total_wins?:   number;
}

const xpForLevel = (lvl: number) => (lvl + 1) * 500;

// ── Component ──────────────────────────────────────────────────
export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";

  const [phase,    setPhase]    = useState<Phase>("loading");
  const [mode,     setMode]     = useState<AuthMode>("login");
  const [profile,  setProfile]  = useState<UserProfile | null>(null);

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
        setPhase("profile");
        animateXP(data as UserProfile);
      } else {
        setPhase("auth");
      }
    } catch {
      setPhase("auth");
    }
  };

  const animateXP = (p: UserProfile) => {
    const lvl  = p.level ?? 1;
    const xp   = p.xp   ?? 0;
    const next = xpForLevel(lvl);
    const fill = Math.min(xp / next, 1);
    xpAnim.setValue(0);
    Animated.timing(xpAnim, {
      toValue: fill,
      duration: 900,
      delay: 200,
      useNativeDriver: false,
    }).start();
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

  const handleLogout = async () => {
    await auth.signOut();
    setEmail("");
    setPassword("");
    setUsername("");
    setMode("login");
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
  const p       = profile!;
  const lvl     = p.level        ?? 1;
  const xp      = p.xp           ?? 0;
  const next    = xpForLevel(lvl);
  const streak  = p.streak_days  ?? 0;
  const answers = p.total_answers ?? 0;
  const wins    = p.total_wins   ?? 0;
  const initial = (p.display_name ?? p.username ?? "?")[0].toUpperCase();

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
        <View style={styles.avatarRing}>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarInitial}>{initial}</Text>
          </View>
        </View>
        <Text style={styles.displayName}>{p.display_name ?? p.username}</Text>
        <Text style={styles.handle}>@{p.username}</Text>
      </View>

      {/* ── Level + XP bar ───────────────────────────────── */}
      <View style={styles.xpCard}>
        <View style={[styles.xpHeader, flexRow(isRtl)]}>
          <View style={[styles.levelBadge, flexRow(isRtl)]}>
            <Text style={styles.levelIcon}>⚡</Text>
            <Text style={styles.levelTxt}>Level {lvl}</Text>
          </View>
          <Text style={styles.xpNumbers}>
            {xp.toLocaleString()} / {next.toLocaleString()} XP
          </Text>
        </View>
        <View style={styles.xpTrack}>
          <Animated.View style={[styles.xpFill, { width: xpWidth }]} />
        </View>
        <Text style={[styles.xpHint, isRtl && styles.rtl]}>
          {t.profile.xpHint(next - xp, lvl + 1)}
        </Text>
      </View>

      {/* ── Stats grid ───────────────────────────────────── */}
      <View style={styles.statsGrid}>
        <View style={[styles.statCard, styles.statCardAccent]}>
          <Text style={styles.statIcon}>🏆</Text>
          <Text style={styles.statVal}>{lvl}</Text>
          <Text style={styles.statLbl}>Level</Text>
        </View>

        <View style={[styles.statCard, streak > 0 && styles.statCardAmber]}>
          <Text style={styles.statIcon}>🔥</Text>
          <Text style={[styles.statVal, streak > 0 && styles.statValAmber]}>{streak}</Text>
          <Text style={styles.statLbl}>
            {streak === 1 ? t.profile.streakSingular : t.profile.streakPlural}
          </Text>
        </View>

        <View style={styles.statCard}>
          <Text style={styles.statIcon}>💬</Text>
          <Text style={styles.statVal}>{answers}</Text>
          <Text style={styles.statLbl}>{t.profile.answersLabel}</Text>
        </View>

        <View style={styles.statCard}>
          <Text style={styles.statIcon}>⭐</Text>
          <Text style={styles.statVal}>{wins}</Text>
          <Text style={styles.statLbl}>{t.profile.winsLabel}</Text>
        </View>
      </View>

      {/* ── Logout ───────────────────────────────────────── */}
      <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
        <Text style={styles.logoutTxt}>{t.profile.logout}</Text>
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
  avatarCircle:  { width: 86, height: 86, borderRadius: 43, backgroundColor: Colors.surfaceHigh, justifyContent: "center", alignItems: "center" },
  avatarInitial: { fontSize: 36, fontWeight: "900", color: Colors.text },
  displayName:   { fontSize: 24, fontWeight: "800", color: Colors.text, letterSpacing: -0.5 },
  handle:        { ...Typography.body, color: Colors.muted },

  xpCard:    { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.border, gap: Spacing.sm },
  xpHeader:  { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  levelBadge:{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: Colors.accentDim, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 1, borderColor: Colors.accent + "55" },
  levelIcon: { fontSize: 14 },
  levelTxt:  { fontSize: 14, fontWeight: "800", color: Colors.accent },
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

  logoutBtn: { backgroundColor: Colors.redDim, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: Colors.red + "44", marginTop: Spacing.sm },
  logoutTxt: { ...Typography.button, color: Colors.red },
});
