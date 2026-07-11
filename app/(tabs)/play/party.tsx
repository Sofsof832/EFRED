import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Animated,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Spacing, Typography, BorderRadius } from "../../../constants/design";
import { useLangStore } from "../../../store";
import { translations, LANGS, type Lang } from "../../../lib/i18n";
import { flexRow } from "../../../lib/rtl";

// ── Types ──────────────────────────────────────────────────────
type Phase = "entry" | "lobby" | "style" | "answering" | "voting" | "scoreboard";
type Style = "funny" | "honest" | "brave" | "empathy";

interface Player {
  id: number;
  name: string;
  avatar: string;
  score: number;
  isHost: boolean;
  isYou: boolean;
}

interface PlayerAnswer {
  playerId: number;
  text: string;
  style: Style;
  votes: number;
}

// ── Static content ─────────────────────────────────────────────
const STYLE_META: { key: Style; emoji: string; color: string }[] = [
  { key: "funny",   emoji: "😂", color: Colors.amber   },
  { key: "honest",  emoji: "💙", color: "#0F766E" },
  { key: "brave",   emoji: "🔥", color: Colors.red     },
  { key: "empathy", emoji: "🤝", color: Colors.accent  },
];

const MOCK_PLAYERS: Player[] = [
  { id: 1, name: "Du",    avatar: "😎", score: 0, isHost: true,  isYou: true  },
  { id: 2, name: "Amir",  avatar: "🎭", score: 0, isHost: false, isYou: false },
  { id: 3, name: "Sara",  avatar: "🌟", score: 0, isHost: false, isYou: false },
  { id: 4, name: "Lena",  avatar: "🔥", score: 0, isHost: false, isYou: false },
];

const MOCK_ANSWERS: Record<Lang, Omit<PlayerAnswer, "votes">[]> = {
  DE: [
    { playerId: 2, text: "Ich würde endlich Bücher lesen und schlafen, was ich vergessen hatte 😂", style: "funny"   },
    { playerId: 3, text: "Ich würde merken, wie abhängig ich wirklich bin — und das wäre brutal ehrlich.", style: "honest" },
    { playerId: 4, text: "Ich würde die Herausforderung annehmen und versuchen produktiver zu sein.",      style: "brave"  },
  ],
  AR: [
    { playerId: 2, text: "سأقرأ الكتب وأنام بشكل صحيح، وهو ما نسيته 😂",            style: "funny"   },
    { playerId: 3, text: "سأدرك مدى اعتمادي الحقيقي على الإنترنت — وسيكون صادماً.", style: "honest"  },
    { playerId: 4, text: "سأتقبل التحدي وأحاول أن أكون أكثر إنتاجية.",              style: "brave"   },
  ],
  EN: [
    { playerId: 2, text: "I'd finally read books and sleep properly — things I forgot how to do 😂", style: "funny"   },
    { playerId: 3, text: "I'd realize just how dependent I actually am — and that would be brutal.", style: "honest" },
    { playerId: 4, text: "I'd take the challenge and try to be more productive.",                    style: "brave"  },
  ],
};

const ANSWER_TIME = 45;

function generateCode(): string {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// ── Component ──────────────────────────────────────────────────
export default function PartyScreen() {
  const insets = useSafeAreaInsets();
  const { lang, setLang } = useLangStore();
  const t = translations[lang];

  const [phase,     setPhase]     = useState<Phase>("entry");
  const [roomCode,  setRoomCode]  = useState("");
  const [joinInput, setJoinInput] = useState("");
  const [players,   setPlayers]   = useState<Player[]>(MOCK_PLAYERS);
  const [style,     setStyle]     = useState<Style | null>(null);
  const [input,     setInput]     = useState("");
  const [timeLeft,  setTimeLeft]  = useState(ANSWER_TIME);
  const [answers,   setAnswers]   = useState<PlayerAnswer[]>([]);
  const [votedId,   setVotedId]   = useState<number | null>(null);

  const timerRef    = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressAnim = useRef(new Animated.Value(1)).current;
  const fadeAnim    = useRef(new Animated.Value(1)).current;

  useEffect(() => () => stopTimer(), []);

  // ── Timer ─────────────────────────────────────────────────────
  const startTimer = () => {
    setTimeLeft(ANSWER_TIME);
    progressAnim.setValue(1);
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: ANSWER_TIME * 1000,
      useNativeDriver: false,
    }).start();
    timerRef.current = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) { clearInterval(timerRef.current!); handleTimeUp(); return 0; }
        return t - 1;
      });
    }, 1000);
  };

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    progressAnim.stopAnimation();
  };

  const handleTimeUp = () => {
    submitAnswer(true);
  };

  // ── Room actions ───────────────────────────────────────────────
  const handleCreate = () => {
    const code = generateCode();
    setRoomCode(code);
    setPhase("lobby");
  };

  const handleJoin = () => {
    const code = joinInput.trim().toUpperCase();
    if (code.length < 6) {
      Alert.alert(t.party.invalidCodeTitle, t.party.invalidCodeMsg);
      return;
    }
    setRoomCode(code);
    setPhase("lobby");
  };

  const handleStart = () => {
    setPhase("style");
  };

  // ── Style + answer ─────────────────────────────────────────────
  const handleStyleSelect = (s: Style) => {
    setStyle(s);
    setPhase("answering");
    startTimer();
  };

  const submitAnswer = (timedOut = false) => {
    stopTimer();
    const myText = timedOut || !input.trim() ? t.common.noAnswer : input.trim();
    const myAnswer: PlayerAnswer = { playerId: 1, text: myText, style: style ?? "honest", votes: 0 };
    const others = MOCK_ANSWERS[lang].map((a) => ({ ...a, votes: 0 }));
    setAnswers([myAnswer, ...others]);
    setInput("");
    setPhase("voting");
  };

  // ── Vote ───────────────────────────────────────────────────────
  const handleVote = (pid: number) => {
    if (votedId !== null || pid === 1) return;
    setVotedId(pid);
    setAnswers((prev) =>
      prev
        .map((a) => (a.playerId === pid ? { ...a, votes: a.votes + 1 } : a))
        .sort((a, b) => b.votes - a.votes)
    );
    setTimeout(() => {
      setPlayers((prev) =>
        prev.map((p) => {
          if (p.id === pid) return { ...p, score: p.score + 100 };
          if (p.id === 2 || p.id === 3) return { ...p, score: p.score + Math.floor(Math.random() * 60) + 20 };
          return p;
        })
      );
      setPhase("scoreboard");
    }, 900);
  };

  // ── Reset ──────────────────────────────────────────────────────
  const handleReset = () => {
    stopTimer();
    setPhase("lobby");
    setStyle(null);
    setInput("");
    setTimeLeft(ANSWER_TIME);
    setVotedId(null);
    setAnswers([]);
    progressAnim.setValue(1);
  };

  const handleLeave = () => {
    stopTimer();
    setPhase("entry");
    setRoomCode("");
    setJoinInput("");
    setStyle(null);
    setInput("");
    setVotedId(null);
    setAnswers([]);
    setPlayers(MOCK_PLAYERS.map((p) => ({ ...p, score: 0 })));
    progressAnim.setValue(1);
  };

  const switchLang = (l: Lang) => {
    if (l === lang) return;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
  };

  const isRtl       = lang === "AR";
  const timerColor  = timeLeft <= 10 ? Colors.red : Colors.accent;
  const sortedPlayers = [...players].sort((a, b) => b.score - a.score);

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Top bar ─────────────────────────────────────── */}
        <View style={[styles.topBar, flexRow(isRtl)]}>
          <Text style={styles.wordmark}>
            {phase === "entry" ? "Party" : `Party  ·  ${roomCode}`}
          </Text>
          <View style={styles.topRight}>
            <View style={styles.langPill}>
              {LANGS.map((l) => (
                <TouchableOpacity key={l} onPress={() => switchLang(l)}
                  style={[styles.langBtn, lang === l && styles.langBtnOn]} activeOpacity={0.7}>
                  <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {phase !== "entry" && (
              <TouchableOpacity onPress={handleLeave} style={styles.leaveBtn}>
                <Text style={styles.leaveTxt}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ════════════════════════════════════════════════
              PHASE: ENTRY
          ════════════════════════════════════════════════ */}
          {phase === "entry" && (
            <View style={styles.entryWrap}>
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>{t.party.playWithFriends}</Text>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>{t.party.playerCount}</Text>

              {/* Create */}
              <TouchableOpacity style={styles.createBtn} onPress={handleCreate} activeOpacity={0.85}>
                <Text style={styles.createBtnEmoji}>🎉</Text>
                <View>
                  <Text style={styles.createBtnTitle}>{t.party.createRoom}</Text>
                  <Text style={styles.createBtnSub}>{t.party.youBecomeHost}</Text>
                </View>
              </TouchableOpacity>

              {/* Divider */}
              <View style={[styles.dividerRow, flexRow(isRtl)]}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerTxt}>{t.party.orJoin}</Text>
                <View style={styles.dividerLine} />
              </View>

              {/* Join */}
              <View style={[styles.joinRow, flexRow(isRtl)]}>
                <TextInput
                  style={[styles.codeInput, isRtl && styles.rtl]}
                  placeholder={t.party.codePlaceholder}
                  placeholderTextColor={Colors.muted}
                  value={joinInput}
                  onChangeText={(text) => setJoinInput(text.toUpperCase().slice(0, 6))}
                  autoCapitalize="characters"
                  maxLength={6}
                />
                <TouchableOpacity
                  style={[styles.joinBtn, joinInput.trim().length < 6 && styles.joinBtnOff]}
                  onPress={handleJoin}
                  disabled={joinInput.trim().length < 6}
                  activeOpacity={0.85}
                >
                  <Text style={styles.joinBtnTxt}>{t.party.join}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: LOBBY
          ════════════════════════════════════════════════ */}
          {phase === "lobby" && (
            <View>
              {/* Room code card */}
              <View style={styles.codeCard}>
                <Text style={styles.codeCardLabel}>{t.party.roomCodeLabel}</Text>
                <Text style={styles.codeCardCode}>{roomCode}</Text>
                <Text style={styles.codeCardHint}>{t.party.shareCode}</Text>
              </View>

              {/* Players */}
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {t.party.playersReady(players.length)}
              </Text>
              <View style={styles.playersGrid}>
                {players.map((p) => (
                  <View key={p.id} style={[styles.playerChip, flexRow(isRtl), p.isYou && styles.playerChipYou]}>
                    <View style={[styles.playerAvatar, p.isYou && styles.playerAvatarYou]}>
                      <Text style={styles.playerAvatarEmoji}>{p.avatar}</Text>
                    </View>
                    <Text style={styles.playerName}>{p.name}</Text>
                    {p.isHost && <Text style={styles.hostBadge}>👑</Text>}
                  </View>
                ))}
              </View>

              {/* Start (host only) */}
              <TouchableOpacity style={styles.startBtn} onPress={handleStart} activeOpacity={0.85}>
                <Text style={styles.startBtnTxt}>{t.party.startGame}</Text>
              </TouchableOpacity>
              <Text style={[styles.hint, isRtl && styles.rtl]}>{t.party.hostHint}</Text>
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: STYLE
          ════════════════════════════════════════════════ */}
          {(phase === "style" || phase === "answering") && (
            <View style={styles.questionCard}>
              <View style={styles.accentBar} />
              <Text style={[styles.qLabel, isRtl && styles.rtl]}>{t.party.partyRound}</Text>
              <Text style={[styles.qText, isRtl && styles.rtl]}>{t.party.question}</Text>
            </View>
          )}

          {phase === "style" && (
            <View>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.common.chooseStyle}</Text>
              <View style={styles.styleGrid}>
                {STYLE_META.map(({ key, emoji, color }) => (
                  <TouchableOpacity key={key}
                    style={[styles.styleCard, { borderColor: color + "55" }]}
                    onPress={() => handleStyleSelect(key)} activeOpacity={0.75}>
                    <View style={[styles.styleIconWrap, { backgroundColor: color + "22" }]}>
                      <Text style={styles.styleIcon}>{emoji}</Text>
                    </View>
                    <Text style={[styles.styleCardLabel, { color: Colors.text }]}>{t.common.styles[key]}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: ANSWERING
          ════════════════════════════════════════════════ */}
          {phase === "answering" && (
            <View>
              {/* Timer */}
              <View style={[styles.timerRow, flexRow(isRtl)]}>
                <View style={[styles.timerTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                  <Animated.View style={[styles.timerFill, {
                    width: progressAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
                    backgroundColor: timerColor,
                  }]} />
                </View>
                <Text style={[styles.timerNum, { color: timerColor }]}>{timeLeft}s</Text>
              </View>

              {style && (() => {
                const m = STYLE_META.find((s) => s.key === style)!;
                return (
                  <View style={[styles.activeBadge, { borderColor: m.color, backgroundColor: m.color + "18" }]}>
                    <Text style={styles.activeBadgeEmoji}>{m.emoji}</Text>
                    <Text style={[styles.activeBadgeTxt, { color: m.color }]}>{t.common.styles[style]}</Text>
                  </View>
                );
              })()}

              <View style={styles.inputWrap}>
                <TextInput
                  style={[styles.input, isRtl && styles.rtl]}
                  placeholder={t.party.placeholder}
                  placeholderTextColor={Colors.muted}
                  value={input}
                  onChangeText={(text) => setInput(text.slice(0, 80))}
                  multiline maxLength={80} textAlignVertical="top" autoFocus
                />
                <Text style={styles.charCount}>{input.length}/80</Text>
              </View>

              <TouchableOpacity
                style={[styles.submitBtn, !input.trim() && styles.submitBtnOff]}
                onPress={() => submitAnswer(false)} disabled={!input.trim()} activeOpacity={0.85}>
                <Text style={styles.submitTxt}>{t.party.submit}</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: VOTING
          ════════════════════════════════════════════════ */}
          {phase === "voting" && (
            <View>
              <View style={styles.questionCard}>
                <View style={styles.accentBar} />
                <Text style={[styles.qLabel, isRtl && styles.rtl]}>{t.party.partyRound}</Text>
                <Text style={[styles.qText, isRtl && styles.rtl]}>{t.party.question}</Text>
              </View>

              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.common.voteForBest}</Text>

              {answers.map((a, idx) => {
                const p        = players.find((pl) => pl.id === a.playerId)!;
                const m        = STYLE_META.find((s) => s.key === a.style)!;
                const isVoted  = votedId === a.playerId;
                const isOwn    = a.playerId === 1;
                const revealed = votedId !== null;

                const anonLabel = isOwn
                  ? t.common.ownTag
                  : t.party.playerLabel(idx + 1);

                const displayAvatar = revealed || isOwn ? p?.avatar : "👤";
                const displayName   = revealed || isOwn ? p?.name   : anonLabel;

                return (
                  <TouchableOpacity key={a.playerId}
                    style={[styles.answerCard, isOwn && styles.answerCardOwn, isVoted && styles.answerCardVoted]}
                    onPress={() => handleVote(a.playerId)}
                    activeOpacity={isOwn || votedId !== null ? 1 : 0.75}
                    disabled={isOwn || votedId !== null}>
                    <View style={[styles.answerTop, flexRow(isRtl)]}>
                      <View style={[styles.playerRow, flexRow(isRtl)]}>
                        <Text style={styles.answerAvatar}>{displayAvatar}</Text>
                        <Text style={[styles.answerPlayerName, !revealed && !isOwn && styles.answerPlayerNameAnon]}>
                          {displayName}
                        </Text>
                        <View style={[styles.styleBadge, { backgroundColor: m.color + "22" }]}>
                          <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                          <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{t.common.styles[a.style]}</Text>
                        </View>
                      </View>
                      {isOwn
                        ? <Text style={styles.ownTag}>{t.common.ownTag}</Text>
                        : votedId === null
                          ? <Text style={styles.voteHint}>{t.common.voteHint}</Text>
                          : revealed
                            ? <Text style={styles.revealedTag}>{t.party.revealed}</Text>
                            : null}
                    </View>
                    <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                    {isVoted && (
                      <Text style={styles.votedMark}>❤️ {t.common.yourPick}</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: SCOREBOARD
          ════════════════════════════════════════════════ */}
          {phase === "scoreboard" && (
            <View>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{t.party.scoreboard}</Text>

              {sortedPlayers.map((p, i) => {
                const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`;
                const maxScore = sortedPlayers[0].score || 1;
                const barPct = (p.score / maxScore) * 100;
                return (
                  <View key={p.id} style={[styles.scoreRow, p.isYou && styles.scoreRowYou, i === 0 && styles.scoreRowFirst]}>
                    {i === 0 && <View style={styles.scoreRowGlow} />}
                    <Text style={styles.scoreMedal}>{medal}</Text>
                    <Text style={styles.scoreAvatar}>{p.avatar}</Text>
                    <View style={styles.scoreBody}>
                      <View style={[styles.scoreNameRow, flexRow(isRtl)]}>
                        <Text style={styles.scoreName}>{p.name}</Text>
                        {p.isHost && <Text style={styles.scoreHostBadge}>👑</Text>}
                        {p.isYou && <Text style={styles.scoreYouBadge}>{t.common.ownTag}</Text>}
                      </View>
                      <View style={[styles.scoreBarRow, flexRow(isRtl)]}>
                        <View style={[styles.scoreTrack, isRtl && { transform: [{ scaleX: -1 }] }]}>
                          <View style={[styles.scoreFill, {
                            width: `${barPct}%` as any,
                            backgroundColor: i === 0 ? Colors.amber : Colors.accent,
                          }]} />
                        </View>
                        <Text style={[styles.scorePoints, { color: i === 0 ? Colors.amber : Colors.sub }]}>
                          {p.score} XP
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              })}

              {/* Actions */}
              <View style={styles.scoreActions}>
                <TouchableOpacity style={styles.newRoundBtn} onPress={handleReset} activeOpacity={0.85}>
                  <Text style={styles.newRoundTxt}>{t.common.newRound}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.leaveRoomBtn} onPress={handleLeave} activeOpacity={0.85}>
                  <Text style={styles.leaveRoomTxt}>{t.party.leaveLobby}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 120 },

  topBar:   { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.xl },
  wordmark: { fontSize: 18, fontWeight: "800", color: Colors.text, letterSpacing: -0.3, flex: 1 },
  topRight: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  langPill: { flexDirection: "row", backgroundColor: Colors.surface, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border, padding: 3, gap: 2 },
  langBtn:  { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn:{ backgroundColor: Colors.accent },
  langTxt:  { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  langTxtOn:{ color: "#fff" },
  leaveBtn: { backgroundColor: Colors.surface, borderRadius: BorderRadius.full, width: 32, height: 32, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: Colors.border },
  leaveTxt: { ...Typography.label, color: Colors.muted, fontWeight: "700" },

  entryWrap:  { paddingTop: Spacing.lg },
  entryTitle: { fontSize: 28, fontWeight: "800", color: Colors.text, letterSpacing: -0.5, marginBottom: Spacing.xs },
  entrySub:   { ...Typography.body, color: Colors.muted, marginBottom: Spacing.xl },
  createBtn:  { flexDirection: "row", alignItems: "center", gap: Spacing.md, backgroundColor: Colors.accent, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  createBtnEmoji: { fontSize: 32 },
  createBtnTitle: { ...Typography.h2, color: "#fff" },
  createBtnSub:   { ...Typography.caption, color: "rgba(255,255,255,0.65)" },
  dividerRow:  { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.lg },
  dividerLine: { flex: 1, height: 1, backgroundColor: Colors.border },
  dividerTxt:  { ...Typography.caption, color: Colors.muted },
  joinRow:     { flexDirection: "row", gap: Spacing.sm },
  codeInput:   { flex: 1, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: Spacing.md, paddingVertical: 14, ...Typography.h2, color: Colors.text, letterSpacing: 4 },
  joinBtn:     { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingHorizontal: Spacing.md, justifyContent: "center", borderWidth: 1, borderColor: Colors.accent },
  joinBtnOff:  { borderColor: Colors.border, opacity: 0.5 },
  joinBtnTxt:  { ...Typography.button, color: Colors.accent },

  codeCard:       { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.xl, alignItems: "center", borderWidth: 1, borderColor: Colors.border, marginBottom: Spacing.lg, gap: Spacing.sm },
  codeCardLabel:  { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.5 },
  codeCardCode:   { fontSize: 40, fontWeight: "900", color: Colors.text, letterSpacing: 8 },
  codeCardHint:   { ...Typography.caption, color: Colors.muted, textAlign: "center" },
  sectionLabel:   { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
  playersGrid:    { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.lg },
  playerChip:     { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: Colors.surface, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: Colors.border },
  playerChipYou:  { borderColor: Colors.accent, backgroundColor: Colors.accentDim },
  playerAvatar:   { width: 28, height: 28, borderRadius: 14, backgroundColor: Colors.surfaceHigh, justifyContent: "center", alignItems: "center" },
  playerAvatarYou:{ backgroundColor: Colors.accent },
  playerAvatarEmoji: { fontSize: 16 },
  playerName:     { ...Typography.body, color: Colors.text, fontWeight: "600" },
  hostBadge:      { fontSize: 14 },
  startBtn:       { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 16, alignItems: "center", marginBottom: Spacing.sm, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  startBtnTxt:    { ...Typography.button, color: "#fff", fontSize: 17 },
  hint:           { ...Typography.caption, color: Colors.muted, textAlign: "center" },

  questionCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  accentBar:    { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: Colors.accent },
  qLabel:       { ...Typography.label, color: Colors.accent, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: Spacing.sm, marginTop: 2 },
  qText:        { fontSize: 20, fontWeight: "700", color: Colors.text, lineHeight: 28 },

  styleGrid:     { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: Spacing.md },
  styleCard:     { width: "47.5%", backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingVertical: 12, paddingHorizontal: 12, alignItems: "center", borderWidth: 1, borderColor: Colors.border, gap: 4 },
  styleIconWrap: { width: 36, height: 36, borderRadius: BorderRadius.full, justifyContent: "center", alignItems: "center" },
  styleIcon:     { fontSize: 20 },
  styleCardLabel:{ ...Typography.body, fontWeight: "700" },

  timerRow:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.md },
  timerTrack: { flex: 1, height: 10, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  timerFill:  { height: "100%", borderRadius: BorderRadius.full },
  timerNum:   { fontSize: 16, fontWeight: "900", minWidth: 36, textAlign: "right" },

  activeBadge:      { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: BorderRadius.full, paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1, marginBottom: Spacing.md, alignSelf: "flex-start" },
  activeBadgeEmoji: { fontSize: 16 },
  activeBadgeTxt:   { ...Typography.body, fontWeight: "600" },

  inputWrap:    { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, marginBottom: Spacing.sm },
  input:        { ...Typography.body, color: Colors.text, minHeight: 80, textAlignVertical: "top" },
  charCount:    { ...Typography.caption, color: Colors.muted, textAlign: "right", marginTop: 6 },
  submitBtn:    { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 15, alignItems: "center", marginBottom: Spacing.lg, shadowColor: Colors.accent, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 14, elevation: 6 },
  submitBtnOff: { opacity: 0.35, shadowOpacity: 0 },
  submitTxt:    { ...Typography.button, color: "#fff", fontSize: 16 },

  answerCard:      { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border, gap: Spacing.sm },
  answerCardOwn:   { borderColor: Colors.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  answerCardVoted: { borderColor: "#BE185D", backgroundColor: "rgba(190,24,93,0.07)" },
  answerTop:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  playerRow:       { flexDirection: "row", alignItems: "center", gap: 6, flex: 1 },
  answerAvatar:    { fontSize: 18 },
  answerPlayerName:{ ...Typography.caption, color: Colors.sub, fontWeight: "600", marginRight: 4 },
  styleBadge:      { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  styleBadgeEmoji: { fontSize: 12 },
  styleBadgeTxt:   { ...Typography.caption, fontWeight: "600" },
  ownTag:             { ...Typography.caption, color: Colors.accent, fontWeight: "700" },
  answerPlayerNameAnon: { color: Colors.muted, fontStyle: "italic" },
  revealedTag:        { ...Typography.caption, color: Colors.green, fontWeight: "600" },
  voteHint:           { ...Typography.caption, color: Colors.muted },
  answerTxt:       { ...Typography.body, color: Colors.text, lineHeight: 22 },
  votedMark:       { ...Typography.caption, color: "#BE185D", fontWeight: "600" },

  scoreRow:      { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: Colors.border, overflow: "hidden" },
  scoreRowYou:   { borderColor: Colors.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  scoreRowFirst: { borderColor: Colors.amber },
  scoreRowGlow:  { position: "absolute", top: 0, left: 0, right: 0, height: 2, backgroundColor: Colors.amber },
  scoreMedal:    { fontSize: 20, width: 28 },
  scoreAvatar:   { fontSize: 22 },
  scoreBody:     { flex: 1 },
  scoreNameRow:  { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  scoreName:     { ...Typography.body, color: Colors.text, fontWeight: "700" },
  scoreHostBadge:{ fontSize: 13 },
  scoreYouBadge: { ...Typography.caption, color: Colors.accent, fontWeight: "700", backgroundColor: Colors.accentDim, paddingHorizontal: 6, paddingVertical: 1, borderRadius: BorderRadius.full },
  scoreBarRow:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  scoreTrack:    { flex: 1, height: 5, backgroundColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  scoreFill:     { height: "100%", borderRadius: BorderRadius.full },
  scorePoints:   { ...Typography.caption, fontWeight: "700", minWidth: 50, textAlign: "right" },
  scoreActions:  { marginTop: Spacing.xl, borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: Spacing.lg, gap: Spacing.sm },
  newRoundBtn:   { backgroundColor: Colors.accent, borderRadius: BorderRadius.lg, paddingVertical: 16, alignItems: "center", shadowColor: Colors.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  newRoundTxt:   { ...Typography.button, color: "#fff", fontSize: 17 },
  leaveRoomBtn:  { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: Colors.border },
  leaveRoomTxt:  { ...Typography.button, color: Colors.muted },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
