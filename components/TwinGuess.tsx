// components/TwinGuess.tsx
// Heute, after answering a card with options: "🤖 Dein Zwilling hätte „B“
// gewählt — ✅ Treffer". Asked only AFTER the player has picked (so the
// guess can never nudge the real answer), from the twin's portrait and the
// player's other answers — the answer to this card is left out on the
// server (supabase/functions/twin, predict). One guess per card, kept on
// the server; renders nothing unless the player has an active twin
// (consent + portrait) or when anything fails.
import React, { useEffect, useState } from "react";
import { View, Text, ActivityIndicator, StyleSheet } from "react-native";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { twin, type TwinGuess as Guess } from "../lib/supabase";
import { useTwinStatus } from "../lib/useTwinStatus";
import { twinCanGuess, pick } from "../lib/twin";
import { optionChipText, type AnswerOption } from "../lib/dailyFive";
import type { Lang, Translations } from "../lib/i18n";

// Per app session: a card that re-mounts doesn't ask again.
const guessCache = new Map<string, Guess>();

export function TwinGuess({ t, lang, isRtl, questionId, options, ownChoice }: {
  t: Translations["twin"];
  lang: Lang;
  isRtl: boolean;
  questionId: string;
  options: AnswerOption[];
  ownChoice: number | null;
}) {
  const status = useTwinStatus();
  const can = twinCanGuess(status) && ownChoice !== null;
  const [guess, setGuess] = useState<Guess | null>(() => guessCache.get(questionId) ?? null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!can) return;
    const cached = guessCache.get(questionId);
    if (cached) { setGuess(cached); return; }
    let alive = true;
    setLoading(true);
    twin.predict(questionId)
      .then((g) => {
        if (!Number.isInteger(g.choice) || !options[g.choice]) return;
        guessCache.set(questionId, g);
        if (alive) setGuess(g);
      })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // options only matter for the range check above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [can, questionId]);

  if (!can) return null;
  if (!guess) {
    return loading ? (
      <View style={[styles.card, styles.row, isRtl && styles.rowRtl]}>
        <ActivityIndicator size="small" color={Colors.teal} />
        <Text style={[styles.loadingTxt, isRtl && styles.rtl]}>{t.guessLoading}</Text>
      </View>
    ) : null;
  }
  const option = options[guess.choice];
  if (!option) return null;
  const hit = guess.choice === ownChoice;
  const reason = pick(guess.reason, lang);
  const line = t.guessLine(optionChipText(option, lang));
  return (
    <View
      style={[styles.card, { borderColor: hit ? Colors.green : Colors.coral }]}
      accessible
      accessibilityLabel={`${line} ${hit ? t.guessHit : t.guessMiss}`}
    >
      <Text style={[styles.line, isRtl && styles.rtl]}>🤖 {line}</Text>
      <Text style={[styles.verdict, { color: hit ? Colors.green : Colors.coral }, isRtl && styles.rtl]}>
        {hit ? t.guessHit : t.guessMiss}
      </Text>
      {!!reason && <Text style={[styles.reason, isRtl && styles.rtl]}>{reason}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: Spacing.md, padding: Spacing.md, gap: 4,
    borderRadius: BorderRadius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
  },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  rowRtl: { flexDirection: "row-reverse" },
  loadingTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  line: { fontSize: 15, fontWeight: "800", color: Colors.text },
  verdict: { fontSize: 14, fontWeight: "900" },
  reason: { ...Typography.caption, color: Colors.muted, fontStyle: "italic" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});
