// app/settings.tsx
// Standalone settings screen — reached by tapping the "Einstellungen" row
// on app/(tabs)/profile.tsx. Hosts everything that used to be scattered at
// the bottom of the profile screen: sound/notification toggles, language
// switcher, question suggestion, logout, delete account. Fetches its own
// copy of notify_on_engagement on mount (auth.getUser()) rather than
// sharing profile.tsx's `profile` state — the two screens are separate
// instances, and this is the only field here not already covered by a
// global store (sound/reminder both live in zustand — see useSoundStore /
// useNotificationStore).
import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Switch,
  Linking,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { auth, pushTokens } from "../lib/supabase";
import { useLangStore, useAuthStore, useNotificationStore, useSoundStore } from "../store";
import { translations, LANGS, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { requestPermissionAndEnable, setDailyReminderEnabled } from "../lib/notifications";
import { showAlert, confirmAlert } from "../lib/alert";
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL, SUPPORT_EMAIL } from "../lib/legal";

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";

  // ── Daily reminder toggle ──
  const dailyReminderEnabled = useNotificationStore((s) => s.dailyReminderEnabled);
  const [reminderToggleBusy, setReminderToggleBusy] = useState(false);
  const handleToggleReminder = async (value: boolean) => {
    setReminderToggleBusy(true);
    try {
      if (value) {
        const granted = await requestPermissionAndEnable(lang, "settings");
        if (!granted) showAlert("", t.notifications.permissionDeniedMsg);
      } else {
        await setDailyReminderEnabled(false, lang);
      }
    } catch (err) {
      console.error("[Settings] toggle daily reminder failed:", err);
    } finally {
      setReminderToggleBusy(false);
    }
  };

  // ── Comment/reaction push notifications toggle (default ON server-side —
  // see supabase/sql/notify_engagement.sql) ──
  const [notifyOnEngagement, setNotifyOnEngagement] = useState(true);
  const [engagementLoading, setEngagementLoading] = useState(true);
  const [engagementToggleBusy, setEngagementToggleBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await auth.getUser();
        if (!cancelled && data) {
          const row = data as { notify_on_engagement?: boolean };
          setNotifyOnEngagement(row.notify_on_engagement ?? true);
        }
      } catch (err) {
        console.error("[Settings] getUser failed:", err);
      } finally {
        if (!cancelled) setEngagementLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleToggleEngagementNotify = async (value: boolean) => {
    const previous = notifyOnEngagement;
    setEngagementToggleBusy(true);
    setNotifyOnEngagement(value);
    try {
      await auth.setNotifyOnEngagement(value);
    } catch (err) {
      console.error("[Settings] toggle engagement notifications failed:", err);
      setNotifyOnEngagement(previous);
    } finally {
      setEngagementToggleBusy(false);
    }
  };

  // ── Sound effects toggle ──
  const soundEffectsEnabled = useSoundStore((s) => s.soundEffectsEnabled);
  const setSoundEffectsEnabled = useSoundStore((s) => s.setSoundEffectsEnabled);

  // ── Logout ──
  const [loggingOut, setLoggingOut] = useState(false);
  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      // Best-effort — a failure here must never block the actual sign-out
      // below (e.g. a network blip deleting the row shouldn't strand the
      // player in a logged-in-looking state).
      try {
        await pushTokens.unregister();
      } catch (err) {
        console.warn("[settings] pushTokens.unregister failed:", err);
      }
      await auth.signOut();
      useAuthStore.getState().resetAuth();
      router.replace("/(tabs)/profile");
    } finally {
      setLoggingOut(false);
    }
  };

  // ── Delete account ──
  const [deleting, setDeleting] = useState(false);
  const handleDeleteAccount = () => {
    confirmAlert({
      title: t.profile.deleteAccountConfirmTitle,
      message: t.profile.deleteAccountConfirmMsg,
      cancelLabel: t.profile.deleteAccountCancelBtn,
      confirmLabel: t.profile.deleteAccountConfirmBtn,
      destructive: true,
      onConfirm: async () => {
        setDeleting(true);
        try {
          await auth.deleteAccount();
          await auth.signOut();
          useAuthStore.getState().resetAuth();
          router.replace("/onboarding");
        } catch {
          showAlert(t.profile.deleteAccountConfirmTitle, t.profile.deleteAccountFailedMsg);
        } finally {
          setDeleting(false);
        }
      },
    });
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={[styles.topBar, flexRow(isRtl)]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <Text style={[styles.title, isRtl && styles.rtl]}>{t.settings.screenTitle}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* ── Language ─────────────────────────────────────── */}
        <View style={styles.card}>
          <View style={[styles.row, flexRow(isRtl)]}>
            <Text style={[styles.rowLabel, isRtl && styles.rtl]}>{t.settings.languageLabel}</Text>
            <View style={[styles.langPill, flexRow(isRtl)]}>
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
          </View>
        </View>

        {/* ── Notification toggles ────────────────────────────── */}
        <View style={styles.card}>
          <View style={[styles.row, flexRow(isRtl)]}>
            <View style={styles.rowTextWrap}>
              <Text style={[styles.rowLabel, isRtl && styles.rtl]}>{t.notifications.settingsLabel}</Text>
              <Text style={[styles.rowHint, isRtl && styles.rtl]}>{t.notifications.settingsHint}</Text>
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

        <View style={styles.card}>
          <View style={[styles.row, flexRow(isRtl)]}>
            <View style={styles.rowTextWrap}>
              <Text style={[styles.rowLabel, isRtl && styles.rtl]}>{t.notifications.engagementSettingsLabel}</Text>
              <Text style={[styles.rowHint, isRtl && styles.rtl]}>{t.notifications.engagementSettingsHint}</Text>
            </View>
            {engagementLoading || engagementToggleBusy ? (
              <ActivityIndicator size="small" color={Colors.accent} />
            ) : (
              <Switch
                value={notifyOnEngagement}
                onValueChange={handleToggleEngagementNotify}
                trackColor={{ false: Colors.border, true: Colors.accent }}
                thumbColor="#fff"
              />
            )}
          </View>
        </View>

        <View style={styles.card}>
          <View style={[styles.row, flexRow(isRtl)]}>
            <View style={styles.rowTextWrap}>
              <Text style={[styles.rowLabel, isRtl && styles.rtl]}>{t.sound.settingsLabel}</Text>
              <Text style={[styles.rowHint, isRtl && styles.rtl]}>{t.sound.settingsHint}</Text>
            </View>
            <Switch
              value={soundEffectsEnabled}
              onValueChange={setSoundEffectsEnabled}
              trackColor={{ false: Colors.border, true: Colors.accent }}
              thumbColor="#fff"
            />
          </View>
        </View>

        {/* ── Legal ────────────────────────────────────────── */}
        <View style={styles.card}>
          <Text style={[styles.sectionTitle, isRtl && styles.rtl]}>{t.settings.legalSectionTitle}</Text>
          <TouchableOpacity
            style={styles.legalRow}
            onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}
            activeOpacity={0.7}
          >
            <Text style={[styles.legalRowLabel, isRtl && styles.rtl]}>📄 {t.settings.privacyPolicyLabel}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.legalRow}
            onPress={() => Linking.openURL(TERMS_OF_SERVICE_URL)}
            activeOpacity={0.7}
          >
            <Text style={[styles.legalRowLabel, isRtl && styles.rtl]}>📋 {t.settings.termsOfServiceLabel}</Text>
          </TouchableOpacity>
          {/* Support contact — mailto when a mail app exists, otherwise the
              address itself (review devices often have no mail account). */}
          <TouchableOpacity
            style={styles.legalRow}
            onPress={() => {
              const url = `mailto:${SUPPORT_EMAIL}?subject=EFRED%20Support`;
              // openURL directly (not canOpenURL: on iOS that is false for
              // any scheme not listed in LSApplicationQueriesSchemes).
              Linking.openURL(url)
                .catch(() => showAlert(t.safety.supportFallbackTitle, t.safety.supportFallbackMsg(SUPPORT_EMAIL)));
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.legalRowLabel, isRtl && styles.rtl]}>✉️ {t.safety.supportRowLabel}</Text>
          </TouchableOpacity>
        </View>

        {/* ── Logout ───────────────────────────────────────── */}
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8} disabled={loggingOut}>
          {loggingOut
            ? <ActivityIndicator size="small" color={Colors.red} />
            : <Text style={styles.logoutTxt}>{t.profile.logout}</Text>}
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
            : <Text style={styles.deleteBtnTxt}>{t.profile.deleteAccountBtn}</Text>}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  rtl:  { textAlign: "right", writingDirection: "rtl" },

  topBar: { alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },
  title: { fontSize: 18, fontWeight: "800", color: Colors.text },

  content: { paddingHorizontal: Spacing.md, paddingBottom: 60, gap: Spacing.md },

  card: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md },
  row: { alignItems: "center", justifyContent: "space-between", gap: Spacing.md },
  rowTextWrap: { flex: 1, gap: 2 },
  rowLabel: { ...Typography.body, color: Colors.text, fontWeight: "700" },
  rowHint: { ...Typography.caption, color: Colors.muted },

  langPill: { gap: 6 },
  langBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: BorderRadius.full, backgroundColor: Colors.surfaceHigh, borderWidth: 1, borderColor: Colors.border },
  langBtnOn: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  langTxt: { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  langTxtOn: { color: "#fff" },

  sectionTitle: { ...Typography.caption, color: Colors.muted, fontWeight: "700", marginBottom: Spacing.xs },
  legalRow: { alignItems: "center", paddingVertical: 10 },
  legalRowLabel: { ...Typography.body, color: Colors.text, fontWeight: "600" },

  logoutBtn: { backgroundColor: Colors.redDim, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: Colors.red + "44", marginTop: Spacing.sm },
  logoutTxt: { ...Typography.button, color: Colors.red },

  deleteBtn:    { paddingVertical: 14, alignItems: "center" },
  deleteBtnTxt: { ...Typography.caption, color: Colors.red, opacity: 0.7, fontWeight: "600" },
});
