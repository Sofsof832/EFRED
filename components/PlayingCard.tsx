// components/PlayingCard.tsx
// Kartentisch pass (2026-10-18) — the daily question as a real playing card.
//
// Heute used to be a long scroll of equally loud blocks; this pass turns its
// core into one physical object: today's questions (3, or 5 on the 5-card day) are a small deck, the
// current one is dealt onto the table face-down and flips over, the player
// writes their answer straight onto the card and "plays" it (a stamp lands
// on it), a skipped card is tossed aside. Everyone else's answers lie on the
// table as cards too (TableCard), the best one as the trump.
//
// Purely visual. Nothing in here knows about questions, timers, answers,
// XP or Supabase — app/(tabs)/index.tsx keeps all of that and passes the
// content in as children. Animation rules as everywhere in this app
// (feedback_animation_rules): native driver only, opacity/transform only,
// no native- and JS-driven value ever shares a style, reduce motion turns
// every movement into a plain cut/fade, and a fail-safe snaps the card to
// its resting state if the native driver never runs.
import React, { createContext, forwardRef, useContext, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { View, Text, StyleSheet, Animated, Dimensions, Easing, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Path } from "react-native-svg";
import { Colors } from "../constants/design";
import { useReduceMotion } from "./CompanionFX";

// ── Paper + ink ────────────────────────────────────────────────
// The card face is ivory paper with dark ink — the one light surface in the
// app, so the question is the brightest thing on screen. Ink colours are
// all ≥ 4.5:1 on the paper (checked against #FFFDF7 / #F7EEDD).
export const CARD_PAPER = {
  face: ["#F2E8D4", "#E5D2B5"] as [string, string],
  ink: "#2A1450",
  sub: "#5E4B78",
  muted: "#7A6893",
  well: "rgba(42,20,80,0.045)",
  wellBorder: "rgba(42,20,80,0.18)",
  hairline: "rgba(42,20,80,0.12)",
};

// One "suit" per question type (supabase/sql/question_types.sql) — the ink
// of its corner indices, ribbon and frame, so three cards of one day never
// look the same. Unknown types fall back to hypothetical's violet.
export interface CardSuit { ink: string; glyph: string }
const SUITS: Record<string, CardSuit> = {
  hypothetical: { ink: "#6D28D9", glyph: "💭" },
  confession:   { ink: "#BE185D", glyph: "🤫" },
  memory:       { ink: "#0F766E", glyph: "📸" },
  dilemma:      { ink: "#B45309", glyph: "⚖️" },
  hot_take:     { ink: "#B91C1C", glyph: "🔥" },
  prediction:   { ink: "#4338CA", glyph: "🔮" },
  persuade:     { ink: "#C2410C", glyph: "🗣️" },
  superlative:  { ink: "#A16207", glyph: "🏆" },
  judgment:     { ink: "#1D4ED8", glyph: "🧭" },
  perspective:  { ink: "#047857", glyph: "🫂" },
};
export function suitForType(type: string | null | undefined): CardSuit {
  return (type && SUITS[type]) || SUITS.hypothetical;
}

// The 5-card day's world cards (lib/dailyFive.ts cardKindFor) get one look
// per lane instead of their question type; Meinung / Story cards keep the
// type suit. Inks checked like the ones above (≥ 4.5:1 on both papers).
const LANE_SUITS: Record<"world" | "sport" | "ai", CardSuit> = {
  world: { ink: "#0369A1", glyph: "🌍" },
  sport: { ink: "#166534", glyph: "⚽" },
  ai:    { ink: "#A21CAF", glyph: "🤖" },
};
export function suitForCard(kind: string | null | undefined, type: string | null | undefined): CardSuit {
  if (kind === "world" || kind === "sport" || kind === "ai") return LANE_SUITS[kind];
  return suitForType(type);
}

const CARD_RADIUS = 22;
const FRAME_INSET = 7;

// ── Corner index ("A♠" in a real deck: rank over suit) ─────────
function CornerIndex({ rank, glyph, color, position, isRtl }: {
  rank: string; glyph: string; color: string; position: "top" | "bottom"; isRtl: boolean;
}) {
  // Top corner sits at the reading start, the bottom one at the reading
  // end and upside down — exactly like a printed card.
  const side = position === "top" ? (isRtl ? "right" : "left") : (isRtl ? "left" : "right");
  return (
    <View
      pointerEvents="none"
      style={[
        styles.corner,
        position === "top" ? styles.cornerTop : styles.cornerBottom,
        { [side]: 13 } as ViewStyle,
        position === "bottom" && styles.cornerFlipped,
      ]}
    >
      <Text style={[styles.cornerRank, { color }]}>{rank}</Text>
      <Text style={styles.cornerGlyph}>{glyph}</Text>
    </View>
  );
}

// ── Card face ──────────────────────────────────────────────────
interface CardFaceProps {
  suit: CardSuit;
  rank: string;
  ribbon?: string | null;
  isRtl: boolean;
  minHeight?: number;
  // Faint big suit glyph in the middle of the card (the "pip").
  watermark?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
  // Absolutely positioned layers on top of the paper, inside the rounded
  // clip (e.g. Heute's urgency border pulse).
  overlay?: React.ReactNode;
}

export function CardFace({ suit, rank, ribbon, isRtl, minHeight, watermark = true, children, footer, overlay }: CardFaceProps) {
  return (
    // Shadow on a plain View with its own background + radius and NO
    // overflow:hidden (that would clip the shadow on iOS); the clip lives
    // one level down.
    <View style={[styles.faceShadow, minHeight ? { minHeight } : null]}>
      <View style={[styles.faceClip, minHeight ? { minHeight } : null]}>
        <LinearGradient colors={CARD_PAPER.face} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
        <View pointerEvents="none" style={[styles.frame, { borderColor: suit.ink + "40" }]} />
        {watermark && (
          <View pointerEvents="none" style={styles.watermarkWrap}>
            <Text style={styles.watermark}>{suit.glyph}</Text>
          </View>
        )}
        <CornerIndex rank={rank} glyph={suit.glyph} color={suit.ink} position="top" isRtl={isRtl} />
        <CornerIndex rank={rank} glyph={suit.glyph} color={suit.ink} position="bottom" isRtl={isRtl} />
        <View style={styles.faceBody}>
          {/* Type ribbon next to the top corner index (reading start) —
              the opposite corner is where Heute's companion peeks in. */}
          {!!ribbon && (
            <Text
              style={[styles.ribbon, { color: suit.ink }, isRtl ? styles.ribbonRtl : styles.ribbonLtr]}
              numberOfLines={1}
            >
              {ribbon}
            </Text>
          )}
          {children}
        </View>
        {footer ? <View style={styles.faceFooter}>{footer}</View> : null}
        {overlay}
      </View>
    </View>
  );
}

// ── Card back ──────────────────────────────────────────────────
// Deep purple with a gold frame, a faint diamond lattice and the efred
// monogram — what every card looks like before it's turned over.
const LATTICE = (() => {
  // Diamond grid in a 100×140 box, stretched to the card (preserveAspectRatio
  // "none" — a faint decorative lattice can take the slight stretch).
  const step = 10;
  let d = "";
  for (let i = -140; i <= 100; i += step) d += `M${i} 0 L${i + 140} 140 `;
  for (let i = 0; i <= 240; i += step) d += `M${i} 0 L${i - 140} 140 `;
  return d;
})();

export function CardBack({ style, children }: { style?: StyleProp<ViewStyle>; children?: React.ReactNode }) {
  return (
    <View style={[styles.backShadow, style]}>
      <View style={styles.backClip}>
        <LinearGradient colors={["#5A2E96", "#2A1450", "#1A0B33"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
        <View pointerEvents="none" style={styles.backFrame}>
          <Svg width="100%" height="100%" viewBox="0 0 100 140" preserveAspectRatio="none">
            <Path d={LATTICE} stroke={Colors.gold} strokeOpacity={0.13} strokeWidth={0.6} />
          </Svg>
        </View>
        <View pointerEvents="none" style={styles.backCenter}>
          <View style={styles.medallion}>
            <Text style={styles.monogram}>e</Text>
          </View>
          <Text style={styles.backWordmark}>efred</Text>
        </View>
        {children ? <View style={styles.backContent}>{children}</View> : null}
      </View>
    </View>
  );
}

// ── Dealt card: deal, flip, play, toss ─────────────────────────
export interface DealtCardHandle {
  // Toss the card off the table (skip). onDone fires once it's gone.
  discard: (onDone?: () => void) => void;
}

interface DealtCardProps {
  // null = the card lies face-down (still loading). A new value deals a
  // fresh card from below and turns it over; null → value only turns it.
  dealKey: string | null;
  // true = this card has been played. false → true while mounted is the
  // "play" moment: the card is slapped down and any <CardStamp> inside it
  // lands with a thump; otherwise a stamp just sits there.
  played?: boolean;
  isRtl: boolean;
  // Shown on the back while dealKey is null (e.g. waiting dots).
  backContent?: React.ReactNode;
  children: React.ReactNode;
}

export const DealtCard = forwardRef<DealtCardHandle, DealtCardProps>(function DealtCard(
  { dealKey, played = false, isRtl, backContent, children },
  ref
) {
  const reduceMotion = useReduceMotion();
  const deal  = useRef(new Animated.Value(0)).current;
  const flip  = useRef(new Animated.Value(0)).current;
  const toss  = useRef(new Animated.Value(0)).current;
  const slap  = useRef(new Animated.Value(1)).current;
  const stamp = useRef(new Animated.Value(played ? 1 : 0)).current;
  const prevKeyRef = useRef<string | null | undefined>(undefined);
  const wasPlayedRef = useRef(played);

  useEffect(() => {
    const prevKey = prevKeyRef.current;
    prevKeyRef.current = dealKey;
    toss.setValue(0);
    if (reduceMotion) {
      deal.setValue(1);
      flip.setValue(dealKey ? 1 : 0);
      return;
    }
    // First mount, or a different card: deal from below. Same card that was
    // face-down until now (null → key): it's already on the table, just
    // turn it over.
    const freshDeal = prevKey === undefined || (prevKey !== null && prevKey !== dealKey);
    if (freshDeal) deal.setValue(0);
    flip.setValue(0);
    const steps: Animated.CompositeAnimation[] = [];
    if (freshDeal) {
      steps.push(Animated.timing(deal, { toValue: 1, duration: 360, easing: Easing.out(Easing.cubic), useNativeDriver: true }));
    }
    if (dealKey) {
      steps.push(Animated.timing(flip, { toValue: 1, duration: 480, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }));
    }
    const anim = Animated.sequence(steps);
    anim.start();
    // Never leave content invisible because an animation didn't run.
    const failSafe = setTimeout(() => {
      deal.setValue(1);
      if (dealKey) flip.setValue(1);
    }, 1500);
    return () => { anim.stop(); clearTimeout(failSafe); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealKey, reduceMotion]);

  useEffect(() => {
    const was = wasPlayedRef.current;
    wasPlayedRef.current = played;
    if (played && !was && !reduceMotion) {
      stamp.setValue(0);
      slap.setValue(1);
      Animated.parallel([
        Animated.sequence([
          Animated.timing(slap, { toValue: 1.045, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.spring(slap, { toValue: 1, speed: 14, bounciness: 10, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.delay(140),
          Animated.spring(stamp, { toValue: 1, speed: 16, bounciness: 9, useNativeDriver: true }),
        ]),
      ]).start();
      const failSafe = setTimeout(() => { stamp.setValue(1); slap.setValue(1); }, 1200);
      return () => clearTimeout(failSafe);
    }
    stamp.setValue(played ? 1 : 0);
    slap.setValue(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [played, reduceMotion]);

  useImperativeHandle(ref, () => ({
    discard: (onDone) => {
      Animated.timing(toss, {
        toValue: 1,
        duration: reduceMotion ? 160 : 420,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(() => onDone?.());
    },
  }), [reduceMotion, toss]);

  const anims = useMemo(() => {
    const width = Dimensions.get("window").width;
    // Tossed toward the reading start (left in LTR, right in Arabic).
    const dir = isRtl ? 1 : -1;
    return {
      outer: {
        opacity: Animated.multiply(
          deal.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] }),
          toss.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 1, 0] })
        ),
        transform: [
          { translateY: deal.interpolate({ inputRange: [0, 1], outputRange: [46, 0] }) },
          { translateX: toss.interpolate({ inputRange: [0, 1], outputRange: [0, dir * width * 1.1] }) },
          { translateY: toss.interpolate({ inputRange: [0, 1], outputRange: [0, 40] }) },
          { rotate: deal.interpolate({ inputRange: [0, 1], outputRange: [isRtl ? "6deg" : "-6deg", "0deg"] }) },
          { rotate: toss.interpolate({ inputRange: [0, 1], outputRange: ["0deg", isRtl ? "18deg" : "-18deg"] }) },
          { scale: deal.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
          { scale: slap },
        ] as const,
      },
      front: {
        opacity: flip.interpolate({ inputRange: [0, 0.5, 0.501, 1], outputRange: [0, 0, 1, 1] }),
        transform: [
          { perspective: 1200 },
          { rotateY: flip.interpolate({ inputRange: [0, 0.5, 1], outputRange: ["-90deg", "-90deg", "0deg"] }) },
        ] as const,
      },
      back: {
        opacity: flip.interpolate({ inputRange: [0, 0.5, 0.501, 1], outputRange: [1, 1, 0, 0] }),
        transform: [
          { perspective: 1200 },
          { rotateY: flip.interpolate({ inputRange: [0, 0.5, 1], outputRange: ["0deg", "90deg", "90deg"] }) },
        ] as const,
      },
    };
  }, [deal, flip, toss, slap, isRtl]);

  return (
    <StampAnimContext.Provider value={stamp}>
      <Animated.View style={anims.outer}>
        <Animated.View style={anims.front}>{children}</Animated.View>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFillObject, anims.back]}>
          <CardBack style={StyleSheet.absoluteFillObject}>{backContent}</CardBack>
        </Animated.View>
      </Animated.View>
    </StampAnimContext.Provider>
  );
});

// ── Stamp ("GESPIELT ✓" pressed onto the card) ─────────────────
// Placed by the screen wherever it belongs on the face (Heute puts it on
// the corner of the written answer). Inside a DealtCard it lands with the
// card's play moment; anywhere else it's simply there.
const StampAnimContext = createContext<Animated.Value | null>(null);

export function CardStamp({ label, isRtl, style }: { label: string; isRtl: boolean; style?: StyleProp<ViewStyle> }) {
  const anim = useContext(StampAnimContext);
  const animStyle = useMemo(() => {
    const tilt = isRtl ? "9deg" : "-9deg";
    if (!anim) return { transform: [{ rotate: tilt }] as const };
    return {
      opacity: anim,
      transform: [
        { rotate: tilt },
        { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [1.9, 1] }) },
      ] as const,
    };
  }, [anim, isRtl]);
  return (
    <Animated.View pointerEvents="none" style={[styles.stamp, style, animStyle]}>
      <Text style={styles.stampTxt} numberOfLines={1}>{label}</Text>
    </Animated.View>
  );
}

// ── Deck progress: today's cards as a tiny hand ────────────────
// Replaces the old "1 of 3" bars. Played/skipped cards lie face-up with a
// mark, the current one is lifted, the rest are still face-down.
export function DeckProgress({ marks, current, label, isRtl }: {
  // One entry per card of the day: a mark ("✓", "⏭") once it's done, null
  // while it's still to come (or is the current one).
  marks: (string | null)[];
  current: number;
  label: string;
  isRtl: boolean;
}) {
  return (
    <View style={[styles.deckRow, { flexDirection: isRtl ? "row-reverse" : "row" }]} accessibilityRole="text" accessibilityLabel={label}>
      <View style={[styles.deckCards, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
        {marks.map((mark, i) => {
          const isCurrent = i === current;
          const faceUp = isCurrent || mark != null;
          return (
            <View
              key={i}
              style={[
                styles.miniCard,
                faceUp ? styles.miniFace : styles.miniBack,
                isCurrent && styles.miniCurrent,
              ]}
            >
              <Text style={[styles.miniMark, !faceUp && styles.miniMarkBack]}>
                {mark ?? (isCurrent ? String(i + 1) : "e")}
              </Text>
            </View>
          );
        })}
      </View>
      <Text style={[styles.deckLabel, isRtl && styles.rtlText]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

// ── Fan of today's played cards (end of day) ───────────────────
export function CardFan({ marks }: { marks: string[] }) {
  const n = marks.length;
  return (
    <View style={styles.fan} pointerEvents="none">
      {marks.map((mark, i) => {
        const offset = i - (n - 1) / 2;
        return (
          <View
            key={i}
            style={[
              styles.fanCard,
              { transform: [{ translateX: offset * 34 }, { translateY: Math.abs(offset) * 6 }, { rotate: `${offset * 13}deg` }], zIndex: i },
            ]}
          >
            <LinearGradient colors={CARD_PAPER.face} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFillObject} />
            <View style={styles.fanFrame} />
            <Text style={styles.fanMark}>{mark}</Text>
          </View>
        );
      })}
    </View>
  );
}

// ── Table card: an answer someone played ───────────────────────
// Dark cards on the dark table (their content — reactions, comments,
// menus — is styled for dark surfaces), with a playing-card corner pip for
// the rank. The trump (best answer) gets a gold edge and its own ribbon.
export function TableCard({ rank, trump, trumpLabel, isRtl, head, children }: {
  rank: number;
  trump?: boolean;
  trumpLabel?: string;
  isRtl: boolean;
  // Shown in one row with the rank pip (Heute: the author + follow button).
  head?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <View style={[styles.tableCard, trump && styles.tableCardTrump]}>
      {trump && (
        <LinearGradient
          colors={[Colors.gold + "30", "transparent"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={styles.tableTrumpGlow}
          pointerEvents="none"
        />
      )}
      {trump && !!trumpLabel && (
        <Text style={[styles.tableTrumpLabel, isRtl && styles.rtlText]} numberOfLines={1}>{trumpLabel}</Text>
      )}
      <View style={[styles.tableHeadRow, { flexDirection: isRtl ? "row-reverse" : "row" }]}>
        <View style={[styles.tablePip, trump && styles.tablePipTrump]}>
          <Text style={[styles.tablePipTxt, trump && styles.tablePipTxtTrump]}>{trump ? "👑" : `#${rank}`}</Text>
        </View>
        {head ? <View style={styles.tableHead}>{head}</View> : null}
      </View>
      {children}
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────
const styles = StyleSheet.create({
  rtlText: { textAlign: "right", writingDirection: "rtl" },
  rtlCenter: { writingDirection: "rtl" },

  faceShadow: {
    borderRadius: CARD_RADIUS,
    backgroundColor: CARD_PAPER.face[1],
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.38,
    shadowRadius: 20,
    elevation: 12,
  },
  faceClip: { borderRadius: CARD_RADIUS, overflow: "hidden" },
  frame: {
    position: "absolute",
    top: FRAME_INSET, left: FRAME_INSET, right: FRAME_INSET, bottom: FRAME_INSET,
    borderRadius: CARD_RADIUS - FRAME_INSET + 2,
    borderWidth: 1.5,
  },
  watermarkWrap: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  watermark: { fontSize: 168, opacity: 0.035 },
  corner: { position: "absolute", alignItems: "center", width: 30 },
  cornerTop: { top: 13 },
  cornerBottom: { bottom: 13 },
  cornerFlipped: { transform: [{ rotate: "180deg" }] },
  cornerRank: { fontSize: 19, fontWeight: "900", lineHeight: 21 },
  cornerGlyph: { fontSize: 15, lineHeight: 19 },
  faceBody: { paddingTop: 20, paddingHorizontal: 24, paddingBottom: 8 },
  ribbon: {
    marginTop: -2,
    marginBottom: 16,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: "900",
    letterSpacing: 2.2,
    textTransform: "uppercase",
  },
  // Clears the corner index (13 + 30 wide) on the reading-start side and
  // stops short of the companion on the other.
  ribbonLtr: { alignSelf: "flex-start", marginLeft: 20, marginRight: 70, textAlign: "left" },
  ribbonRtl: { alignSelf: "flex-end", marginRight: 20, marginLeft: 70, textAlign: "right", writingDirection: "rtl" },
  faceFooter: { paddingHorizontal: 24, paddingBottom: 56, paddingTop: 4 },

  backShadow: {
    borderRadius: CARD_RADIUS,
    backgroundColor: "#2A1450",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.38,
    shadowRadius: 20,
    elevation: 12,
  },
  backClip: { flex: 1, borderRadius: CARD_RADIUS, overflow: "hidden" },
  backFrame: {
    position: "absolute",
    top: FRAME_INSET, left: FRAME_INSET, right: FRAME_INSET, bottom: FRAME_INSET,
    borderRadius: CARD_RADIUS - FRAME_INSET + 2,
    borderWidth: 1.5,
    borderColor: Colors.gold + "B3",
    overflow: "hidden",
  },
  backCenter: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", gap: 6 },
  medallion: {
    width: 70, height: 70, borderRadius: 35,
    borderWidth: 2, borderColor: Colors.gold,
    backgroundColor: "#2A1450",
    alignItems: "center", justifyContent: "center",
  },
  monogram: { fontSize: 38, lineHeight: 44, fontWeight: "900", color: Colors.gold, marginTop: -4 },
  backWordmark: { fontSize: 12, fontWeight: "900", letterSpacing: 4, color: Colors.gold + "CC" },
  backContent: { position: "absolute", left: 0, right: 0, bottom: 34, alignItems: "center" },

  stamp: {
    position: "absolute",
    borderWidth: 2.5,
    borderColor: "#7C2D12",
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 3,
    backgroundColor: "rgba(255,253,247,0.6)",
  },
  stampTxt: { fontSize: 12, fontWeight: "900", letterSpacing: 2, color: "#7C2D12", textTransform: "uppercase" },

  deckRow: { alignItems: "center", gap: 10, marginBottom: 26 },
  deckCards: { alignItems: "flex-end", gap: 5 },
  miniCard: {
    width: 20, height: 28, borderRadius: 4, borderWidth: 1,
    alignItems: "center", justifyContent: "center",
  },
  miniFace: { backgroundColor: "#FBF5EA", borderColor: "#E7D9BF" },
  miniBack: { backgroundColor: "#3B1F6B", borderColor: Colors.gold + "88" },
  miniCurrent: {
    width: 24, height: 33,
    borderWidth: 2, borderColor: Colors.gold,
    transform: [{ translateY: -3 }],
    shadowColor: Colors.gold, shadowOpacity: 0.6, shadowRadius: 8, shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
  miniMark: { fontSize: 11, fontWeight: "900", color: CARD_PAPER.ink },
  miniMarkBack: { color: Colors.gold, fontSize: 10 },
  deckLabel: { flexShrink: 1, fontSize: 13, fontWeight: "800", color: Colors.sub, letterSpacing: 0.2 },

  fan: { height: 96, alignItems: "center", justifyContent: "flex-end", marginBottom: 14 },
  fanCard: {
    position: "absolute",
    bottom: 0,
    width: 56, height: 80, borderRadius: 9,
    overflow: "hidden",
    alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: "#E7D9BF",
  },
  fanFrame: { position: "absolute", top: 4, left: 4, right: 4, bottom: 4, borderRadius: 6, borderWidth: 1, borderColor: "rgba(109,40,217,0.25)" },
  fanMark: { fontSize: 22, fontWeight: "900", color: CARD_PAPER.ink },

  tableCard: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    marginBottom: 10,
    overflow: "hidden",
  },
  tableCardTrump: { borderWidth: 2, borderColor: Colors.gold },
  tableTrumpGlow: { position: "absolute", top: 0, left: 0, right: 0, height: 90 },
  tableHeadRow: { alignItems: "center", gap: 8, marginBottom: 6 },
  tableHead: { flex: 1, minWidth: 0 },
  tablePip: {
    minWidth: 30, height: 24, paddingHorizontal: 6, borderRadius: 7,
    backgroundColor: "#FBF5EA",
    alignItems: "center", justifyContent: "center",
  },
  tablePipTrump: { backgroundColor: Colors.gold },
  tablePipTxt: { fontSize: 12, fontWeight: "900", color: CARD_PAPER.ink },
  tablePipTxtTrump: { fontSize: 13 },
  tableTrumpLabel: { fontSize: 11, fontWeight: "900", letterSpacing: 1.4, color: Colors.gold, textTransform: "uppercase", marginBottom: 8 },
});
