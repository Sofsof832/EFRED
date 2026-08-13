// components/TimeCapsuleCard.tsx
// "⏳ Zeitkapsel" — solo mode on the Heute screen (app/(tabs)/index.tsx).
// A player seals an introspective answer for 6 months; once sealed_until
// passes, the card glows and opening it reveals the old answer alongside
// a prompt to write a fresh one, then shows both side by side. See
// supabase/sql/time_capsule.sql for the schema/RPCs this talks to.
//
// One card at a time, priority ready-to-reveal > sealed > write-prompt —
// see the bucket derivation in TimeCapsuleCard below. Hidden entirely for
// guests (every RPC here is auth.uid()-gated, same as reactions/follows).
//
// All animations are transform/opacity only, native driver — see
// feedback_animation_rules memory: native and JS driver can never share a
// style object, so nothing here mixes in a JS-driven Animated.Value.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Modal,
  ActivityIndicator,
  StyleSheet,
  Animated,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useAuthStore } from "../store";
import { translations, type Lang } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { timeCapsule as timeCapsuleApi, type TimeCapsuleEntry, type TimeCapsuleQuestion } from "../lib/supabase";
import { showAlert } from "../lib/alert";
import { scheduleTimeCapsuleNotification } from "../lib/notifications";

const MAX_LEN = 500;

// Tile restyle (2026-08 "bring color back" pass) — a distinct amber from
// Colors.amber, per spec. Gradient is a plain (non-Animated) background,
// separate from tileGlowBorder's own native-driver-only opacity pulse
// below (see the file header note — nothing here mixes a JS-driven value
// into that animation's style array).
const TIME_CAPSULE_AMBER = "#EF9F27";
const TIME_CAPSULE_AMBER_LIGHT = "#FFCB80";
const TIME_CAPSULE_GRADIENT: [string, string] = [TIME_CAPSULE_AMBER + "33", Colors.surface];

function pickText(
  row: { text_de: string; text_ar: string; text_en: string | null } | null,
  lang: Lang
): string {
  if (!row) return "";
  if (lang === "DE") return row.text_de;
  if (lang === "AR") return row.text_ar;
  return row.text_en ?? row.text_de;
}

// Same locale mapping the admin panel already uses for date labels
// (app/(tabs)/admin/index.tsx's confirmedForDate) — kept consistent
// rather than inventing a new format here.
function formatDate(iso: string, lang: Lang): string {
  const locale = lang === "AR" ? "ar" : lang === "DE" ? "de" : "en";
  return new Date(iso).toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric" });
}

// ── Root: fetches entries, picks which of the 3 tile states to show ──
export function TimeCapsuleCard({ lang }: { lang: Lang }) {
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);

  const [entries, setEntries] = useState<TimeCapsuleEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [writeVisible, setWriteVisible] = useState(false);
  const [revealEntry, setRevealEntry] = useState<TimeCapsuleEntry | null>(null);

  const fetchEntries = async () => {
    try {
      const rows = await timeCapsuleApi.getMyEntries();
      setEntries(rows);
    } catch (err) {
      console.error("[TimeCapsuleCard] getMyEntries failed:", err);
      setEntries((prev) => prev ?? []);
    } finally {
      setLoading(false);
    }
  };

  // Refetch on every focus, not just mount — a sealed capsule crossing
  // sealed_until while the player is elsewhere in the app (or tapping in
  // from the "message waiting" notification) should show up unsealed the
  // moment they land back on Heute, not only after an app restart. Same
  // poll-on-focus pattern as the Feed header's unread-notification badge
  // (app/(tabs)/feed.tsx).
  useFocusEffect(
    useCallback(() => {
      if (!currentUser) { setLoading(false); return; }
      setLoading(true);
      let cancelled = false;
      timeCapsuleApi.getMyEntries()
        .then((rows) => { if (!cancelled) setEntries(rows); })
        .catch((err) => {
          console.error("[TimeCapsuleCard] getMyEntries failed:", err);
          if (!cancelled) setEntries((prev) => prev ?? []);
        })
        .finally(() => { if (!cancelled) setLoading(false); });
      return () => { cancelled = true; };
    }, [currentUser?.id])
  );

  // Ambient glow — shared by the locked and ready cards, gentle breathing
  // loop, same pattern as the Heute question card's ambientGlowAnim.
  const glowAnim = useRef(new Animated.Value(0.3)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glowAnim, { toValue: 0.85, duration: 1400, useNativeDriver: true }),
        Animated.timing(glowAnim, { toValue: 0.3,  duration: 1400, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [glowAnim]);

  if (!currentUser) return null;
  if (loading || entries === null) return null;

  // Priority: a capsule ready to reveal (unsealed, no reflection written
  // yet) always wins over anything else — that's the emotionally loaded
  // moment. Among several ready at once, show whichever has been waiting
  // longest (earliest sealed_until).
  const readyEntry =
    [...entries]
      .filter((e) => !e.is_sealed && !e.new_answer_text)
      .sort((a, b) => new Date(a.sealed_until).getTime() - new Date(b.sealed_until).getTime())[0] ?? null;

  // Cadence is one new capsule per calendar month (see
  // submit_time_capsule_entry in time_capsule.sql) — the write-prompt
  // shows whenever this month's slot is still free, even if the player
  // has older sealed (or fully completed) capsules sitting from earlier
  // months. Only when this month's own entry is still sealed does the
  // card fall back to showing its countdown instead.
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);
  const thisMonthEntry = readyEntry
    ? null
    : entries.find((e) => new Date(e.created_at) >= startOfMonth) ?? null;

  // This month's capsule already exists but is neither ready-to-reveal
  // nor still sealed — it was sealed AND fully revealed+reflected-on
  // earlier this same month. Nothing pending until next month; showing
  // an empty tile under the label would look broken, so hide the whole
  // section instead.
  if (thisMonthEntry && !thisMonthEntry.is_sealed) return null;

  // thisMonthEntry, if present here, is guaranteed sealed (the guard
  // above already returned for the unsealed+non-ready case).
  const isLocked = !!thisMonthEntry;
  const statusText = readyEntry
    ? t.timeCapsule.tileStatusReady
    : isLocked
    ? t.timeCapsule.tileStatusLocked
    : t.timeCapsule.tileStatusWrite;

  // Same priority as the old three-card layout: ready → open the reveal
  // flow, free-this-month → open the write flow, locked → nothing to open
  // yet (just the countdown-flavored status text).
  const handlePress = () => {
    if (readyEntry) setRevealEntry(readyEntry);
    else if (!isLocked) setWriteVisible(true);
  };

  return (
    <View style={styles.tileWrap}>
      <TouchableOpacity
        style={[styles.tile, isLocked && styles.tileLocked, !!readyEntry && styles.tileReady]}
        onPress={handlePress}
        activeOpacity={isLocked ? 1 : 0.85}
      >
        <LinearGradient
          colors={TIME_CAPSULE_GRADIENT}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFillObject}
        />
        {/* Background flourish — mirrors to the tile's bottom-start corner
            in RTL, same reasoning as the Heute question card's corner
            flourish (a fixed screen-side position would sit oddly once
            the whole layout has mirrored). */}
        <Text style={[styles.tileFlourish, { [isRtl ? "left" : "right"]: -6 } as any]}>⏳</Text>
        {(isLocked || readyEntry) && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.tileGlowBorder,
              readyEntry ? styles.tileGlowBorderReady : styles.tileGlowBorderLocked,
              { opacity: glowAnim },
            ]}
          />
        )}
        <Text style={styles.tileIcon}>⏳</Text>
        <Text style={[styles.tileLabel, isRtl && styles.rtl]} numberOfLines={1}>{t.timeCapsule.tileLabel}</Text>
        <Text style={[styles.tileStatus, !!readyEntry && styles.tileStatusReadyTxt, isRtl && styles.rtl]} numberOfLines={1}>
          {statusText}
        </Text>
      </TouchableOpacity>

      <WriteModal
        visible={writeVisible}
        lang={lang}
        onClose={() => setWriteVisible(false)}
        onSealed={fetchEntries}
      />

      <RevealModal
        entry={revealEntry}
        lang={lang}
        onClose={() => setRevealEntry(null)}
        onDone={() => { setRevealEntry(null); fetchEntries(); }}
      />
    </View>
  );
}

// ── Write modal: pick a question, write, seal ────────────────────
function WriteModal({
  visible, lang, onClose, onSealed,
}: {
  visible: boolean; lang: Lang; onClose: () => void; onSealed: () => void;
}) {
  const t = translations[lang];
  const isRtl = lang === "AR";

  const [qLoading, setQLoading] = useState(true);
  const [question, setQuestion] = useState<TimeCapsuleQuestion | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sealedDate, setSealedDate] = useState<string | null>(null);

  const sealScale   = useRef(new Animated.Value(0.6)).current;
  const sealOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    setText("");
    setSealedDate(null);
    setBusy(false);
    setQLoading(true);
    (async () => {
      try {
        const q = await timeCapsuleApi.getQuestion();
        setQuestion(q);
      } catch (err) {
        console.error("[TimeCapsuleCard] getQuestion failed:", err);
        setQuestion(null);
      } finally {
        setQLoading(false);
      }
    })();
  }, [visible]);

  const handleSeal = async () => {
    if (!question || busy || !text.trim()) return;
    setBusy(true);
    try {
      const row = await timeCapsuleApi.submit(question.id, text.trim());
      scheduleTimeCapsuleNotification(new Date(row.sealed_until), lang).catch(() => {});
      onSealed();
      sealScale.setValue(0.6);
      sealOpacity.setValue(0);
      setSealedDate(formatDate(row.sealed_until, lang));
      Animated.parallel([
        Animated.spring(sealScale,   { toValue: 1, useNativeDriver: true, bounciness: 10, speed: 10 }),
        Animated.timing(sealOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]).start();
    } catch (err: any) {
      console.error("[TimeCapsuleCard] submit failed:", err);
      const message = String(err?.message ?? "");
      if (message.includes("MONTHLY_LIMIT_REACHED")) {
        // Realistically only a race — the write-prompt card that opened
        // this modal already only shows when this month's slot is free
        // (see TimeCapsuleCard's thisMonthEntry gate). Nothing to retry
        // against; just explain and close.
        showAlert("", t.timeCapsule.monthlyLimitMsg);
        onClose();
      } else if (message.includes("ALREADY_ANSWERED")) {
        // Another session/device sealed this exact question while the
        // modal sat open (see time_capsule.sql's submit_time_capsule_entry) —
        // silently swap in a fresh question rather than leaving the player
        // stuck resubmitting against a now-dead one. Their typed answer
        // (`text`) is untouched.
        setQLoading(true);
        try {
          setQuestion(await timeCapsuleApi.getQuestion());
        } catch {
          setQuestion(null);
        } finally {
          setQLoading(false);
        }
      } else {
        showAlert("", t.timeCapsule.submitFailedMsg);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={styles.modalCard}>
            {qLoading ? (
              <ActivityIndicator size="small" color={Colors.amber} />
            ) : sealedDate ? (
              <Animated.View style={[styles.sealedWrap, { opacity: sealOpacity, transform: [{ scale: sealScale }] }]}>
                <Text style={styles.sealedEmoji}>🔒</Text>
                <Text style={[styles.sealedTitle, isRtl && styles.rtl]}>{t.timeCapsule.sealedConfirmTitle}</Text>
                <Text style={[styles.sealedMsg, isRtl && styles.rtl]}>{t.timeCapsule.sealedConfirmMsg(sealedDate)}</Text>
                <TouchableOpacity style={styles.doneBtn} onPress={onClose} activeOpacity={0.85}>
                  <Text style={styles.doneBtnTxt}>{t.timeCapsule.sealedConfirmDoneBtn}</Text>
                </TouchableOpacity>
              </Animated.View>
            ) : question ? (
              <>
                <Text style={[styles.modalQuestion, isRtl && styles.rtl]}>{pickText(question, lang)}</Text>
                <TextInput
                  style={[styles.modalInput, isRtl && styles.rtl]}
                  placeholder={t.timeCapsule.modalPlaceholder}
                  placeholderTextColor={Colors.muted}
                  value={text}
                  onChangeText={(v) => setText(v.slice(0, MAX_LEN))}
                  multiline
                  maxLength={MAX_LEN}
                />
                <Text style={styles.charCounter}>{t.timeCapsule.charCounter(text.length, MAX_LEN)}</Text>
                <View style={[styles.btnRow, flexRow(isRtl)]}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={onClose} activeOpacity={0.8} disabled={busy}>
                    <Text style={styles.cancelBtnTxt}>{t.report.cancelBtn}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.sealBtn, !text.trim() && styles.sealBtnDisabled]}
                    onPress={handleSeal}
                    activeOpacity={0.85}
                    disabled={busy || !text.trim()}
                  >
                    {busy
                      ? <ActivityIndicator size="small" color="#fff" />
                      : <Text style={styles.sealBtnTxt}>{t.timeCapsule.sealBtn}</Text>}
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <Text style={[styles.modalQuestion, isRtl && styles.rtl]}>{t.timeCapsule.noQuestionMsg}</Text>
                <TouchableOpacity style={styles.doneBtn} onPress={onClose} activeOpacity={0.85}>
                  <Text style={styles.doneBtnTxt}>{t.timeCapsule.sealedConfirmDoneBtn}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

// ── Reveal modal: the emotional peak — unlock, past answer, reflect, compare ──
function RevealModal({
  entry, lang, onClose, onDone,
}: {
  entry: TimeCapsuleEntry | null; lang: Lang; onClose: () => void; onDone: () => void;
}) {
  const t = translations[lang];
  const isRtl = lang === "AR";

  const [stage, setStage] = useState<"unlocking" | "past" | "comparison">("unlocking");
  const [reflection, setReflection] = useState("");
  const [busy, setBusy] = useState(false);

  const lockOpacity    = useRef(new Animated.Value(1)).current;
  const quoteOpacity   = useRef(new Animated.Value(0)).current;
  const quoteTranslateY = useRef(new Animated.Value(16)).current;

  useEffect(() => {
    if (!entry) return;
    setStage("unlocking");
    setReflection("");
    setBusy(false);
    lockOpacity.setValue(1);
    quoteOpacity.setValue(0);
    quoteTranslateY.setValue(16);

    // Purely a UI marker server-side — best-effort, never blocks the
    // reveal itself. See time_capsule.sql's revealed_at comment.
    if (!entry.revealed_at) {
      timeCapsuleApi.reveal(entry.id).catch((err) => console.error("[TimeCapsuleCard] reveal failed:", err));
    }

    const timer = setTimeout(() => {
      Animated.timing(lockOpacity, { toValue: 0, duration: 400, useNativeDriver: true }).start();
      Animated.parallel([
        Animated.timing(quoteOpacity, { toValue: 1, duration: 450, useNativeDriver: true }),
        Animated.spring(quoteTranslateY, { toValue: 0, useNativeDriver: true, bounciness: 6, speed: 12 }),
      ]).start();
      setStage("past");
    }, 900);
    return () => clearTimeout(timer);
  }, [entry?.id]);

  if (!entry) return null;

  // Defensive: entry is a snapshot passed down when the ready card was
  // tapped. answer_text is redacted server-side while sealed (see
  // get_my_time_capsule_entries in time_capsule.sql) — a null here past
  // the unlock animation would mean this snapshot was somehow stale.
  // Focus-refetching (above) is what keeps that from happening in
  // practice; this is just the safe fallback instead of rendering an
  // empty quote card.
  if (stage !== "unlocking" && entry.answer_text == null) {
    return (
      <Modal visible transparent animationType="fade" onRequestClose={onClose}>
        <View style={styles.overlay}>
          <View style={styles.modalCard}>
            <Text style={[styles.modalQuestion, isRtl && styles.rtl]}>{t.timeCapsule.loadFailedMsg}</Text>
            <TouchableOpacity style={styles.doneBtn} onPress={onClose} activeOpacity={0.85}>
              <Text style={styles.doneBtnTxt}>{t.timeCapsule.sealedConfirmDoneBtn}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    );
  }

  const handleSubmitReflection = async () => {
    if (!reflection.trim() || busy) return;
    setBusy(true);
    try {
      await timeCapsuleApi.submitReflection(entry.id, reflection.trim());
      setStage("comparison");
    } catch (err) {
      console.error("[TimeCapsuleCard] submitReflection failed:", err);
      showAlert("", t.timeCapsule.submitFailedMsg);
    } finally {
      setBusy(false);
    }
  };

  const questionText = pickText(
    { text_de: entry.question_text_de, text_ar: entry.question_text_ar, text_en: entry.question_text_en },
    lang
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.modalCard, styles.revealCard]}>
          <TouchableOpacity
            style={[styles.closeBtn, isRtl ? styles.closeBtnLeft : styles.closeBtnRight]}
            onPress={onClose}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.closeBtnTxt}>✕</Text>
          </TouchableOpacity>

          {stage === "unlocking" ? (
            <Animated.View style={[styles.unlockWrap, { opacity: lockOpacity }]}>
              <Text style={styles.sealedEmoji}>🔒</Text>
            </Animated.View>
          ) : (
            <Animated.View style={{ opacity: quoteOpacity, transform: [{ translateY: quoteTranslateY }] }}>
              <Text style={[styles.modalQuestion, isRtl && styles.rtl]}>{questionText}</Text>

              {stage === "past" ? (
                <>
                  <View style={styles.quoteCard}>
                    <Text style={[styles.quoteLabel, isRtl && styles.rtl]}>{t.timeCapsule.pastAnswerLabel}</Text>
                    <Text style={[styles.quoteTxt, isRtl && styles.rtl]}>{entry.answer_text}</Text>
                  </View>

                  <Text style={[styles.reflectPrompt, isRtl && styles.rtl]}>{t.timeCapsule.reflectPrompt}</Text>
                  <TextInput
                    style={[styles.modalInput, isRtl && styles.rtl]}
                    placeholder={t.timeCapsule.reflectPlaceholder}
                    placeholderTextColor={Colors.muted}
                    value={reflection}
                    onChangeText={(v) => setReflection(v.slice(0, MAX_LEN))}
                    multiline
                    maxLength={MAX_LEN}
                  />
                  <Text style={styles.charCounter}>{t.timeCapsule.charCounter(reflection.length, MAX_LEN)}</Text>
                  <TouchableOpacity
                    style={[styles.sealBtn, !reflection.trim() && styles.sealBtnDisabled]}
                    onPress={handleSubmitReflection}
                    activeOpacity={0.85}
                    disabled={busy || !reflection.trim()}
                  >
                    {busy
                      ? <ActivityIndicator size="small" color="#fff" />
                      : <Text style={styles.sealBtnTxt}>{t.timeCapsule.reflectSubmitBtn}</Text>}
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <View style={[styles.comparisonRow, flexRow(isRtl)]}>
                    <View style={styles.comparisonCol}>
                      <Text style={styles.comparisonLabel}>{t.timeCapsule.comparisonPastLabel}</Text>
                      <Text style={[styles.comparisonTxt, isRtl && styles.rtl]}>{entry.answer_text}</Text>
                    </View>
                    <View style={styles.comparisonCol}>
                      <Text style={[styles.comparisonLabel, styles.comparisonLabelNow]}>{t.timeCapsule.comparisonNowLabel}</Text>
                      <Text style={[styles.comparisonTxt, isRtl && styles.rtl]}>{reflection}</Text>
                    </View>
                  </View>
                  <TouchableOpacity style={styles.doneBtn} onPress={onDone} activeOpacity={0.85}>
                    <Text style={styles.doneBtnTxt}>{t.timeCapsule.doneBtn}</Text>
                  </TouchableOpacity>
                </>
              )}
            </Animated.View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  rtl: { textAlign: "right", writingDirection: "rtl" },

  // ── Compact "MEHR ENTDECKEN" tile — see app/(tabs)/index.tsx, which
  // renders this side-by-side with JourneyCard's own tile. flex:1 so both
  // share the row evenly. ──
  tileWrap: { flex: 1 },
  tile: {
    flex: 1,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: TIME_CAPSULE_AMBER + "59",
    backgroundColor: Colors.surface,
    paddingVertical: Spacing.md,
    alignItems: "center",
    gap: 4,
    overflow: "hidden",
  },
  tileLocked: { borderColor: "rgba(217,119,6,0.35)", backgroundColor: "#181410" },
  tileReady: { borderColor: Colors.amber, backgroundColor: "#221a0d" },
  tileFlourish: { position: "absolute", bottom: -14, fontSize: 56, opacity: 0.15 },
  tileGlowBorder: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: BorderRadius.lg,
  },
  tileGlowBorderLocked: { borderWidth: 1.5, borderColor: Colors.amber },
  tileGlowBorderReady: { borderWidth: 2, borderColor: Colors.amber },
  tileIcon: { fontSize: 22 },
  tileLabel: { ...Typography.caption, color: TIME_CAPSULE_AMBER_LIGHT, fontWeight: "700" },
  tileStatus: { ...Typography.label, color: TIME_CAPSULE_AMBER + "99" },
  tileStatusReadyTxt: { color: Colors.amber, fontWeight: "700" },

  // ── Modals (shared) ──
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", alignItems: "center", justifyContent: "center", padding: Spacing.lg },
  modalCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: Colors.bg,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  revealCard: { borderColor: "rgba(217,119,6,0.35)" },

  closeBtn: { position: "absolute", top: Spacing.sm, zIndex: 1, padding: Spacing.xs },
  closeBtnRight: { right: Spacing.sm },
  closeBtnLeft: { left: Spacing.sm },
  closeBtnTxt: { color: Colors.muted, fontSize: 16, fontWeight: "700" },

  modalQuestion: { ...Typography.h3, color: Colors.text, marginBottom: Spacing.xs },
  modalInput: {
    minHeight: 90,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.sm,
    color: Colors.text,
    textAlignVertical: "top",
  },
  charCounter: { ...Typography.caption, color: Colors.muted, textAlign: "right" },

  btnRow: { gap: Spacing.sm, marginTop: Spacing.xs },
  cancelBtn: { flex: 1, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.md, paddingVertical: 12, alignItems: "center" },
  cancelBtnTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  sealBtn: { flex: 1, backgroundColor: Colors.amber, borderRadius: BorderRadius.md, paddingVertical: 12, alignItems: "center" },
  sealBtnDisabled: { opacity: 0.4 },
  sealBtnTxt: { ...Typography.caption, color: "#1A1305", fontWeight: "800" },

  // ── Seal confirmation ──
  sealedWrap: { alignItems: "center", gap: Spacing.xs, paddingVertical: Spacing.sm },
  sealedEmoji: { fontSize: 40 },
  sealedTitle: { ...Typography.h2, color: Colors.text },
  sealedMsg: { ...Typography.body, color: Colors.sub, textAlign: "center" },
  doneBtn: { marginTop: Spacing.sm, backgroundColor: Colors.amber, borderRadius: BorderRadius.md, paddingVertical: 12, paddingHorizontal: Spacing.xl, alignItems: "center", alignSelf: "center" },
  doneBtnTxt: { ...Typography.button, color: "#1A1305" },

  // ── Reveal flow ──
  unlockWrap: { alignItems: "center", paddingVertical: Spacing.xl },
  quoteCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderLeftWidth: 3,
    borderLeftColor: Colors.amber,
    padding: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  quoteLabel: { ...Typography.label, color: Colors.amber, fontWeight: "700", marginBottom: 2 },
  quoteTxt: { ...Typography.body, color: Colors.text, fontStyle: "italic" },
  reflectPrompt: { ...Typography.h3, color: Colors.text, marginBottom: Spacing.xs },

  comparisonRow: { gap: Spacing.sm, marginTop: Spacing.xs },
  comparisonCol: { flex: 1, backgroundColor: Colors.surface, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: Colors.border, padding: Spacing.sm, gap: 4 },
  comparisonLabel: { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  comparisonLabelNow: { color: Colors.amber },
  comparisonTxt: { ...Typography.caption, color: Colors.text },
});
