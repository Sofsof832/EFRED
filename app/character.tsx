// app/character.tsx — "Dein Charakter" + KI-Zwilling. Only ever about the
// signed-in player and only visible to them.
//
//   In Zahlen       get_my_character_stats (SQL, nothing leaves the DB)
//   Dein KI-Zwilling (only while the admins have it switched on):
//     intro + consent sheet  -> set_twin_consent (records the text version)
//     portrait card          -> twin Edge Function "build" (Claude reads the
//                               player's own answers — only after consent)
//     "Frag deinen Zwilling" -> "ask"; the twin answers like the player
//     settings               -> sensitive topics on/off, switch off = delete
//                               portrait, chat and guesses at once
// Server side: supabase/sql/ai_character.sql, supabase/functions/twin.
import React, { useCallback, useState } from "react";
import {
  View, Text, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, StyleSheet, Modal, Linking,
  KeyboardAvoidingView, Platform, Switch,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useFocusEffect } from "@react-navigation/native";
import { Colors, Spacing, Typography, BorderRadius, TextOnGold, TextOnTeal } from "../constants/design";
import { twin, type CharacterStats, type TwinMessage, type TwinPersonaRow, type TwinStatus } from "../lib/supabase";
import { useAuthStore, useLangStore } from "../store";
import { translations, type Lang, type Translations } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { showAlert, confirmAlert } from "../lib/alert";
import { PRIVACY_POLICY_URL } from "../lib/legal";
import { SectionHeaderLine } from "../components/SectionHeaderLine";
import { CardFace, CARD_PAPER, type CardSuit } from "../components/PlayingCard";
import { invalidateTwinStatus, loadTwinStatus, useTwinStatus } from "../lib/useTwinStatus";
import {
  majorityKind, majorityShare, orderedTraits, portraitText, traitPosition, twinAccuracy, twinErrorKind, twinStage,
} from "../lib/twin";

const PORTRAIT_SUIT: CardSuit = { ink: "#6D28D9", glyph: "🧬" };
const locale = (lang: Lang) => (lang === "AR" ? "ar" : lang === "DE" ? "de" : "en");

export default function CharacterScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const user = useAuthStore((s) => s.user);
  const uid = user?.id ?? null;

  const status = useTwinStatus();
  const stage = twinStage(status);
  const [stats, setStats] = useState<CharacterStats | null | undefined>(undefined);
  const [persona, setPersona] = useState<TwinPersonaRow | null>(null);
  const [messages, setMessages] = useState<TwinMessage[]>([]);
  const [consentOpen, setConsentOpen] = useState(false);
  const [busy, setBusy] = useState<"consent" | "build" | "ask" | "settings" | null>(null);

  const reload = useCallback(async () => {
    if (!uid) { setStats(null); return; }
    const [s, st] = await Promise.all([twin.stats(), loadTwinStatus(uid, true)]);
    setStats(s);
    if (st?.persona) {
      const [p, m] = await Promise.all([twin.persona(), twin.messages()]);
      setPersona(p);
      setMessages(m);
    } else {
      // The chat only shows next to a portrait.
      setPersona(null);
      setMessages([]);
    }
  }, [uid]);

  useFocusEffect(useCallback(() => { void reload(); }, [reload]));

  const fail = (err: unknown) => {
    const reason = (err as { reason?: string; code?: string } | null)?.reason;
    showAlert("", t.twin.errors[twinErrorKind(reason)]);
  };

  const applyStatus = (next: TwinStatus | null) => invalidateTwinStatus(uid, next);

  // ── Consent / settings ─────────────────────────────────────────
  const agree = async (includeSensitive: boolean) => {
    setBusy("consent");
    try {
      applyStatus(await twin.consent(includeSensitive));
      setConsentOpen(false);
      await reload();
    } catch {
      showAlert("", t.twin.consentFailed);
    } finally {
      setBusy(null);
    }
  };

  const setSensitive = async (value: boolean) => {
    setBusy("settings");
    try {
      applyStatus(await twin.consent(value));
      await reload();
    } catch {
      showAlert("", t.twin.consentFailed);
    } finally {
      setBusy(null);
    }
  };

  const turnOff = () => {
    confirmAlert({
      title: t.twin.turnOffConfirmTitle,
      message: t.twin.turnOffConfirmMsg,
      confirmLabel: t.twin.turnOffBtn,
      cancelLabel: t.twin.cancelBtn,
      destructive: true,
      onConfirm: async () => {
        setBusy("settings");
        try {
          applyStatus(await twin.revoke());
          setPersona(null);
          setMessages([]);
          await reload();
        } catch {
          showAlert("", t.twin.errors.failed);
        } finally {
          setBusy(null);
        }
      },
    });
  };

  // ── AI actions ─────────────────────────────────────────────────
  const build = async () => {
    setBusy("build");
    try {
      await twin.build();
      invalidateTwinStatus(uid);
      await reload();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const ask = async (text: string): Promise<boolean> => {
    const message = text.trim();
    if (!message || busy === "ask") return false;
    const tempId = `local-${Date.now()}`;
    setMessages((m) => [...m, { id: tempId, role: "user", content: message, created_at: new Date().toISOString() }]);
    setBusy("ask");
    try {
      const { reply } = await twin.ask(message);
      setMessages((m) => [...m, { id: `${tempId}-r`, role: "twin", content: reply, created_at: new Date().toISOString() }]);
      return true;
    } catch (err) {
      setMessages((m) => m.filter((x) => x.id !== tempId));
      fail(err);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const clearChat = () => {
    confirmAlert({
      title: t.twin.clearChat,
      message: t.twin.clearChatConfirm,
      confirmLabel: t.twin.clearChat,
      cancelLabel: t.twin.cancelBtn,
      destructive: true,
      onConfirm: async () => {
        try { await twin.clearChat(); setMessages([]); } catch { showAlert("", t.twin.errors.failed); }
      },
    });
  };

  const initial = ([...(user?.display_name || user?.username || "★").trim()][0] ?? "★").toUpperCase();

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.topBar, flexRow(isRtl), { paddingTop: insets.top + Spacing.sm }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7} accessibilityRole="button">
          <Text style={styles.backIcon}>{isRtl ? "→" : "←"}</Text>
        </TouchableOpacity>
        <Text style={[styles.title, isRtl && styles.rtl]} numberOfLines={1}>{t.character.title}</Text>
        <View style={styles.topBarSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 48 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.privateNote, isRtl && styles.rtl]}>{t.character.privateNote}</Text>

        {stats === undefined ? (
          <ActivityIndicator size="large" color={Colors.accent} style={{ marginTop: Spacing.xl }} />
        ) : stats === null ? (
          <Text style={[styles.muted, isRtl && styles.rtl]}>{t.character.notAvailable}</Text>
        ) : (
          <StatsSection t={t} isRtl={isRtl} stats={stats} />
        )}

        {stage !== "hidden" && (
          <View style={styles.twinSection}>
            <SectionHeaderLine emoji="🤖" label={t.twin.title} color={Colors.teal} isRtl={isRtl} />

            {stage === "paused" && <Text style={[styles.body, isRtl && styles.rtl]}>{t.twin.paused}</Text>}

            {stage === "intro" && (
              <View style={styles.introCard}>
                <Text style={[styles.introTxt, isRtl && styles.rtl]}>{t.twin.intro}</Text>
                <TouchableOpacity style={styles.primaryBtn} onPress={() => setConsentOpen(true)} activeOpacity={0.88} accessibilityRole="button">
                  <Text style={styles.primaryTxt}>{t.twin.activateBtn}</Text>
                </TouchableOpacity>
              </View>
            )}

            {stage === "collecting" && status && (
              <View style={styles.introCard}>
                <Text style={[styles.body, isRtl && styles.rtl]}>{t.twin.needMore(status.eligible_answers, status.min_answers)}</Text>
                <View style={[styles.progressTrack, isRtl && styles.flipX]}>
                  <View style={[styles.progressFill, { width: `${Math.min(100, (status.eligible_answers / status.min_answers) * 100)}%` }]} />
                </View>
              </View>
            )}

            {stage === "ready_to_build" && (
              <View style={styles.introCard}>
                <Text style={[styles.body, isRtl && styles.rtl]}>{t.twin.intro}</Text>
                <BuildButton t={t} busy={busy === "build"} label={t.twin.buildBtn} onPress={build} />
              </View>
            )}

            {persona && (stage === "active" || stage === "paused") && (
              <PortraitCard t={t} lang={lang} isRtl={isRtl} persona={persona} initial={initial} />
            )}

            {stage === "active" && persona && (
              <>
                {(() => {
                  const acc = twinAccuracy(stats ?? null);
                  return acc ? <Text style={[styles.accuracy, isRtl && styles.rtl]}>🎯 {t.twin.accuracy(acc.hits, acc.guesses)}</Text> : null;
                })()}
                <BuildButton t={t} busy={busy === "build"} label={t.twin.rebuildBtn} onPress={build} secondary />
                <KnowsBox t={t} isRtl={isRtl} text={persona.twin_prompt} />
                <ChatBox
                  t={t}
                  isRtl={isRtl}
                  messages={messages}
                  asking={busy === "ask"}
                  onAsk={ask}
                  onClear={clearChat}
                />
              </>
            )}

            {(stage === "active" || stage === "ready_to_build" || stage === "collecting" || stage === "paused") && status?.consent && (
              <View style={styles.settings}>
                <Text style={[styles.settingsTitle, isRtl && styles.rtl]}>{t.twin.settingsTitle}</Text>
                {stage !== "paused" && (
                  <View style={[styles.switchRow, flexRow(isRtl)]}>
                    <Text style={[styles.switchTxt, isRtl && styles.rtl]}>{t.twin.sensitiveToggle}</Text>
                    <Switch
                      value={status.consent.include_sensitive}
                      onValueChange={setSensitive}
                      disabled={busy !== null}
                      trackColor={{ true: Colors.teal, false: Colors.well }}
                      thumbColor={Colors.text}
                    />
                  </View>
                )}
                <TouchableOpacity style={styles.dangerBtn} onPress={turnOff} disabled={busy !== null} activeOpacity={0.85} accessibilityRole="button">
                  {busy === "settings"
                    ? <ActivityIndicator size="small" color={Colors.red} />
                    : <Text style={styles.dangerTxt}>{t.twin.turnOff}</Text>}
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <ConsentSheet
        t={t}
        isRtl={isRtl}
        visible={consentOpen}
        busy={busy === "consent"}
        bottomInset={insets.bottom}
        onCancel={() => setConsentOpen(false)}
        onAgree={agree}
      />
    </KeyboardAvoidingView>
  );
}

// ── In Zahlen ─────────────────────────────────────────────────────
function StatsSection({ t, isRtl, stats }: { t: Translations; isRtl: boolean; stats: CharacterStats }) {
  const c = t.character;
  const tiles: { value: number | string; label: string }[] = [
    { value: stats.answers, label: c.statAnswers },
    { value: stats.days, label: c.statDays },
    { value: stats.stories, label: c.statStories },
    { value: stats.avg_length, label: c.statAvgLength },
    { value: stats.reactions_received, label: c.statReactions },
    { value: stats.streak_days ?? 0, label: c.statStreak },
  ];
  const share = majorityShare(stats);
  const typeLabel = (type: string): string => {
    const map: Record<string, string> = {
      hypothetical: t.home.typeHypothetical, confession: t.home.typeConfession, memory: t.home.typeMemory,
      dilemma: t.home.typeDilemma, hot_take: t.home.typeHotTake, prediction: t.home.typePrediction,
      persuade: t.home.typePersuade, superlative: t.home.typeSuperlative, judgment: t.home.typeJudgment,
      perspective: t.home.typePerspective,
    };
    return map[type] ?? type;
  };
  const lanes = [
    { emoji: "🌍", label: t.today5.laneWorld, n: stats.lanes?.world ?? 0 },
    { emoji: "⚽", label: t.today5.laneSport, n: stats.lanes?.sport ?? 0 },
    { emoji: "🤖", label: t.today5.laneAi, n: stats.lanes?.ai ?? 0 },
  ];
  return (
    <>
      <SectionHeaderLine emoji="📊" label={c.numbersTitle} isRtl={isRtl} />
      <View style={[styles.tileGrid, flexRow(isRtl)]}>
        {tiles.map((tile) => (
          <View key={tile.label} style={styles.tile}>
            <Text style={styles.tileValue}>{tile.value}</Text>
            <Text style={styles.tileLabel} numberOfLines={2}>{tile.label}</Text>
          </View>
        ))}
      </View>

      <SectionHeaderLine emoji="⚖️" label={c.majorityTitle} isRtl={isRtl} />
      {share === null ? (
        <Text style={[styles.muted, isRtl && styles.rtl]}>{c.majorityTooFew}</Text>
      ) : (
        <View style={styles.meterCard}>
          <Text style={[styles.meterValue, isRtl && styles.rtl]}>{c.majorityLabel(share)}</Text>
          <View style={[styles.progressTrack, isRtl && styles.flipX]}>
            <View style={[styles.progressFill, { width: `${share}%`, backgroundColor: Colors.gold }]} />
          </View>
          <Text style={[styles.body, isRtl && styles.rtl]}>{c.majorityKinds[majorityKind(share)]}</Text>
        </View>
      )}

      <SectionHeaderLine emoji="🧭" label={c.topicsTitle} isRtl={isRtl} />
      <View style={[styles.chipRow, flexRow(isRtl)]}>
        {lanes.map((l) => (
          <View key={l.label} style={styles.chip}>
            <Text style={styles.chipTxt}>{l.emoji} {l.label} · {l.n}</Text>
          </View>
        ))}
      </View>
      {stats.top_types?.length > 0 && (
        <Text style={[styles.body, isRtl && styles.rtl]}>
          {c.favTypesTitle}: {stats.top_types.map((x) => typeLabel(x.type)).join(" · ")}
        </Text>
      )}
    </>
  );
}

// ── Portrait card ("Deine Karte") ─────────────────────────────────
function PortraitCard({ t, lang, isRtl, persona, initial }: {
  t: Translations; lang: Lang; isRtl: boolean; persona: TwinPersonaRow; initial: string;
}) {
  const p = persona.portrait;
  const text = portraitText(p, lang);
  const date = new Date(persona.built_at).toLocaleDateString(locale(lang), { day: "numeric", month: "short" });
  return (
    <View style={styles.portraitWrap}>
      <CardFace
        suit={PORTRAIT_SUIT}
        rank={initial}
        ribbon={t.twin.portraitTitle}
        isRtl={isRtl}
        footer={<Text style={styles.portraitMeta}>{t.twin.portraitMeta(persona.answers_used, date)}</Text>}
      >
        <Text style={[styles.portraitSummary, isRtl && styles.rtl]}>{text.summary}</Text>
        <View style={[styles.confChip, { alignSelf: isRtl ? "flex-end" : "flex-start" }]}>
          <Text style={styles.confTxt}>{t.twin.confidence[p.confidence] ?? t.twin.confidence.low}</Text>
        </View>

        <Text style={[styles.portraitLabel, isRtl && styles.rtl]}>{t.twin.traitsTitle}</Text>
        {orderedTraits(p.traits).map((tr) => {
          const [left, right] = t.twin.traits[tr.key];
          return <TraitBar key={tr.key} left={left} right={right} score={tr.score} isRtl={isRtl} />;
        })}

        {text.values.length > 0 && (
          <>
            <Text style={[styles.portraitLabel, isRtl && styles.rtl]}>{t.twin.valuesTitle}</Text>
            <View style={[styles.valueRow, flexRow(isRtl)]}>
              {text.values.map((v) => (
                <View key={v} style={styles.valueChip}><Text style={styles.valueTxt}>{v}</Text></View>
              ))}
            </View>
          </>
        )}
        {!!text.style && (
          <>
            <Text style={[styles.portraitLabel, isRtl && styles.rtl]}>{t.twin.styleTitle}</Text>
            <Text style={[styles.portraitStyle, isRtl && styles.rtl]}>{text.style}</Text>
          </>
        )}
      </CardFace>
    </View>
  );
}

function TraitBar({ left, right, score, isRtl }: { left: string; right: string; score: number; isRtl: boolean }) {
  const pos = traitPosition(score);
  const x = isRtl ? 1 - pos : pos;
  return (
    <View
      style={styles.traitRow}
      accessible
      accessibilityLabel={`${left} – ${right}`}
      accessibilityValue={{ min: -100, max: 100, now: Math.round(score) }}
    >
      <View style={[styles.traitLabels, flexRow(isRtl)]}>
        <Text style={[styles.traitLabel, pos < 0.42 && styles.traitLabelOn]}>{left}</Text>
        <Text style={[styles.traitLabel, pos > 0.58 && styles.traitLabelOn]}>{right}</Text>
      </View>
      <View style={styles.traitTrack}>
        <View style={styles.traitMid} />
        <View style={[styles.traitDot, { left: `${x * 100}%` }]} />
      </View>
    </View>
  );
}

function BuildButton({ t, busy, label, onPress, secondary }: {
  t: Translations; busy: boolean; label: string; onPress: () => void; secondary?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <TouchableOpacity
        style={secondary ? styles.secondaryBtn : styles.primaryBtn}
        onPress={onPress}
        disabled={busy}
        activeOpacity={0.88}
        accessibilityRole="button"
        accessibilityState={{ busy }}
      >
        {busy
          ? <ActivityIndicator size="small" color={secondary ? Colors.teal : TextOnGold} />
          : <Text style={secondary ? styles.secondaryTxt : styles.primaryTxt}>{label}</Text>}
      </TouchableOpacity>
      {busy && <Text style={[styles.muted, { textAlign: "center" }]}>{t.twin.building}</Text>}
    </View>
  );
}

function KnowsBox({ t, isRtl, text }: { t: Translations; isRtl: boolean; text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.knowsBox}>
      <TouchableOpacity
        style={[styles.knowsHead, flexRow(isRtl)]}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        activeOpacity={0.8}
      >
        <Text style={[styles.knowsTitle, isRtl && styles.rtl]}>🔎 {t.twin.knowsTitle}</Text>
        <Text style={styles.chevron}>{open ? "▲" : "▼"}</Text>
      </TouchableOpacity>
      {open && (
        <>
          <Text style={[styles.muted, isRtl && styles.rtl]}>{t.twin.knowsHint}</Text>
          {/* English on purpose (the twin's own instructions) — always LTR. */}
          <Text style={styles.knowsText}>{text}</Text>
        </>
      )}
    </View>
  );
}

// ── Chat ──────────────────────────────────────────────────────────
function ChatBox({ t, isRtl, messages, asking, onAsk, onClear }: {
  t: Translations;
  isRtl: boolean;
  messages: TwinMessage[];
  asking: boolean;
  onAsk: (text: string) => Promise<boolean>;
  onClear: () => void;
}) {
  const [draft, setDraft] = useState("");
  const send = async (text: string) => {
    const before = draft;
    setDraft("");
    const ok = await onAsk(text);
    if (!ok) setDraft(before || text);
  };
  return (
    <View style={styles.chatBox}>
      <Text style={[styles.chatTitle, isRtl && styles.rtl]}>💬 {t.twin.chatTitle}</Text>
      <Text style={[styles.muted, isRtl && styles.rtl]}>{t.twin.chatHint}</Text>

      {messages.length === 0 && !asking && (
        <View style={[styles.chipRow, flexRow(isRtl)]}>
          {t.twin.suggestions.map((s) => (
            <TouchableOpacity key={s} style={styles.suggestion} onPress={() => send(s)} activeOpacity={0.85} accessibilityRole="button">
              <Text style={[styles.suggestionTxt, isRtl && styles.rtl]}>{s}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {messages.map((m) => {
        const mine = m.role === "user";
        const alignEnd = mine !== isRtl; // own messages on the reading end
        return (
          <View key={m.id} style={[styles.bubbleRow, { justifyContent: alignEnd ? "flex-end" : "flex-start" }]}>
            <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTwin, alignEnd ? styles.tailEnd : styles.tailStart]}>
              {!mine && <Text style={styles.bubbleName}>🤖 {t.twin.twinName}</Text>}
              <Text style={[mine ? styles.bubbleMineTxt : styles.bubbleTwinTxt, isRtl && styles.rtl]}>{m.content}</Text>
            </View>
          </View>
        );
      })}
      {asking && (
        <View style={[styles.bubbleRow, { justifyContent: isRtl ? "flex-end" : "flex-start" }]}>
          <View style={[styles.bubble, styles.bubbleTwin, styles.thinkingRow, isRtl ? styles.tailEnd : styles.tailStart]}>
            <ActivityIndicator size="small" color={CARD_PAPER.sub} />
            <Text style={styles.bubbleTwinTxt}>{t.twin.thinking}</Text>
          </View>
        </View>
      )}

      <View style={[styles.inputRow, flexRow(isRtl)]}>
        <TextInput
          style={[styles.input, isRtl && styles.rtl]}
          value={draft}
          onChangeText={setDraft}
          placeholder={t.twin.chatPlaceholder}
          placeholderTextColor={Colors.muted}
          maxLength={500}
          multiline
          editable={!asking}
        />
        <TouchableOpacity
          style={[styles.sendBtn, (!draft.trim() || asking) && styles.sendBtnOff]}
          onPress={() => send(draft)}
          disabled={!draft.trim() || asking}
          accessibilityRole="button"
          accessibilityLabel={t.twin.send}
          activeOpacity={0.85}
        >
          <Text style={styles.sendTxt}>{isRtl ? "←" : "→"}</Text>
        </TouchableOpacity>
      </View>
      {messages.length > 0 && (
        <TouchableOpacity onPress={onClear} style={{ alignSelf: "center" }} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={styles.clearTxt}>{t.twin.clearChat}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ── Consent sheet ─────────────────────────────────────────────────
function ConsentSheet({ t, isRtl, visible, busy, bottomInset, onCancel, onAgree }: {
  t: Translations;
  isRtl: boolean;
  visible: boolean;
  busy: boolean;
  bottomInset: number;
  onCancel: () => void;
  onAgree: (includeSensitive: boolean) => void;
}) {
  const [sensitive, setSensitive] = useState(false);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: bottomInset + Spacing.md }]}>
          <Text style={[styles.sheetTitle, isRtl && styles.rtl]}>🤖 {t.twin.consentTitle}</Text>
          <ScrollView style={styles.sheetScroll} contentContainerStyle={{ gap: Spacing.sm }}>
            {t.twin.consentPoints.map((point, i) => (
              <View key={i} style={[styles.point, flexRow(isRtl)]}>
                <Text style={styles.pointDot}>•</Text>
                <Text style={[styles.pointTxt, isRtl && styles.rtl]}>{point}</Text>
              </View>
            ))}
            <TouchableOpacity
              style={[styles.checkRow, flexRow(isRtl)]}
              onPress={() => setSensitive((v) => !v)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: sensitive }}
              activeOpacity={0.8}
            >
              <View style={[styles.checkbox, sensitive && styles.checkboxOn]}>
                {sensitive && <Text style={styles.tick}>✓</Text>}
              </View>
              <Text style={[styles.checkTxt, isRtl && styles.rtl]}>{t.twin.sensitiveToggle}</Text>
            </TouchableOpacity>
            <Text
              style={[styles.link, isRtl && styles.rtl]}
              onPress={() => { Linking.openURL(PRIVACY_POLICY_URL).catch(() => {}); }}
              accessibilityRole="link"
            >
              {t.twin.privacyLink} ↗
            </Text>
          </ScrollView>
          <TouchableOpacity style={styles.primaryBtn} onPress={() => onAgree(sensitive)} disabled={busy} activeOpacity={0.88} accessibilityRole="button">
            {busy ? <ActivityIndicator size="small" color={TextOnGold} /> : <Text style={styles.primaryTxt}>{t.twin.agreeBtn}</Text>}
          </TouchableOpacity>
          <TouchableOpacity style={styles.ghostBtn} onPress={onCancel} disabled={busy} accessibilityRole="button">
            <Text style={styles.ghostTxt}>{t.twin.cancelBtn}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  topBar: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingBottom: Spacing.sm },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  backIcon: { fontSize: 16, color: Colors.text, fontWeight: "700" },
  topBarSpacer: { width: 36, height: 36 },
  title: { ...Typography.body, fontSize: 18, fontWeight: "800", color: Colors.text, flexShrink: 1, textAlign: "center" },
  content: { paddingHorizontal: Spacing.md, gap: Spacing.md },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  flipX: { transform: [{ scaleX: -1 }] },

  privateNote: { ...Typography.caption, color: Colors.muted, fontWeight: "700", textAlign: "center" },
  muted: { ...Typography.caption, color: Colors.muted },
  body: { ...Typography.body, color: Colors.sub },

  tileGrid: { flexWrap: "wrap", gap: Spacing.sm },
  tile: {
    width: "31.5%", flexGrow: 1, minHeight: 76, padding: Spacing.sm, justifyContent: "center", alignItems: "center",
    borderRadius: BorderRadius.md, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
  },
  tileValue: { fontSize: 22, fontWeight: "900", color: Colors.text },
  tileLabel: { ...Typography.label, color: Colors.muted, fontWeight: "700", textAlign: "center" },

  meterCard: { padding: Spacing.md, gap: Spacing.sm, borderRadius: BorderRadius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  meterValue: { fontSize: 16, fontWeight: "900", color: Colors.gold },
  progressTrack: { height: 10, borderRadius: 5, backgroundColor: Colors.well, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 5, backgroundColor: Colors.teal },

  chipRow: { flexWrap: "wrap", gap: Spacing.sm },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: BorderRadius.full, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  chipTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "800" },

  twinSection: { gap: Spacing.md, marginTop: Spacing.sm },
  introCard: { padding: Spacing.md, gap: Spacing.md, borderRadius: BorderRadius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: "rgba(61,217,192,0.45)" },
  introTxt: { fontSize: 15, lineHeight: 22, fontWeight: "700", color: Colors.text },
  accuracy: { fontSize: 15, fontWeight: "800", color: Colors.teal, textAlign: "center" },

  primaryBtn: { backgroundColor: Colors.gold, borderRadius: BorderRadius.md, minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: Spacing.md },
  primaryTxt: { ...Typography.button, color: TextOnGold, fontWeight: "900" },
  secondaryBtn: { borderRadius: BorderRadius.md, minHeight: 44, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: Colors.teal },
  secondaryTxt: { ...Typography.button, color: Colors.teal, fontWeight: "800" },
  ghostBtn: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  ghostTxt: { ...Typography.button, color: Colors.sub },
  dangerBtn: { borderWidth: 1, borderColor: Colors.red, borderRadius: BorderRadius.md, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: Spacing.md },
  dangerTxt: { ...Typography.caption, color: Colors.red, fontWeight: "800", textAlign: "center" },

  portraitWrap: { marginTop: Spacing.xs },
  portraitSummary: { fontSize: 16, lineHeight: 24, fontWeight: "700", color: CARD_PAPER.ink, marginTop: 6 },
  confChip: { marginTop: 8, paddingHorizontal: 10, paddingVertical: 3, borderRadius: BorderRadius.full, backgroundColor: "rgba(109,40,217,0.10)", borderWidth: 1, borderColor: "rgba(109,40,217,0.35)" },
  confTxt: { fontSize: 11, fontWeight: "900", color: PORTRAIT_SUIT.ink, letterSpacing: 0.5, textTransform: "uppercase" },
  portraitLabel: { marginTop: 14, marginBottom: 6, fontSize: 11, fontWeight: "900", color: CARD_PAPER.muted, letterSpacing: 1, textTransform: "uppercase" },
  portraitStyle: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: CARD_PAPER.sub },
  portraitMeta: { fontSize: 11, fontWeight: "700", color: CARD_PAPER.muted, textAlign: "center" },

  traitRow: { marginBottom: 10, gap: 4 },
  traitLabels: { justifyContent: "space-between" },
  traitLabel: { fontSize: 12, fontWeight: "700", color: CARD_PAPER.muted },
  traitLabelOn: { color: PORTRAIT_SUIT.ink, fontWeight: "900" },
  traitTrack: { height: 8, borderRadius: 4, backgroundColor: CARD_PAPER.well, borderWidth: 1, borderColor: CARD_PAPER.hairline, justifyContent: "center" },
  traitMid: { position: "absolute", left: "50%", width: 1, height: 12, marginLeft: -0.5, backgroundColor: CARD_PAPER.wellBorder },
  traitDot: { position: "absolute", width: 16, height: 16, marginLeft: -8, borderRadius: 8, backgroundColor: PORTRAIT_SUIT.ink, borderWidth: 2, borderColor: "#FFFFFF" },

  valueRow: { flexWrap: "wrap", gap: 6 },
  valueChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full, backgroundColor: CARD_PAPER.well, borderWidth: 1, borderColor: CARD_PAPER.wellBorder },
  valueTxt: { fontSize: 13, fontWeight: "800", color: CARD_PAPER.ink },

  knowsBox: { padding: Spacing.md, gap: Spacing.sm, borderRadius: BorderRadius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  knowsHead: { alignItems: "center", justifyContent: "space-between", minHeight: 28 },
  knowsTitle: { ...Typography.body, fontWeight: "800", color: Colors.text, flexShrink: 1 },
  knowsText: { ...Typography.caption, color: Colors.sub, lineHeight: 18, textAlign: "left", writingDirection: "ltr" },
  chevron: { color: Colors.muted, fontSize: 12 },

  chatBox: { padding: Spacing.md, gap: Spacing.sm, borderRadius: BorderRadius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: "rgba(61,217,192,0.35)" },
  chatTitle: { fontSize: 16, fontWeight: "900", color: Colors.text },
  suggestion: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.teal, backgroundColor: Colors.tealDim, maxWidth: "100%" },
  suggestionTxt: { ...Typography.caption, color: Colors.text, fontWeight: "700" },
  bubbleRow: { flexDirection: "row" },
  bubble: { maxWidth: "86%", paddingHorizontal: 12, paddingVertical: 9, borderRadius: 16, gap: 2 },
  bubbleMine: { backgroundColor: Colors.accent },
  bubbleTwin: { backgroundColor: CARD_PAPER.face[0] },
  tailEnd: { borderBottomRightRadius: 4 },
  tailStart: { borderBottomLeftRadius: 4 },
  bubbleName: { fontSize: 10, fontWeight: "900", color: PORTRAIT_SUIT.ink, letterSpacing: 0.5, textTransform: "uppercase" },
  bubbleMineTxt: { fontSize: 15, lineHeight: 21, color: "#FFFFFF", fontWeight: "600" },
  bubbleTwinTxt: { fontSize: 15, lineHeight: 21, color: CARD_PAPER.ink, fontWeight: "600" },
  thinkingRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  inputRow: { alignItems: "flex-end", gap: Spacing.sm, marginTop: 4 },
  input: {
    flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: Spacing.md, paddingTop: 11, paddingBottom: 11,
    borderRadius: BorderRadius.md, backgroundColor: Colors.bg, borderWidth: 1, borderColor: Colors.border, color: Colors.text, fontSize: 15,
  },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.gold, alignItems: "center", justifyContent: "center" },
  sendBtnOff: { backgroundColor: Colors.border },
  sendTxt: { fontSize: 20, fontWeight: "900", color: TextOnGold },
  clearTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "700", textDecorationLine: "underline" },

  settings: { padding: Spacing.md, gap: Spacing.md, borderRadius: BorderRadius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  settingsTitle: { ...Typography.label, color: Colors.muted, fontWeight: "900", letterSpacing: 1, textTransform: "uppercase" },
  switchRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.md },
  switchTxt: { ...Typography.body, color: Colors.text, fontWeight: "600", flex: 1 },

  backdrop: { flex: 1, backgroundColor: "rgba(10,4,24,0.72)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: Colors.bgGradientMid, borderTopLeftRadius: BorderRadius.xl, borderTopRightRadius: BorderRadius.xl,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.lg, gap: Spacing.md,
  },
  sheetTitle: { fontSize: 20, fontWeight: "900", color: Colors.text },
  sheetScroll: { maxHeight: 420 },
  point: { gap: Spacing.sm, alignItems: "flex-start" },
  pointDot: { color: Colors.teal, fontSize: 16, lineHeight: 21, fontWeight: "900" },
  pointTxt: { flex: 1, fontSize: 14, lineHeight: 21, color: Colors.sub, fontWeight: "500" },
  checkRow: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.sm },
  checkbox: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: Colors.muted, alignItems: "center", justifyContent: "center" },
  checkboxOn: { backgroundColor: Colors.teal, borderColor: Colors.teal },
  tick: { color: TextOnTeal, fontWeight: "900", fontSize: 14 },
  checkTxt: { flex: 1, fontSize: 14, lineHeight: 20, color: Colors.text, fontWeight: "700" },
  link: { ...Typography.caption, color: Colors.teal, fontWeight: "800" },
});
