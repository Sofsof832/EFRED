# REVIEW 3 — party.tsx + fanstage.tsx + profile.tsx + layouts

---

## app/_layout.tsx

```tsx
import { Stack } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Colors } from "../constants/design";

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.bg } }} />
    </SafeAreaProvider>
  );
}
```

---

## app/(tabs)/_layout.tsx

```tsx
import { Tabs } from "expo-router";
import { Colors, Typography } from "../../constants/design";
import { Text } from "react-native";

export default function TabLayout() {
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
          title: "Home",
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>🏠</Text>,
        }}
      />
      <Tabs.Screen
        name="play/solo"
        options={{
          title: "Solo",
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>💬</Text>,
        }}
      />
      <Tabs.Screen
        name="play/party"
        options={{
          title: "Party",
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>🎉</Text>,
        }}
      />
      <Tabs.Screen
        name="play/fanstage"
        options={{
          title: "Fan-Bühne",
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>🎤</Text>,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profil",
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>👤</Text>,
        }}
      />
    </Tabs>
  );
}
```

---

## app/(tabs)/play/party.tsx

```tsx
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
import { Spacing, Typography, BorderRadius } from "../../../constants/design";

// ── Design tokens ──────────────────────────────────────────────
const D = {
  bg:         "#0A0A0F",
  surface:    "#13131F",
  surfaceHigh:"#1A1A2E",
  border:     "#1E1E2E",
  text:       "#FFFFFF",
  muted:      "rgba(255,255,255,0.4)",
  sub:        "rgba(255,255,255,0.65)",
  accent:     "#6D28D9",
  accentDim:  "rgba(109,40,217,0.18)",
  red:        "#DC2626",
  amber:      "#D97706",
  green:      "#059669",
};

// ── Types ──────────────────────────────────────────────────────
type Lang   = "DE" | "AR" | "EN";
type Phase  = "entry" | "lobby" | "style" | "answering" | "voting" | "scoreboard";
type Style  = "funny" | "honest" | "brave" | "empathy";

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
const Q: Record<Lang, string> = {
  DE: "Was wäre wenn du für einen Monat kein Internet hättest?",
  AR: "ماذا لو لم يكن لديك إنترنت لمدة شهر؟",
  EN: "What if you had no internet for a month?",
};

const STYLE_META: { key: Style; emoji: string; label: Record<Lang, string>; color: string }[] = [
  { key: "funny",   emoji: "😂", color: D.amber,   label: { DE: "Witzig",   AR: "مضحك",  EN: "Funny"   } },
  { key: "honest",  emoji: "💙", color: "#0F766E", label: { DE: "Ehrlich",  AR: "صادق",  EN: "Honest"  } },
  { key: "brave",   emoji: "🔥", color: D.red,     label: { DE: "Mutig",    AR: "شجاع",  EN: "Brave"   } },
  { key: "empathy", emoji: "🤝", color: D.accent,  label: { DE: "Empathie", AR: "تعاطف", EN: "Empathy" } },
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

const LANGS: Lang[] = ["DE", "AR", "EN"];
const ANSWER_TIME = 45;

function generateCode(): string {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// ── Component ──────────────────────────────────────────────────
export default function PartyScreen() {
  const insets = useSafeAreaInsets();

  const [lang,      setLang]      = useState<Lang>("DE");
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
      Alert.alert(
        lang === "DE" ? "Ungültiger Code" : lang === "AR" ? "رمز غير صالح" : "Invalid code",
        lang === "DE" ? "Bitte gib einen 6-stelligen Code ein." : lang === "AR" ? "يرجى إدخال رمز من 6 أحرف." : "Please enter a 6-character code."
      );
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
    const myText = timedOut || !input.trim()
      ? (lang === "DE" ? "(keine Antwort)" : lang === "AR" ? "(لا إجابة)" : "(no answer)")
      : input.trim();

    const myAnswer: PlayerAnswer = { playerId: 1, text: myText, style: style ?? "honest", votes: 0 };
    const others = MOCK_ANSWERS[lang].map((a) => ({ ...a, votes: 0 }));
    setAnswers([myAnswer, ...others]);
    setInput("");
    setPhase("voting");
  };

  // ── Vote ───────────────────────────────────────────────────────
  const handleVote = (pid: number) => {
    if (votedId !== null || pid === 1) return; // can't vote for yourself
    setVotedId(pid);
    setAnswers((prev) =>
      prev
        .map((a) => (a.playerId === pid ? { ...a, votes: a.votes + 1 } : a))
        .sort((a, b) => b.votes - a.votes)
    );
    setTimeout(() => {
      // Award points based on votes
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
  const timerColor  = timeLeft <= 10 ? D.red : D.accent;
  const sortedPlayers = [...players].sort((a, b) => b.score - a.score);

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Top bar ─────────────────────────────────────── */}
        <View style={styles.topBar}>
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
              <Text style={[styles.entryTitle, isRtl && styles.rtl]}>
                {lang === "DE" ? "Spiele mit Freunden" : lang === "AR" ? "العب مع الأصدقاء" : "Play with friends"}
              </Text>
              <Text style={[styles.entrySub, isRtl && styles.rtl]}>
                {lang === "DE" ? "2–8 Spieler · Jeder sein eigenes Gerät"
                  : lang === "AR" ? "٢–٨ لاعبين · كل شخص على جهازه"
                  : "2–8 players · Everyone on their own device"}
              </Text>

              {/* Create */}
              <TouchableOpacity style={styles.createBtn} onPress={handleCreate} activeOpacity={0.85}>
                <Text style={styles.createBtnEmoji}>🎉</Text>
                <View>
                  <Text style={styles.createBtnTitle}>
                    {lang === "DE" ? "Raum erstellen" : lang === "AR" ? "إنشاء غرفة" : "Create room"}
                  </Text>
                  <Text style={styles.createBtnSub}>
                    {lang === "DE" ? "Du wirst Host" : lang === "AR" ? "ستكون المضيف" : "You become host"}
                  </Text>
                </View>
              </TouchableOpacity>

              {/* Divider */}
              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerTxt}>
                  {lang === "DE" ? "oder beitreten" : lang === "AR" ? "أو انضم" : "or join"}
                </Text>
                <View style={styles.dividerLine} />
              </View>

              {/* Join */}
              <View style={styles.joinRow}>
                <TextInput
                  style={[styles.codeInput, isRtl && styles.rtl]}
                  placeholder={lang === "DE" ? "6-stelliger Code" : lang === "AR" ? "رمز من ٦ أحرف" : "6-char code"}
                  placeholderTextColor={D.muted}
                  value={joinInput}
                  onChangeText={(t) => setJoinInput(t.toUpperCase().slice(0, 6))}
                  autoCapitalize="characters"
                  maxLength={6}
                />
                <TouchableOpacity
                  style={[styles.joinBtn, joinInput.trim().length < 6 && styles.joinBtnOff]}
                  onPress={handleJoin}
                  disabled={joinInput.trim().length < 6}
                  activeOpacity={0.85}
                >
                  <Text style={styles.joinBtnTxt}>
                    {lang === "DE" ? "Beitreten" : lang === "AR" ? "انضم" : "Join"}
                  </Text>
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
                <Text style={styles.codeCardLabel}>
                  {lang === "DE" ? "Raum-Code" : lang === "AR" ? "رمز الغرفة" : "Room code"}
                </Text>
                <Text style={styles.codeCardCode}>{roomCode}</Text>
                <Text style={styles.codeCardHint}>
                  {lang === "DE" ? "Teile diesen Code mit deinen Freunden"
                    : lang === "AR" ? "شارك هذا الرمز مع أصدقائك"
                    : "Share this code with your friends"}
                </Text>
              </View>

              {/* Players */}
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {lang === "DE" ? `${players.length} Spieler bereit`
                  : lang === "AR" ? `${players.length} لاعبون جاهزون`
                  : `${players.length} players ready`}
              </Text>
              <View style={styles.playersGrid}>
                {players.map((p) => (
                  <View key={p.id} style={[styles.playerChip, p.isYou && styles.playerChipYou]}>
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
                <Text style={styles.startBtnTxt}>
                  {lang === "DE" ? "Spiel starten" : lang === "AR" ? "ابدأ اللعبة" : "Start game"}
                </Text>
              </TouchableOpacity>
              <Text style={[styles.hint, isRtl && styles.rtl]}>
                {lang === "DE" ? "Nur der Host kann das Spiel starten"
                  : lang === "AR" ? "فقط المضيف يمكنه بدء اللعبة"
                  : "Only the host can start the game"}
              </Text>
            </View>
          )}

          {/* ════════════════════════════════════════════════
              PHASE: STYLE
          ════════════════════════════════════════════════ */}
          {(phase === "style" || phase === "answering") && (
            <View style={styles.questionCard}>
              <View style={styles.accentBar} />
              <Text style={[styles.qLabel, isRtl && styles.rtl]}>
                {lang === "DE" ? "Party-Runde" : lang === "AR" ? "جولة الحفلة" : "Party round"}
              </Text>
              <Text style={[styles.qText, isRtl && styles.rtl]}>{Q[lang]}</Text>
            </View>
          )}

          {phase === "style" && (
            <View>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {lang === "DE" ? "Wähle deinen Stil" : lang === "AR" ? "اختر أسلوبك" : "Choose your style"}
              </Text>
              <View style={styles.styleGrid}>
                {STYLE_META.map(({ key, emoji, label, color }) => (
                  <TouchableOpacity key={key}
                    style={[styles.styleCard, { borderColor: color + "55" }]}
                    onPress={() => handleStyleSelect(key)} activeOpacity={0.75}>
                    <View style={[styles.styleIconWrap, { backgroundColor: color + "22" }]}>
                      <Text style={styles.styleIcon}>{emoji}</Text>
                    </View>
                    <Text style={[styles.styleCardLabel, { color: D.text }]}>{label[lang]}</Text>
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
              <View style={styles.timerRow}>
                <View style={styles.timerTrack}>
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
                    <Text style={[styles.activeBadgeTxt, { color: m.color }]}>{m.label[lang]}</Text>
                  </View>
                );
              })()}

              <View style={styles.inputWrap}>
                <TextInput
                  style={[styles.input, isRtl && styles.rtl]}
                  placeholder={lang === "DE" ? "Deine Antwort… (max. 80 Zeichen)"
                    : lang === "AR" ? "إجابتك… (٨٠ حرفاً)"
                    : "Your answer… (max 80 characters)"}
                  placeholderTextColor={D.muted}
                  value={input}
                  onChangeText={(t) => setInput(t.slice(0, 80))}
                  multiline maxLength={80} textAlignVertical="top" autoFocus
                />
                <Text style={styles.charCount}>{input.length}/80</Text>
              </View>

              <TouchableOpacity
                style={[styles.submitBtn, !input.trim() && styles.submitBtnOff]}
                onPress={() => submitAnswer(false)} disabled={!input.trim()} activeOpacity={0.85}>
                <Text style={styles.submitTxt}>
                  {lang === "DE" ? "Antwort senden" : lang === "AR" ? "إرسال" : "Submit"}
                </Text>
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
                <Text style={[styles.qLabel, isRtl && styles.rtl]}>
                  {lang === "DE" ? "Party-Runde" : lang === "AR" ? "جولة الحفلة" : "Party round"}
                </Text>
                <Text style={[styles.qText, isRtl && styles.rtl]}>{Q[lang]}</Text>
              </View>

              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {lang === "DE" ? "Stimme für die beste Antwort"
                  : lang === "AR" ? "صوّت للإجابة الأفضل"
                  : "Vote for the best answer"}
              </Text>

              {answers.map((a, idx) => {
                const p        = players.find((pl) => pl.id === a.playerId)!;
                const m        = STYLE_META.find((s) => s.key === a.style)!;
                const isVoted  = votedId === a.playerId;
                const isOwn    = a.playerId === 1;
                const revealed = votedId !== null;

                const anonLabel = isOwn
                  ? (lang === "DE" ? "Du" : lang === "AR" ? "أنت" : "You")
                  : lang === "DE" ? `Spieler ${idx + 1}`
                  : lang === "AR" ? `لاعب ${idx + 1}`
                  : `Player ${idx + 1}`;

                const displayAvatar = revealed || isOwn ? p?.avatar : "👤";
                const displayName   = revealed || isOwn ? p?.name   : anonLabel;

                return (
                  <TouchableOpacity key={a.playerId}
                    style={[styles.answerCard, isOwn && styles.answerCardOwn, isVoted && styles.answerCardVoted]}
                    onPress={() => handleVote(a.playerId)}
                    activeOpacity={isOwn || votedId !== null ? 1 : 0.75}
                    disabled={isOwn || votedId !== null}>
                    <View style={[styles.answerTop, isRtl && styles.rtlRow]}>
                      <View style={styles.playerRow}>
                        <Text style={styles.answerAvatar}>{displayAvatar}</Text>
                        <Text style={[styles.answerPlayerName, !revealed && !isOwn && styles.answerPlayerNameAnon]}>
                          {displayName}
                        </Text>
                        <View style={[styles.styleBadge, { backgroundColor: m.color + "22" }]}>
                          <Text style={styles.styleBadgeEmoji}>{m.emoji}</Text>
                          <Text style={[styles.styleBadgeTxt, { color: m.color }]}>{m.label[lang]}</Text>
                        </View>
                      </View>
                      {isOwn
                        ? <Text style={styles.ownTag}>{lang === "DE" ? "Du" : lang === "AR" ? "أنت" : "You"}</Text>
                        : votedId === null
                          ? <Text style={styles.voteHint}>❤ {lang === "DE" ? "wählen" : lang === "AR" ? "اختر" : "pick"}</Text>
                          : revealed
                            ? <Text style={styles.revealedTag}>
                                {lang === "DE" ? "enthüllt" : lang === "AR" ? "مكشوف" : "revealed"}
                              </Text>
                            : null}
                    </View>
                    <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>
                    {isVoted && (
                      <Text style={styles.votedMark}>
                        ❤️ {lang === "DE" ? "Deine Wahl" : lang === "AR" ? "اخترت هذه" : "Your pick"}
                      </Text>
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
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>
                {lang === "DE" ? "🏆 Bestenliste" : lang === "AR" ? "🏆 قائمة المتصدرين" : "🏆 Scoreboard"}
              </Text>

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
                      <View style={styles.scoreNameRow}>
                        <Text style={styles.scoreName}>{p.name}</Text>
                        {p.isHost && <Text style={styles.scoreHostBadge}>👑</Text>}
                        {p.isYou && <Text style={styles.scoreYouBadge}>
                          {lang === "DE" ? "Du" : lang === "AR" ? "أنت" : "You"}
                        </Text>}
                      </View>
                      <View style={styles.scoreBarRow}>
                        <View style={styles.scoreTrack}>
                          <View style={[styles.scoreFill, {
                            width: `${barPct}%` as any,
                            backgroundColor: i === 0 ? D.amber : D.accent,
                          }]} />
                        </View>
                        <Text style={[styles.scorePoints, { color: i === 0 ? D.amber : D.sub }]}>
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
                  <Text style={styles.newRoundTxt}>
                    {lang === "DE" ? "↺  Neue Runde" : lang === "AR" ? "↺  جولة جديدة" : "↺  New round"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.leaveRoomBtn} onPress={handleLeave} activeOpacity={0.85}>
                  <Text style={styles.leaveRoomTxt}>
                    {lang === "DE" ? "Lobby verlassen" : lang === "AR" ? "مغادرة اللوبي" : "Leave lobby"}
                  </Text>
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
  root:    { flex: 1, backgroundColor: D.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 120 },

  topBar:   { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.xl },
  wordmark: { fontSize: 18, fontWeight: "800", color: D.text, letterSpacing: -0.3, flex: 1 },
  topRight: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  langPill: { flexDirection: "row", backgroundColor: D.surface, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: D.border, padding: 3, gap: 2 },
  langBtn:  { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn:{ backgroundColor: D.accent },
  langTxt:  { ...Typography.label, color: D.muted, fontWeight: "700" },
  langTxtOn:{ color: "#fff" },
  leaveBtn: { backgroundColor: D.surface, borderRadius: BorderRadius.full, width: 32, height: 32, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: D.border },
  leaveTxt: { ...Typography.label, color: D.muted, fontWeight: "700" },

  entryWrap:  { paddingTop: Spacing.lg },
  entryTitle: { fontSize: 28, fontWeight: "800", color: D.text, letterSpacing: -0.5, marginBottom: Spacing.xs },
  entrySub:   { ...Typography.body, color: D.muted, marginBottom: Spacing.xl },
  createBtn:  { flexDirection: "row", alignItems: "center", gap: Spacing.md, backgroundColor: D.accent, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, shadowColor: D.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  createBtnEmoji: { fontSize: 32 },
  createBtnTitle: { ...Typography.h2, color: "#fff" },
  createBtnSub:   { ...Typography.caption, color: "rgba(255,255,255,0.65)" },
  dividerRow:  { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.lg },
  dividerLine: { flex: 1, height: 1, backgroundColor: D.border },
  dividerTxt:  { ...Typography.caption, color: D.muted },
  joinRow:     { flexDirection: "row", gap: Spacing.sm },
  codeInput:   { flex: 1, backgroundColor: D.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: D.border, paddingHorizontal: Spacing.md, paddingVertical: 14, ...Typography.h2, color: D.text, letterSpacing: 4 },
  joinBtn:     { backgroundColor: D.surface, borderRadius: BorderRadius.lg, paddingHorizontal: Spacing.md, justifyContent: "center", borderWidth: 1, borderColor: D.accent },
  joinBtnOff:  { borderColor: D.border, opacity: 0.5 },
  joinBtnTxt:  { ...Typography.button, color: D.accent },

  codeCard:       { backgroundColor: D.surface, borderRadius: BorderRadius.xl, padding: Spacing.xl, alignItems: "center", borderWidth: 1, borderColor: D.border, marginBottom: Spacing.lg, gap: Spacing.sm },
  codeCardLabel:  { ...Typography.label, color: D.muted, textTransform: "uppercase", letterSpacing: 1.5 },
  codeCardCode:   { fontSize: 40, fontWeight: "900", color: D.text, letterSpacing: 8 },
  codeCardHint:   { ...Typography.caption, color: D.muted, textAlign: "center" },
  sectionLabel:   { ...Typography.label, color: D.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
  playersGrid:    { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.lg },
  playerChip:     { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: D.surface, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: D.border },
  playerChipYou:  { borderColor: D.accent, backgroundColor: D.accentDim },
  playerAvatar:   { width: 28, height: 28, borderRadius: 14, backgroundColor: D.surfaceHigh, justifyContent: "center", alignItems: "center" },
  playerAvatarYou:{ backgroundColor: D.accent },
  playerAvatarEmoji: { fontSize: 16 },
  playerName:     { ...Typography.body, color: D.text, fontWeight: "600" },
  hostBadge:      { fontSize: 14 },
  startBtn:       { backgroundColor: D.accent, borderRadius: BorderRadius.lg, paddingVertical: 16, alignItems: "center", marginBottom: Spacing.sm, shadowColor: D.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  startBtnTxt:    { ...Typography.button, color: "#fff", fontSize: 17 },
  hint:           { ...Typography.caption, color: D.muted, textAlign: "center" },

  questionCard: { backgroundColor: D.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.lg, borderWidth: 1, borderColor: D.border, overflow: "hidden" },
  accentBar:    { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: D.accent },
  qLabel:       { ...Typography.label, color: D.accent, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: Spacing.sm, marginTop: 2 },
  qText:        { fontSize: 20, fontWeight: "700", color: D.text, lineHeight: 28 },

  styleGrid:     { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: Spacing.md },
  styleCard:     { width: "47.5%", backgroundColor: D.surface, borderRadius: BorderRadius.lg, paddingVertical: 12, paddingHorizontal: 12, alignItems: "center", borderWidth: 1, borderColor: D.border, gap: 4 },
  styleIconWrap: { width: 36, height: 36, borderRadius: BorderRadius.full, justifyContent: "center", alignItems: "center" },
  styleIcon:     { fontSize: 20 },
  styleCardLabel:{ ...Typography.body, fontWeight: "700" },

  timerRow:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.md },
  timerTrack: { flex: 1, height: 10, backgroundColor: D.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  timerFill:  { height: "100%", borderRadius: BorderRadius.full },
  timerNum:   { fontSize: 16, fontWeight: "900", minWidth: 36, textAlign: "right" },

  activeBadge:      { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: BorderRadius.full, paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1, marginBottom: Spacing.md, alignSelf: "flex-start" },
  activeBadgeEmoji: { fontSize: 16 },
  activeBadgeTxt:   { ...Typography.body, fontWeight: "600" },

  inputWrap:    { backgroundColor: D.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: D.border, padding: Spacing.md, marginBottom: Spacing.sm },
  input:        { ...Typography.body, color: D.text, minHeight: 80, textAlignVertical: "top" },
  charCount:    { ...Typography.caption, color: D.muted, textAlign: "right", marginTop: 6 },
  submitBtn:    { backgroundColor: D.accent, borderRadius: BorderRadius.lg, paddingVertical: 15, alignItems: "center", marginBottom: Spacing.lg, shadowColor: D.accent, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 14, elevation: 6 },
  submitBtnOff: { opacity: 0.35, shadowOpacity: 0 },
  submitTxt:    { ...Typography.button, color: "#fff", fontSize: 16 },

  answerCard:      { backgroundColor: D.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: D.border, gap: Spacing.sm },
  answerCardOwn:   { borderColor: D.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  answerCardVoted: { borderColor: "#BE185D", backgroundColor: "rgba(190,24,93,0.07)" },
  answerTop:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  playerRow:       { flexDirection: "row", alignItems: "center", gap: 6, flex: 1 },
  answerAvatar:    { fontSize: 18 },
  answerPlayerName:{ ...Typography.caption, color: D.sub, fontWeight: "600", marginRight: 4 },
  styleBadge:      { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  styleBadgeEmoji: { fontSize: 12 },
  styleBadgeTxt:   { ...Typography.caption, fontWeight: "600" },
  ownTag:             { ...Typography.caption, color: D.accent, fontWeight: "700" },
  answerPlayerNameAnon: { color: D.muted, fontStyle: "italic" },
  revealedTag:        { ...Typography.caption, color: D.green, fontWeight: "600" },
  voteHint:           { ...Typography.caption, color: D.muted },
  answerTxt:       { ...Typography.body, color: D.text, lineHeight: 22 },
  votedMark:       { ...Typography.caption, color: "#BE185D", fontWeight: "600" },

  scoreRow:      { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: D.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: D.border, overflow: "hidden" },
  scoreRowYou:   { borderColor: D.accent, backgroundColor: "rgba(109,40,217,0.08)" },
  scoreRowFirst: { borderColor: D.amber },
  scoreRowGlow:  { position: "absolute", top: 0, left: 0, right: 0, height: 2, backgroundColor: D.amber },
  scoreMedal:    { fontSize: 20, width: 28 },
  scoreAvatar:   { fontSize: 22 },
  scoreBody:     { flex: 1 },
  scoreNameRow:  { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  scoreName:     { ...Typography.body, color: D.text, fontWeight: "700" },
  scoreHostBadge:{ fontSize: 13 },
  scoreYouBadge: { ...Typography.caption, color: D.accent, fontWeight: "700", backgroundColor: D.accentDim, paddingHorizontal: 6, paddingVertical: 1, borderRadius: BorderRadius.full },
  scoreBarRow:   { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  scoreTrack:    { flex: 1, height: 5, backgroundColor: D.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  scoreFill:     { height: "100%", borderRadius: BorderRadius.full },
  scorePoints:   { ...Typography.caption, fontWeight: "700", minWidth: 50, textAlign: "right" },
  scoreActions:  { marginTop: Spacing.xl, borderTopWidth: 1, borderTopColor: D.border, paddingTop: Spacing.lg, gap: Spacing.sm },
  newRoundBtn:   { backgroundColor: D.accent, borderRadius: BorderRadius.lg, paddingVertical: 16, alignItems: "center", shadowColor: D.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 8 },
  newRoundTxt:   { ...Typography.button, color: "#fff", fontSize: 17 },
  leaveRoomBtn:  { backgroundColor: D.surface, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: D.border },
  leaveRoomTxt:  { ...Typography.button, color: D.muted },

  rtl:    { textAlign: "right", writingDirection: "rtl" },
  rtlRow: { flexDirection: "row-reverse" },
});
```

---

## app/(tabs)/play/fanstage.tsx

```tsx
import React, { useState, useRef } from "react";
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
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Spacing, Typography, BorderRadius } from "../../../constants/design";

// ── Design tokens ──────────────────────────────────────────────
const D = {
  bg:        "#0A0A0F",
  surface:   "#13131F",
  surfaceHi: "#1A1A2E",
  border:    "#1E1E2E",
  text:      "#FFFFFF",
  muted:     "rgba(255,255,255,0.4)",
  sub:       "rgba(255,255,255,0.65)",
  accent:    "#6D28D9",
  accentDim: "rgba(109,40,217,0.18)",
  gold:      "#D97706",
  goldDim:   "rgba(217,119,6,0.12)",
  red:       "#EF4444",
  green:     "#10B981",
  amber:     "#F59E0B",
  amberDim:  "rgba(245,158,11,0.12)",
};

// ── Types ──────────────────────────────────────────────────────
type Lang = "DE" | "AR" | "EN";

interface FanAnswer {
  id: number;
  text: string;
  votes: number;
  isOwn?: boolean;
  isPicked?: boolean;
  avatar: string;
  anonLabel: Record<Lang, string>;
}

// ── Rotating questions ─────────────────────────────────────────
const QUESTIONS: Record<Lang, string>[] = [
  {
    DE: "Was wäre wenn ich nie Influencer geworden wäre?",
    AR: "ماذا لو لم أصبح مؤثراً؟",
    EN: "What if I never became an influencer?",
  },
  {
    DE: "Was wäre wenn ich morgen alles aufgebe?",
    AR: "ماذا لو تركت كل شيء غداً؟",
    EN: "What if I quit everything tomorrow?",
  },
  {
    DE: "Was wäre wenn mein erstes Video nie viral gegangen wäre?",
    AR: "ماذا لو لم ينتشر فيديوي الأول؟",
    EN: "What if my first video never went viral?",
  },
  {
    DE: "Was wäre wenn ich anonym wäre und niemand mein Gesicht kennen würde?",
    AR: "ماذا لو كنت مجهول الهوية ولا أحد يعرف وجهي؟",
    EN: "What if I were anonymous and nobody knew my face?",
  },
];

// ── Static content ─────────────────────────────────────────────
const INFLUENCER = {
  name:      "sara_talks",
  display:   "Sara Talks",
  avatar:    "🎤",
  followers: "1.2M",
  verified:  true,
};

const SUBLABEL: Record<Lang, string> = {
  DE: "Frage von Sara Talks",
  AR: "سؤال من سارة توكس",
  EN: "Question by Sara Talks",
};

const PLACEHOLDER: Record<Lang, string> = {
  DE: "Deine Antwort… (max. 100 Zeichen)",
  AR: "إجابتك… (١٠٠ حرف كحد أقصى)",
  EN: "Your answer… (max 100 characters)",
};

const CTA: Record<Lang, string> = {
  DE: "Antwort senden",
  AR: "إرسال",
  EN: "Submit",
};

const PICKED_LABEL: Record<Lang, string> = {
  DE: "Vom Influencer ausgewählt",
  AR: "اختارها المؤثر",
  EN: "Picked by influencer",
};

const ANSWERS_LABEL: Record<Lang, string> = {
  DE: "Antworten heute",
  AR: "إجابات اليوم",
  EN: "answers today",
};

const FEED_LABEL: Record<Lang, string> = {
  DE: "Fan-Antworten",
  AR: "إجابات المعجبين",
  EN: "Fan answers",
};

const NEXT_Q_LABEL: Record<Lang, string> = {
  DE: "Nächste Frage",
  AR: "السؤال التالي",
  EN: "Next question",
};

const HOST_LABEL: Record<Lang, string> = {
  DE: "Influencer-Ansicht",
  AR: "عرض المؤثر",
  EN: "Influencer view",
};

// ── Seed answers for first question ───────────────────────────
const SEED: FanAnswer[] = [
  {
    id: 1,
    text: "Du würdest wahrscheinlich Ärztin sein — du hast immer gesagt, das war dein erster Traum!",
    votes: 142,
    isPicked: true,
    avatar: "💜",
    anonLabel: { DE: "Fan 1", AR: "معجب ١", EN: "Fan 1" },
  },
  {
    id: 2,
    text: "Du hättest vielleicht einen normalen 9-to-5-Job gehabt, aber ich glaube nicht, dass du glücklich gewesen wärst 😂",
    votes: 89,
    avatar: "🌟",
    anonLabel: { DE: "Fan 2", AR: "معجب ٢", EN: "Fan 2" },
  },
  {
    id: 3,
    text: "Die Welt wäre um eine authentische Stimme ärmer. Danke, dass du hier bist. ❤️",
    votes: 204,
    avatar: "🔥",
    anonLabel: { DE: "Fan 3", AR: "معجب ٣", EN: "Fan 3" },
  },
  {
    id: 4,
    text: "Ich glaube, du wärst trotzdem irgendwie kreativ — vielleicht als Schriftstellerin?",
    votes: 61,
    avatar: "✨",
    anonLabel: { DE: "Fan 4", AR: "معجب ٤", EN: "Fan 4" },
  },
  {
    id: 5,
    text: "Ich hätte dich nie entdeckt und mein Leben wäre ein bisschen grauer. Ehrlich gesagt.",
    votes: 118,
    avatar: "💙",
    anonLabel: { DE: "Fan 5", AR: "معجب ٥", EN: "Fan 5" },
  },
  {
    id: 6,
    text: "Du wärst vielleicht glücklicher gewesen — aber das ist nur meine ehrliche Einschätzung 🔥",
    votes: 37,
    avatar: "🎭",
    anonLabel: { DE: "Fan 6", AR: "معجب ٦", EN: "Fan 6" },
  },
];

const LANGS: Lang[] = ["DE", "AR", "EN"];
const AVATARS = ["💜", "🌟", "🔥", "✨", "💙", "🎭", "🌈", "⚡", "🦋", "🎯"];

// ── Component ──────────────────────────────────────────────────
export default function FanStageScreen() {
  const insets = useSafeAreaInsets();

  const [lang,      setLang]      = useState<Lang>("DE");
  const [isHost,    setIsHost]    = useState(false);
  const [qIndex,    setQIndex]    = useState(0);
  const [input,     setInput]     = useState("");
  const [answers,   setAnswers]   = useState<FanAnswer[]>(SEED);
  const [voted,     setVoted]     = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [baseCount, setBaseCount] = useState(312);

  const fadeAnim = useRef(new Animated.Value(1)).current;

  const switchLang = (l: Lang) => {
    if (l === lang) return;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 100, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setLang(l);
  };

  const handleSubmit = () => {
    if (!input.trim()) return;
    const idx = answers.length;
    const newAnswer: FanAnswer = {
      id: Date.now(),
      text: input.trim(),
      votes: 0,
      isOwn: true,
      avatar: AVATARS[idx % AVATARS.length],
      anonLabel: {
        DE: `Fan ${idx + 1}`,
        AR: `معجب ${idx + 1}`,
        EN: `Fan ${idx + 1}`,
      },
    };
    setAnswers((prev) => [newAnswer, ...prev]);
    setInput("");
    setSubmitted(true);
  };

  const handleVote = (id: number) => {
    if (voted !== null) return;
    setVoted(id);
    setAnswers((prev) =>
      [...prev]
        .map((a) => (a.id === id ? { ...a, votes: a.votes + 1 } : a))
        .sort((a, b) => {
          if (a.isPicked) return -1;
          if (b.isPicked) return 1;
          return b.votes - a.votes;
        })
    );
  };

  const handleNextQuestion = () => {
    const next = (qIndex + 1) % QUESTIONS.length;
    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 0, duration: 150, useNativeDriver: true }),
      Animated.timing(fadeAnim, { toValue: 1, duration: 300, useNativeDriver: true }),
    ]).start();
    setQIndex(next);
    setAnswers([]);
    setVoted(null);
    setSubmitted(false);
    setInput("");
    setBaseCount(0);
  };

  const totalAnswers = answers.length + baseCount;
  const isRtl = lang === "AR";
  const currentQ = QUESTIONS[qIndex];
  const nextQ = QUESTIONS[(qIndex + 1) % QUESTIONS.length];

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 8 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Top bar: lang + counter ──────────────────────── */}
        <View style={styles.topBar}>
          <View style={styles.counterBadge}>
            <Text style={styles.counterNum}>{totalAnswers}</Text>
            <Text style={styles.counterLbl}>{ANSWERS_LABEL[lang]}</Text>
          </View>
          <View style={styles.langPill}>
            {LANGS.map((l) => (
              <TouchableOpacity key={l} onPress={() => switchLang(l)}
                style={[styles.langBtn, lang === l && styles.langBtnOn]} activeOpacity={0.7}>
                <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* ── Host mode toggle ─────────────────────────────── */}
        <TouchableOpacity
          style={[styles.hostToggle, isHost && styles.hostToggleOn]}
          onPress={() => setIsHost((v) => !v)}
          activeOpacity={0.8}
        >
          <Text style={styles.hostToggleIcon}>{isHost ? "🎤" : "👤"}</Text>
          <Text style={[styles.hostToggleTxt, isHost && styles.hostToggleTxtOn]}>
            {HOST_LABEL[lang]}
          </Text>
          <View style={[styles.hostTogglePip, isHost && styles.hostTogglePipOn]} />
        </TouchableOpacity>

        <Animated.View style={{ opacity: fadeAnim }}>

          {/* ── Influencer header ────────────────────────────── */}
          <View style={[styles.influencerCard, isHost && styles.influencerCardHost]}>
            {isHost && <View style={styles.hostBorder} />}
            <View style={styles.influencerTop}>
              <View style={styles.avatarWrap}>
                <View style={styles.avatarRing}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarEmoji}>{INFLUENCER.avatar}</Text>
                  </View>
                </View>
                <View style={styles.liveBadge}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveTxt}>LIVE</Text>
                </View>
              </View>

              <View style={styles.influencerMeta}>
                <View style={styles.nameRow}>
                  <Text style={styles.influencerName}>{INFLUENCER.display}</Text>
                  {INFLUENCER.verified && <Text style={styles.verifiedBadge}>✓</Text>}
                  {isHost && (
                    <View style={styles.hostChip}>
                      <Text style={styles.hostChipTxt}>HOST</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.influencerHandle}>@{INFLUENCER.name}</Text>
                <Text style={styles.influencerFollowers}>
                  {INFLUENCER.followers}{" "}
                  {lang === "DE" ? "Follower" : lang === "AR" ? "متابع" : "followers"}
                </Text>
              </View>
            </View>

            {/* Question + index indicator */}
            <View style={styles.questionWrap}>
              <View style={styles.questionHeader}>
                <Text style={[styles.subLabel, isRtl && styles.rtl]}>{SUBLABEL[lang]}</Text>
                <Text style={styles.qIndexTxt}>{qIndex + 1}/{QUESTIONS.length}</Text>
              </View>
              <Text style={[styles.questionTxt, isRtl && styles.rtl]}>{currentQ[lang]}</Text>
            </View>
          </View>

          {/* ── Submit box ───────────────────────────────────── */}
          {!submitted ? (
            <View style={styles.submitCard}>
              <TextInput
                style={[styles.input, isRtl && styles.rtl]}
                placeholder={PLACEHOLDER[lang]}
                placeholderTextColor={D.muted}
                value={input}
                onChangeText={(t) => setInput(t.slice(0, 100))}
                multiline
                maxLength={100}
                textAlignVertical="top"
              />
              <View style={styles.submitRow}>
                <Text style={styles.charCount}>{input.length}/100</Text>
                <TouchableOpacity
                  style={[styles.submitBtn, !input.trim() && styles.submitBtnOff]}
                  onPress={handleSubmit}
                  disabled={!input.trim()}
                  activeOpacity={0.85}
                >
                  <Text style={styles.submitTxt}>{CTA[lang]}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.submittedBanner}>
              <Text style={styles.submittedEmoji}>✓</Text>
              <Text style={[styles.submittedTxt, isRtl && styles.rtl]}>
                {lang === "DE" ? "Deine Antwort wurde gesendet!"
                  : lang === "AR" ? "تم إرسال إجابتك!"
                  : "Your answer was sent!"}
              </Text>
            </View>
          )}

          {/* ── Feed ─────────────────────────────────────────── */}
          {answers.length > 0 ? (
            <>
              <Text style={[styles.sectionLabel, isRtl && styles.rtl]}>{FEED_LABEL[lang]}</Text>

              {answers.map((a) => {
                const isVoted = voted === a.id;
                const displayName = a.isOwn
                  ? (lang === "DE" ? "Du" : lang === "AR" ? "أنت" : "You")
                  : a.anonLabel[lang];

                return (
                  <View
                    key={a.id}
                    style={[
                      styles.answerCard,
                      a.isPicked && styles.answerCardPicked,
                      a.isOwn   && styles.answerCardOwn,
                      isVoted   && styles.answerCardVoted,
                    ]}
                  >
                    {a.isPicked && <View style={styles.pickedBar} />}

                    <View style={[styles.answerHeader, isRtl && styles.rtlRow]}>
                      <View style={styles.answerAuthorRow}>
                        <Text style={styles.answerAvatar}>{a.avatar}</Text>
                        <Text style={[styles.answerAuthor, a.isOwn && styles.answerAuthorYou]}>
                          {displayName}
                        </Text>
                      </View>
                      {a.isPicked && (
                        <View style={styles.pickedBadge}>
                          <Text style={styles.pickedStar}>★</Text>
                          <Text style={styles.pickedTxt}>{PICKED_LABEL[lang]}</Text>
                        </View>
                      )}
                    </View>

                    <Text style={[styles.answerTxt, isRtl && styles.rtl]}>{a.text}</Text>

                    <View style={[styles.answerFooter, isRtl && styles.rtlRow]}>
                      <TouchableOpacity
                        style={[
                          styles.voteBtn,
                          isVoted && styles.voteBtnOn,
                          a.isPicked && styles.voteBtnPicked,
                        ]}
                        onPress={() => handleVote(a.id)}
                        activeOpacity={voted !== null ? 1 : 0.7}
                        disabled={voted !== null}
                      >
                        <Text style={styles.voteIcon}>{isVoted ? "❤️" : "🤍"}</Text>
                        <Text style={[styles.voteCnt, isVoted && styles.voteCntOn, a.isPicked && styles.voteCntPicked]}>
                          {a.votes}
                        </Text>
                      </TouchableOpacity>
                      {a.isOwn && (
                        <Text style={styles.ownTag}>
                          {lang === "DE" ? "Deine Antwort" : lang === "AR" ? "إجابتك" : "Your answer"}
                        </Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </>
          ) : (
            <View style={styles.emptyFeed}>
              <Text style={styles.emptyIcon}>💬</Text>
              <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>
                {lang === "DE" ? "Noch keine Antworten — sei der Erste!"
                  : lang === "AR" ? "لا إجابات بعد — كن الأول!"
                  : "No answers yet — be the first!"}
              </Text>
            </View>
          )}

          {/* ── Host: Nächste Frage ──────────────────────────── */}
          {isHost && (
            <View style={styles.nextQWrap}>
              <View style={styles.nextQDivider} />
              <Text style={[styles.nextQHint, isRtl && styles.rtl]}>
                {lang === "DE" ? "Nur für den Influencer sichtbar"
                  : lang === "AR" ? "مرئي للمؤثر فقط"
                  : "Visible to influencer only"}
              </Text>
              <TouchableOpacity
                style={styles.nextQBtn}
                onPress={handleNextQuestion}
                activeOpacity={0.85}
              >
                <Text style={styles.nextQIcon}>⏭</Text>
                <Text style={styles.nextQTxt}>{NEXT_Q_LABEL[lang]}</Text>
                <View style={styles.nextQCounterBadge}>
                  <Text style={styles.nextQCounterTxt}>
                    {lang === "DE" ? `Frage ${((qIndex + 1) % QUESTIONS.length) + 1}`
                      : lang === "AR" ? `سؤال ${((qIndex + 1) % QUESTIONS.length) + 1}`
                      : `Q ${((qIndex + 1) % QUESTIONS.length) + 1}`}
                  </Text>
                </View>
              </TouchableOpacity>
              <Text style={[styles.nextQPreview, isRtl && styles.rtl]}>
                {nextQ[lang]}
              </Text>
            </View>
          )}

        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: D.bg },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 120 },

  topBar:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.sm },
  counterBadge: { flexDirection: "row", alignItems: "baseline", gap: 5, backgroundColor: D.surface, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: D.border },
  counterNum:   { fontSize: 16, fontWeight: "800", color: D.accent },
  counterLbl:   { ...Typography.caption, color: D.muted },
  langPill:     { flexDirection: "row", backgroundColor: D.surface, borderRadius: BorderRadius.full, borderWidth: 1, borderColor: D.border, padding: 3, gap: 2 },
  langBtn:      { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full },
  langBtnOn:    { backgroundColor: D.accent },
  langTxt:      { ...Typography.label, color: D.muted, fontWeight: "700" },
  langTxtOn:    { color: "#fff" },

  hostToggle:      { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", backgroundColor: D.surface, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: D.border, marginBottom: Spacing.md },
  hostToggleOn:    { borderColor: D.amber, backgroundColor: D.amberDim },
  hostToggleIcon:  { fontSize: 14 },
  hostToggleTxt:   { ...Typography.caption, color: D.muted, fontWeight: "600" },
  hostToggleTxtOn: { color: D.amber },
  hostTogglePip:   { width: 8, height: 8, borderRadius: 4, backgroundColor: D.border, marginLeft: 2 },
  hostTogglePipOn: { backgroundColor: D.amber },

  influencerCard:      { backgroundColor: D.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.sm, borderWidth: 1, borderColor: D.border, gap: Spacing.md, overflow: "hidden" },
  influencerCardHost:  { borderColor: D.amber },
  hostBorder:          { position: "absolute", top: 0, left: 0, right: 0, height: 2, backgroundColor: D.amber },
  influencerTop:       { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  avatarWrap:          { position: "relative" },
  avatarRing:          { width: 68, height: 68, borderRadius: 34, padding: 3, backgroundColor: D.accent, justifyContent: "center", alignItems: "center" },
  avatar:              { width: 62, height: 62, borderRadius: 31, backgroundColor: "#0E0E1C", justifyContent: "center", alignItems: "center" },
  avatarEmoji:         { fontSize: 32 },
  liveBadge:           { position: "absolute", bottom: -4, right: -4, flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: D.red, borderRadius: BorderRadius.full, paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1.5, borderColor: D.bg },
  liveDot:             { width: 5, height: 5, borderRadius: 3, backgroundColor: "#fff" },
  liveTxt:             { fontSize: 9, fontWeight: "900", color: "#fff", letterSpacing: 0.5 },
  influencerMeta:      { flex: 1, gap: 2 },
  nameRow:             { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  influencerName:      { fontSize: 18, fontWeight: "800", color: D.text },
  verifiedBadge:       { fontSize: 14, color: D.accent, backgroundColor: D.accentDim, width: 20, height: 20, borderRadius: 10, textAlign: "center", lineHeight: 20, overflow: "hidden" },
  hostChip:            { backgroundColor: D.amberDim, borderRadius: BorderRadius.full, paddingHorizontal: 7, paddingVertical: 2, borderWidth: 1, borderColor: D.amber },
  hostChipTxt:         { fontSize: 9, fontWeight: "900", color: D.amber, letterSpacing: 0.8 },
  influencerHandle:    { ...Typography.caption, color: D.muted },
  influencerFollowers: { ...Typography.caption, color: D.sub, fontWeight: "600" },
  questionWrap:        { borderTopWidth: 1, borderTopColor: D.border, paddingTop: Spacing.md, gap: 6 },
  questionHeader:      { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  subLabel:            { ...Typography.label, color: D.accent, textTransform: "uppercase", letterSpacing: 1.2 },
  qIndexTxt:           { ...Typography.caption, color: D.muted, fontWeight: "700" },
  questionTxt:         { fontSize: 18, fontWeight: "700", color: D.text, lineHeight: 26 },

  submitCard:   { backgroundColor: D.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, borderWidth: 1, borderColor: D.border, marginBottom: Spacing.lg, gap: Spacing.sm },
  input:        { ...Typography.body, color: D.text, minHeight: 64, textAlignVertical: "top" },
  submitRow:    { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  charCount:    { ...Typography.caption, color: D.muted },
  submitBtn:    { backgroundColor: D.accent, borderRadius: BorderRadius.lg, paddingVertical: 10, paddingHorizontal: Spacing.lg, shadowColor: D.accent, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 10, elevation: 5 },
  submitBtnOff: { opacity: 0.3, shadowOpacity: 0 },
  submitTxt:    { ...Typography.button, color: "#fff" },

  submittedBanner: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, backgroundColor: "rgba(16,185,129,0.12)", borderRadius: BorderRadius.lg, padding: Spacing.md, borderWidth: 1, borderColor: D.green, marginBottom: Spacing.lg },
  submittedEmoji:  { fontSize: 18, color: D.green },
  submittedTxt:    { ...Typography.body, color: D.green, fontWeight: "600" },

  sectionLabel: { ...Typography.label, color: D.muted, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: Spacing.sm },
  emptyFeed:    { alignItems: "center", paddingVertical: 40, gap: Spacing.sm },
  emptyIcon:    { fontSize: 32 },
  emptyTxt:     { ...Typography.body, color: D.muted, textAlign: "center" },

  answerCard:       { backgroundColor: D.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm, borderWidth: 1, borderColor: D.border, gap: Spacing.sm, overflow: "hidden" },
  answerCardPicked: { borderColor: D.gold, backgroundColor: D.goldDim },
  answerCardOwn:    { borderColor: D.accent, backgroundColor: D.accentDim },
  answerCardVoted:  { borderColor: "#BE185D", backgroundColor: "rgba(190,24,93,0.07)" },
  pickedBar:        { position: "absolute", top: 0, left: 0, right: 0, height: 2, backgroundColor: D.gold },
  answerHeader:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  answerAuthorRow:  { flexDirection: "row", alignItems: "center", gap: 6 },
  answerAvatar:     { fontSize: 18 },
  answerAuthor:     { ...Typography.caption, color: D.muted, fontWeight: "600" },
  answerAuthorYou:  { color: D.accent },
  pickedBadge:      { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(217,119,6,0.2)", borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  pickedStar:       { fontSize: 11, color: D.gold },
  pickedTxt:        { fontSize: 10, fontWeight: "700", color: D.gold },
  answerTxt:        { ...Typography.body, color: D.text, lineHeight: 22 },
  answerFooter:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  voteBtn:          { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: D.surfaceHi, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: D.border },
  voteBtnOn:        { backgroundColor: "#BE185D", borderColor: "#BE185D" },
  voteBtnPicked:    { borderColor: D.gold + "88" },
  voteIcon:         { fontSize: 14 },
  voteCnt:          { ...Typography.caption, color: D.muted, fontWeight: "600" },
  voteCntOn:        { color: "#fff" },
  voteCntPicked:    { color: D.gold },
  ownTag:           { ...Typography.caption, color: D.accent, fontWeight: "600" },

  nextQWrap:         { marginTop: Spacing.xl, gap: Spacing.sm },
  nextQDivider:      { height: 1, backgroundColor: D.border, marginBottom: Spacing.sm },
  nextQHint:         { ...Typography.caption, color: D.muted, textAlign: "center", marginBottom: 2 },
  nextQBtn:          { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: D.amberDim, borderRadius: BorderRadius.lg, paddingVertical: 16, borderWidth: 1.5, borderColor: D.amber, shadowColor: D.amber, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 12, elevation: 4 },
  nextQIcon:         { fontSize: 20 },
  nextQTxt:          { fontSize: 17, fontWeight: "800", color: D.amber },
  nextQCounterBadge: { backgroundColor: "rgba(245,158,11,0.15)", borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 2 },
  nextQCounterTxt:   { fontSize: 11, fontWeight: "700", color: D.amber },
  nextQPreview:      { ...Typography.caption, color: D.muted, textAlign: "center", fontStyle: "italic", paddingHorizontal: Spacing.sm, lineHeight: 18 },

  rtl:    { textAlign: "right", writingDirection: "rtl" },
  rtlRow: { flexDirection: "row-reverse" },
});
```

---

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
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Spacing, Typography, BorderRadius } from "../../constants/design";
import { auth, supabase } from "../../lib/supabase";

// ── Design tokens ──────────────────────────────────────────────
const D = {
  bg:        "#0A0A0F",
  surface:   "#13131F",
  surfaceHi: "#1A1A2E",
  border:    "#1E1E2E",
  text:      "#FFFFFF",
  muted:     "rgba(255,255,255,0.4)",
  sub:       "rgba(255,255,255,0.65)",
  accent:    "#6D28D9",
  accentDim: "rgba(109,40,217,0.18)",
  accentGlow:"rgba(109,40,217,0.35)",
  amber:     "#D97706",
  amberDim:  "rgba(217,119,6,0.12)",
  green:     "#10B981",
  red:       "#EF4444",
  redDim:    "rgba(239,68,68,0.12)",
};

// ── Types ──────────────────────────────────────────────────────
type Phase    = "loading" | "auth" | "confirm" | "profile";
type AuthMode = "login"   | "signup";
type Lang     = "DE"      | "AR"   | "EN";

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

// XP needed to reach next level from current level
const xpForLevel = (lvl: number) => (lvl + 1) * 500;

// ── Component ──────────────────────────────────────────────────
export default function ProfileScreen() {
  const insets = useSafeAreaInsets();

  const [phase,    setPhase]    = useState<Phase>("loading");
  const [mode,     setMode]     = useState<AuthMode>("login");
  const [profile,  setProfile]  = useState<UserProfile | null>(null);

  // Form fields
  const [email,          setEmail]          = useState("");
  const [password,       setPassword]       = useState("");
  const [username,       setUsername]       = useState("");
  const [error,          setError]          = useState<string | null>(null);
  const [busy,           setBusy]           = useState(false);
  const [confirmedEmail, setConfirmedEmail] = useState("");
  const [confirmLang,    setConfirmLang]    = useState<Lang>("DE");

  // XP bar animation
  const xpAnim = useRef(new Animated.Value(0)).current;

  // ── Auth state listener ────────────────────────────────────
  useEffect(() => {
    console.log("[Profile] mount — checking session");

    supabase.auth.getSession()
      .then(({ data: { session }, error }) => {
        console.log("[Profile] getSession →", session?.user?.id ?? "no session", error ?? "");
        if (session?.user) {
          loadProfile();
        } else {
          setPhase("auth");
        }
      })
      .catch((e) => {
        console.log("[Profile] getSession threw:", e);
        setPhase("auth");
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      console.log("[Profile] onAuthStateChange:", _event, session?.user?.id ?? "signed out");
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
    console.log("[Profile] loadProfile — calling auth.getUser()");
    try {
      const data = await auth.getUser();
      console.log("[Profile] auth.getUser() →", data ? (data as UserProfile).username : "null");
      if (data) {
        setProfile(data as UserProfile);
        setPhase("profile");
        animateXP(data as UserProfile);
      } else {
        setPhase("auth");
      }
    } catch (e) {
      console.log("[Profile] auth.getUser() threw:", e);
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
      console.log("handleLogin error:", e);
      setError(e?.message ?? "Login fehlgeschlagen");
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
      setError(e?.message ?? "Registrierung fehlgeschlagen");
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
        <ActivityIndicator size="large" color={D.accent} />
      </View>
    );
  }

  // ── Render: confirm ───────────────────────────────────────
  if (phase === "confirm") {
    const TITLE: Record<Lang, string> = {
      DE: "Fast fertig!",
      AR: "اكتمل تقريباً!",
      EN: "Almost there!",
    };
    const MSG: Record<Lang, string> = {
      DE: `Bestätige deine E-Mail — Wir haben dir einen Link an ${confirmedEmail} geschickt.`,
      AR: `أكّد بريدك الإلكتروني — لقد أرسلنا لك رابطاً إلى ${confirmedEmail}.`,
      EN: `Confirm your email — We sent a link to ${confirmedEmail}.`,
    };
    const BACK: Record<Lang, string> = {
      DE: "Zurück zum Login",
      AR: "العودة إلى تسجيل الدخول",
      EN: "Back to Login",
    };
    const HINT: Record<Lang, string> = {
      DE: "Kein Link angekommen? Prüfe deinen Spam-Ordner.",
      AR: "لم يصلك الرابط؟ تحقق من مجلد الرسائل غير المرغوب فيها.",
      EN: "No link arrived? Check your spam folder.",
    };
    const isRtl = confirmLang === "AR";

    return (
      <View style={[styles.root, styles.confirmRoot]}>
        {/* Lang selector */}
        <View style={[styles.confirmLangRow, { paddingTop: insets.top + 16 }]}>
          {(["DE", "AR", "EN"] as Lang[]).map((l) => (
            <TouchableOpacity
              key={l}
              style={[styles.langBtn, confirmLang === l && styles.langBtnOn]}
              onPress={() => setConfirmLang(l)}
              activeOpacity={0.7}
            >
              <Text style={[styles.langTxt, confirmLang === l && styles.langTxtOn]}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Mail icon */}
        <View style={styles.mailIconWrap}>
          <Text style={styles.mailIcon}>✉️</Text>
          <View style={styles.mailGlow} />
        </View>

        {/* Title */}
        <Text style={[styles.confirmTitle, isRtl && styles.rtl]}>{TITLE[confirmLang]}</Text>

        {/* Message card */}
        <View style={styles.confirmCard}>
          <Text style={[styles.confirmMsg, isRtl && styles.rtl]}>{MSG[confirmLang]}</Text>
          <Text style={[styles.confirmHint, isRtl && styles.rtl]}>{HINT[confirmLang]}</Text>
        </View>

        {/* Back button */}
        <TouchableOpacity style={styles.backBtn} onPress={handleBackToLogin} activeOpacity={0.85}>
          <Text style={styles.backTxt}>{BACK[confirmLang]}</Text>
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
          {/* Logo / headline */}
          <View style={styles.authHeader}>
            <View style={styles.logoCircle}>
              <Text style={styles.logoEmoji}>⚡</Text>
            </View>
            <Text style={styles.logoTitle}>efred</Text>
            <Text style={styles.logoSub}>
              {isSignup
                ? "Erstelle dein Profil und sammel XP"
                : "Willkommen zurück"}
            </Text>
          </View>

          {/* Mode toggle */}
          <View style={styles.modePill}>
            {(["login", "signup"] as AuthMode[]).map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.modeBtn, mode === m && styles.modeBtnOn]}
                onPress={() => switchMode(m)}
                activeOpacity={0.8}
              >
                <Text style={[styles.modeTxt, mode === m && styles.modeTxtOn]}>
                  {m === "login" ? "Einloggen" : "Registrieren"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Form */}
          <View style={styles.formCard}>
            {isSignup && (
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Benutzername</Text>
                <TextInput
                  style={styles.fieldInput}
                  placeholder="dein_username"
                  placeholderTextColor={D.muted}
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>
            )}

            <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>E-Mail</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="deine@email.de"
                placeholderTextColor={D.muted}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                autoCorrect={false}
              />
            </View>

            <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>Passwort</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="••••••••"
                placeholderTextColor={D.muted}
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
                    {isSignup ? "Profil erstellen" : "Einloggen"}
                  </Text>
              }
            </TouchableOpacity>
          </View>

          <Text style={styles.legalTxt}>
            Mit der Registrierung stimmst du den Nutzungsbedingungen zu.
          </Text>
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
        <View style={styles.xpHeader}>
          <View style={styles.levelBadge}>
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
        <Text style={styles.xpHint}>
          Noch {(next - xp).toLocaleString()} XP bis Level {lvl + 1}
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
          <Text style={[styles.statVal, streak > 0 && styles.statValAmber]}>
            {streak}
          </Text>
          <Text style={styles.statLbl}>
            {streak === 1 ? "Tag Streak" : "Tage Streak"}
          </Text>
        </View>

        <View style={styles.statCard}>
          <Text style={styles.statIcon}>💬</Text>
          <Text style={styles.statVal}>{answers}</Text>
          <Text style={styles.statLbl}>Antworten</Text>
        </View>

        <View style={styles.statCard}>
          <Text style={styles.statIcon}>⭐</Text>
          <Text style={styles.statVal}>{wins}</Text>
          <Text style={styles.statLbl}>Wins</Text>
        </View>
      </View>

      {/* ── Logout ───────────────────────────────────────── */}
      <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
        <Text style={styles.logoutTxt}>Ausloggen</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: D.bg },
  center: { flex: 1, backgroundColor: D.bg, justifyContent: "center", alignItems: "center" },

  authContent: { paddingHorizontal: Spacing.md, paddingBottom: 60, gap: Spacing.lg },
  authHeader:  { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.md },
  logoCircle:  { width: 72, height: 72, borderRadius: 36, backgroundColor: D.accent, justifyContent: "center", alignItems: "center", shadowColor: D.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.45, shadowRadius: 20, elevation: 8 },
  logoEmoji:   { fontSize: 34 },
  logoTitle:   { fontSize: 32, fontWeight: "900", color: D.text, letterSpacing: -1 },
  logoSub:     { ...Typography.body, color: D.muted, textAlign: "center" },

  modePill:  { flexDirection: "row", backgroundColor: D.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: D.border, padding: 4, gap: 4 },
  modeBtn:   { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: BorderRadius.md },
  modeBtnOn: { backgroundColor: D.accent, shadowColor: D.accent, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 },
  modeTxt:   { ...Typography.button, color: D.muted },
  modeTxtOn: { color: "#fff" },

  formCard:   { backgroundColor: D.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: D.border, gap: Spacing.md },
  fieldWrap:  { gap: 6 },
  fieldLabel: { ...Typography.label, color: D.sub, textTransform: "uppercase", letterSpacing: 0.8 },
  fieldInput: { ...Typography.body, color: D.text, backgroundColor: D.surfaceHi, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.md, paddingVertical: 12, borderWidth: 1, borderColor: D.border },
  errorBox:   { backgroundColor: D.redDim, borderRadius: BorderRadius.md, padding: Spacing.sm, borderWidth: 1, borderColor: D.red },
  errorTxt:   { ...Typography.caption, color: D.red },
  submitBtn:  { backgroundColor: D.accent, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", shadowColor: D.accent, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 6 },
  submitBtnOff:{ opacity: 0.35, shadowOpacity: 0 },
  submitTxt:  { ...Typography.button, color: "#fff", fontSize: 16 },

  legalTxt: { ...Typography.caption, color: D.muted, textAlign: "center" },

  confirmRoot:    { justifyContent: "center", alignItems: "center", paddingHorizontal: Spacing.lg, gap: Spacing.lg },
  confirmLangRow: { flexDirection: "row", gap: 6, marginBottom: Spacing.sm },
  langBtn:        { paddingHorizontal: 14, paddingVertical: 6, borderRadius: BorderRadius.full, backgroundColor: D.surface, borderWidth: 1, borderColor: D.border },
  langBtnOn:      { backgroundColor: D.accent, borderColor: D.accent },
  langTxt:        { ...Typography.label, color: D.muted, fontWeight: "700" },
  langTxtOn:      { color: "#fff" },
  mailIconWrap:   { position: "relative", alignItems: "center", justifyContent: "center", marginBottom: Spacing.sm },
  mailIcon:       { fontSize: 72 },
  mailGlow:       { position: "absolute", width: 100, height: 100, borderRadius: 50, backgroundColor: D.accentGlow, zIndex: -1 },
  confirmTitle:   { fontSize: 26, fontWeight: "900", color: D.text, letterSpacing: -0.5, textAlign: "center" },
  confirmCard:    { backgroundColor: D.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: D.border, gap: Spacing.sm, width: "100%" },
  confirmMsg:     { ...Typography.body, color: D.text, lineHeight: 22, textAlign: "center" },
  confirmHint:    { ...Typography.caption, color: D.muted, textAlign: "center" },
  backBtn:        { width: "100%", backgroundColor: D.accent, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", shadowColor: D.accent, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 6 },
  backTxt:        { ...Typography.button, color: "#fff", fontSize: 16 },
  rtl:            { textAlign: "right", writingDirection: "rtl" },

  profileContent: { paddingHorizontal: Spacing.md, paddingBottom: 60, gap: Spacing.lg },

  avatarSection: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.md },
  avatarRing:    { width: 92, height: 92, borderRadius: 46, padding: 3, backgroundColor: D.accent, justifyContent: "center", alignItems: "center", shadowColor: D.accent, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 20, elevation: 8 },
  avatarCircle:  { width: 86, height: 86, borderRadius: 43, backgroundColor: D.surfaceHi, justifyContent: "center", alignItems: "center" },
  avatarInitial: { fontSize: 36, fontWeight: "900", color: D.text },
  displayName:   { fontSize: 24, fontWeight: "800", color: D.text, letterSpacing: -0.5 },
  handle:        { ...Typography.body, color: D.muted },

  xpCard:    { backgroundColor: D.surface, borderRadius: BorderRadius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: D.border, gap: Spacing.sm },
  xpHeader:  { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  levelBadge:{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: D.accentDim, borderRadius: BorderRadius.full, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 1, borderColor: D.accent + "55" },
  levelIcon: { fontSize: 14 },
  levelTxt:  { fontSize: 14, fontWeight: "800", color: D.accent },
  xpNumbers: { ...Typography.caption, color: D.muted, fontWeight: "600" },
  xpTrack:   { height: 8, backgroundColor: D.surfaceHi, borderRadius: BorderRadius.full, overflow: "hidden" },
  xpFill:    { height: "100%", backgroundColor: D.accent, borderRadius: BorderRadius.full, shadowColor: D.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.6, shadowRadius: 6 },
  xpHint:    { ...Typography.caption, color: D.muted },

  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  statCard:  { flex: 1, minWidth: "45%", backgroundColor: D.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, alignItems: "center", gap: 4, borderWidth: 1, borderColor: D.border },
  statCardAccent:{ borderColor: D.accent + "55", backgroundColor: D.accentDim },
  statCardAmber: { borderColor: D.amber + "55", backgroundColor: D.amberDim },
  statIcon:  { fontSize: 22 },
  statVal:   { fontSize: 28, fontWeight: "900", color: D.text, letterSpacing: -1 },
  statValAmber:{ color: D.amber },
  statLbl:   { ...Typography.caption, color: D.muted, textAlign: "center" },

  logoutBtn: { backgroundColor: D.redDim, borderRadius: BorderRadius.lg, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: D.red + "44", marginTop: Spacing.sm },
  logoutTxt: { ...Typography.button, color: D.red },
});
```
