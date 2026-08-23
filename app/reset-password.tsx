// app/reset-password.tsx
// Landing screen for the password-reset deep link (redirectTo — see
// lib/deepLinks.ts). Reached either from the self-service "Passwort
// vergessen" flow (app/(tabs)/profile.tsx) or an admin-triggered reset
// (app/(tabs)/admin/index.tsx + supabase/functions/admin-reset-password) —
// both send the exact same Supabase-templated recovery email, so this
// screen doesn't need to know which one sent it.
//
// Supabase Auth's default (implicit) flow appends the recovery session's
// tokens as a URL FRAGMENT (#access_token=...&refresh_token=...&
// type=recovery), not a query string, and lib/supabase.ts sets
// detectSessionInUrl: false (that auto-parsing is a web-only mechanism
// anyway — it reads window.location.hash, which doesn't exist here). So
// this screen captures the raw incoming URL itself — both cold-start via
// getInitialURL() and warm-start via the 'url' event, since the deep link
// can arrive either way depending on whether the app was already running —
// and parses the fragment by hand into a recovery session.
import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  ScrollView,
  ActivityIndicator,
  Platform,
  StyleSheet,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Linking from "expo-linking";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { auth, supabase } from "../lib/supabase";
import { useLangStore } from "../store";
import { translations } from "../lib/i18n";
import { showAlert } from "../lib/alert";

type Status = "checking" | "ready" | "invalid";

type RecoveryLink =
  | { kind: "tokens"; access_token: string; refresh_token: string }
  | { kind: "token_hash"; token_hash: string }
  | { kind: "error" }
  | null;

// Supabase's default (implicit) email template puts the recovery session's
// tokens in the URL FRAGMENT (#access_token=...&refresh_token=...&
// type=recovery). A dashboard email template customized to use
// {{ .TokenHash }} instead sends a plain query param (?token_hash=...&
// type=recovery) meant for verifyOtp — no fragment parsing needed, which
// is why Supabase's own mobile-app guidance favors it. This app hasn't
// switched the template (that's a dashboard change, not code), so the
// fragment case is the one that actually fires today — but both are cheap
// to support, and an expired/already-used link fails into
// #error=...&error_description=..., which is checked so that case doesn't
// just spin until the fallback timeout.
function parseRecoveryLink(url: string): RecoveryLink {
  const params = new URLSearchParams();
  const hashIdx = url.indexOf("#");
  const queryIdx = url.indexOf("?");
  if (queryIdx !== -1) {
    const end = hashIdx !== -1 ? hashIdx : url.length;
    new URLSearchParams(url.slice(queryIdx + 1, end)).forEach((v, k) => params.set(k, v));
  }
  if (hashIdx !== -1) {
    new URLSearchParams(url.slice(hashIdx + 1)).forEach((v, k) => params.set(k, v));
  }

  if (params.get("error") || params.get("error_description")) return { kind: "error" };

  const type = params.get("type");
  if (type !== "recovery") return null;

  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (access_token && refresh_token) return { kind: "tokens", access_token, refresh_token };

  const token_hash = params.get("token_hash");
  if (token_hash) return { kind: "token_hash", token_hash };

  return null;
}

export default function ResetPasswordScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";

  const [status, setStatus] = useState<Status>("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Cold start (getInitialURL) and a live 'url' event can both fire for the
  // same launch — this guards against handling the link twice.
  const handledRef = useRef(false);

  useEffect(() => {
    const handleUrl = async (url: string | null) => {
      if (!url || handledRef.current) return;
      const link = parseRecoveryLink(url);
      if (!link) return;
      handledRef.current = true;

      if (link.kind === "error") {
        setStatus("invalid");
        return;
      }
      const { error: sessionError } =
        link.kind === "tokens"
          ? await supabase.auth.setSession(link)
          : await supabase.auth.verifyOtp({ token_hash: link.token_hash, type: "recovery" });
      setStatus(sessionError ? "invalid" : "ready");
    };

    Linking.getInitialURL().then(handleUrl);
    const sub = Linking.addEventListener("url", ({ url }) => handleUrl(url));

    // Neither getInitialURL nor a live event can be trusted to resolve
    // quickly if this screen was somehow reached without a real recovery
    // link — fail into the error state rather than spinning forever.
    const timeout = setTimeout(() => {
      if (!handledRef.current) setStatus("invalid");
    }, 2500);

    return () => {
      sub.remove();
      clearTimeout(timeout);
    };
  }, []);

  const canSubmit = password.length > 0 && confirmPassword.length > 0;

  const handleSubmit = async () => {
    if (!canSubmit || busy) return;
    if (password.length < 6) {
      setError(t.resetPassword.tooShortMsg);
      return;
    }
    if (password !== confirmPassword) {
      setError(t.resetPassword.mismatchMsg);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await auth.updatePassword(password);
      showAlert("", t.resetPassword.successMsg);
      router.replace("/profile");
    } catch (e: any) {
      setError(e?.message ?? t.resetPassword.failedMsg);
    } finally {
      setBusy(false);
    }
  };

  if (status === "checking") {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator size="large" color={Colors.accent} />
      </View>
    );
  }

  if (status === "invalid") {
    return (
      <View style={[styles.root, styles.center, { paddingTop: insets.top + 16 }]}>
        <Text style={styles.icon}>⚠️</Text>
        <Text style={[styles.title, isRtl && styles.rtl]}>{t.resetPassword.invalidLinkTitle}</Text>
        <Text style={[styles.subtitle, isRtl && styles.rtl]}>{t.resetPassword.invalidLinkMsg}</Text>
        <TouchableOpacity style={styles.submitBtn} onPress={() => router.replace("/profile")} activeOpacity={0.85}>
          <Text style={styles.submitTxt}>{t.profile.backToLogin}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 32 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.icon}>🔑</Text>
        <Text style={[styles.title, isRtl && styles.rtl]}>{t.resetPassword.title}</Text>
        <Text style={[styles.subtitle, isRtl && styles.rtl]}>{t.resetPassword.subtitle}</Text>

        <View style={styles.formCard}>
          <View style={styles.fieldWrap}>
            <Text style={styles.fieldLabel}>{t.resetPassword.newPasswordLabel}</Text>
            <TextInput
              style={[styles.fieldInput, isRtl && styles.rtl]}
              placeholder={t.resetPassword.newPasswordPlaceholder}
              placeholderTextColor={Colors.muted}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />
          </View>

          <View style={styles.fieldWrap}>
            <Text style={styles.fieldLabel}>{t.resetPassword.confirmPasswordLabel}</Text>
            <TextInput
              style={[styles.fieldInput, isRtl && styles.rtl]}
              placeholder={t.resetPassword.confirmPasswordPlaceholder}
              placeholderTextColor={Colors.muted}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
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
            onPress={handleSubmit}
            disabled={!canSubmit || busy}
            activeOpacity={0.85}
          >
            {busy
              ? <ActivityIndicator size="small" color="#fff" />
              : <Text style={styles.submitTxt}>{t.resetPassword.submitBtn}</Text>
            }
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  center: { alignItems: "center", justifyContent: "center", gap: Spacing.md, paddingHorizontal: Spacing.lg },
  content: { alignItems: "center", paddingHorizontal: Spacing.lg, paddingBottom: 40, gap: Spacing.md },
  icon: { fontSize: 40, marginBottom: Spacing.sm },
  title: { ...Typography.h2, color: Colors.text, textAlign: "center" },
  subtitle: { ...Typography.body, color: Colors.sub, textAlign: "center", marginBottom: Spacing.md },
  formCard: {
    width: "100%",
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.md,
  },
  fieldWrap: { gap: 6 },
  fieldLabel: { ...Typography.label, color: Colors.sub, textTransform: "uppercase", letterSpacing: 0.8 },
  fieldInput: {
    ...Typography.body,
    color: Colors.text,
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  errorBox: { backgroundColor: Colors.redDim, borderRadius: BorderRadius.md, padding: Spacing.sm, borderWidth: 1, borderColor: Colors.red },
  errorTxt: { ...Typography.caption, color: Colors.red },
  submitBtn: {
    width: "100%",
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.lg,
    paddingVertical: 14,
    alignItems: "center",
    shadowColor: Colors.accent,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 6,
  },
  submitBtnOff: { opacity: 0.35, shadowOpacity: 0 },
  submitTxt: { ...Typography.button, color: "#fff", fontSize: 16 },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
