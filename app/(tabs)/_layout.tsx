import { useEffect, useMemo, useRef, useState } from "react";
import { Tabs } from "expo-router";
import { Animated, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors, Typography } from "../../constants/design";
import { useLangStore, useAuthStore } from "../../store";
import { translations } from "../../lib/i18n";
import { admin as adminApi } from "../../lib/supabase";
import { Companion, CompanionEgg } from "../../components/Companion";
import { useOwnCompanion } from "../../lib/useOwnCompanion";
import { useRoomHeartbeat } from "../../lib/useRoomHeartbeat";

// Ionicons, not the app's usual emoji (see every other screen's headers/
// buttons) — deliberately scoped to just the tab bar. Emoji glyphs are
// fixed-color font characters that ignore RN's `color` style entirely, so
// the previous 🎉/🏠/👥/👤/🛡️ icons never actually took
// tabBarActiveTintColor/tabBarInactiveTintColor — only the label text
// under them did. A proper icon set is required for the active pill's
// full-accent icon + 18%-opacity capsule background below, which needs a
// tintable glyph. Each tab swaps to its filled variant when focused
// (outline otherwise), the same pattern iOS's own tab bars use.
type IoniconName = keyof typeof Ionicons.glyphMap;

// "Lebendige Begleiter" pass — a tab that becomes active pops (springy
// scale overshoot, native-driven transform only) instead of just switching
// glyphs, so moving around the app has a bit of bounce.
function useFocusPop(focused: boolean): Animated.Value {
  const pop = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!focused) return;
    pop.setValue(0.72);
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 16 }).start();
  }, [focused, pop]);
  return pop;
}

function TabIcon({ focused, color, size, outline, filled }: {
  focused: boolean; color: string; size: number; outline: IoniconName; filled: IoniconName;
}) {
  const pop = useFocusPop(focused);
  return (
    <Animated.View style={[styles.iconWrap, focused && styles.iconWrapActive, { transform: [{ scale: pop }] }]}>
      <Ionicons name={focused ? filled : outline} size={size} color={color} />
    </Animated.View>
  );
}

// The Profil tab shows the player's own companion (or its egg) instead of
// a generic person glyph — the companion is on screen wherever you are.
// Its effects only run while the tab is active; otherwise it just breathes.
function CompanionTabIcon({ focused }: { focused: boolean }) {
  const { companion, companionStage } = useOwnCompanion();
  const pop = useFocusPop(focused);
  return (
    <Animated.View
      style={[styles.iconWrap, focused && styles.iconWrapActive, !focused && styles.iconDim, { transform: [{ scale: pop }] }]}
    >
      {companion ? (
        <Companion type={companion.id} stage={companionStage} size={22} fx={focused ? "lite" : "off"} />
      ) : (
        <CompanionEgg size={24} />
      )}
    </Animated.View>
  );
}

// Module-level, not inline on <Tabs> below — kept as general hygiene
// (avoids a fresh object per TabLayout render feeding into a nested
// navigator's screenOptions). NOTE: this was tried as a fix for the web
// "Maximum update depth exceeded" crash and did NOT fix it — the crash
// reproduces even with a bare <Tabs /> containing no screenOptions at all.
// Root cause is upstream (see app/_layout.tsx's SCREEN_OPTIONS comment).
const TABS_SCREEN_OPTIONS = {
  headerShown: false,
  tabBarActiveTintColor: Colors.gold,
  tabBarInactiveTintColor: Colors.muted,
  tabBarStyle: {
    backgroundColor: Colors.surface,
    borderTopColor: Colors.border,
    borderTopWidth: 1,
    height: 60,
    paddingBottom: 8,
  },
  tabBarLabelStyle: { ...Typography.caption, fontWeight: "600" as const },
  // Kartentisch pass — a short cross-fade between tabs instead of a hard
  // cut (bottom-tabs v7, native-driven). Fade, not "shift": no left/right
  // direction to get wrong in Arabic.
  animation: "fade" as const,
} as const;

// Same reasoning — stable icon renderers instead of a fresh arrow function
// per Tabs.Screen on every render.
const partyIcon     = (p: any) => <TabIcon {...p} outline="game-controller-outline" filled="game-controller" />;
const heuteIcon      = (p: any) => <TabIcon {...p} outline="globe-outline" filled="globe" />;
const profileIcon    = (p: any) => <CompanionTabIcon focused={p.focused} />;
const adminIcon      = (p: any) => <TabIcon {...p} outline="shield-checkmark-outline" filled="shield-checkmark" />;
// Shared by every tab-bar-hidden screen below — same {href: null} value,
// no reason for each to be its own fresh object.
const HIDDEN_SCREEN_OPTIONS = { href: null } as const;

export default function TabLayout() {
  // Party rooms: "still at the table" check-ins + "Zurück ins Spiel"
  // bookkeeping for whichever mode screen holds the shared room — once,
  // here, instead of in each of the five (lib/useRoomHeartbeat.ts).
  useRoomHeartbeat();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isAdmin = useAuthStore((s) => s.user?.isAdmin === true);

  // Admins only: open answer reports as a badge on the Admin tab, so new
  // reports are noticed without opening the review queue (App Store
  // Guideline 1.2 — timely response). A count only, no content or user
  // data; refreshed every 2 minutes while an admin has the app open.
  const [pendingReportCount, setPendingReportCount] = useState(0);
  useEffect(() => {
    if (!isAdmin) { setPendingReportCount(0); return; }
    let cancelled = false;
    const load = () => {
      adminApi.getPendingReports()
        .then((rows) => { if (!cancelled) setPendingReportCount(rows.length); })
        .catch(() => {});
    };
    load();
    const interval = setInterval(load, 120_000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [isAdmin]);

  // Only these four actually vary (by lang and/or isAdmin) — everything
  // else about the tab bar is the static TABS_SCREEN_OPTIONS/icon
  // constants above. Memoized so a Tabs.Screen's `options` object keeps
  // the same reference across renders that don't actually change lang or
  // isAdmin, instead of a fresh object every render.
  const partyOptions     = useMemo(() => ({ title: t.tabs.party, tabBarIcon: partyIcon }), [t]);
  const heuteOptions     = useMemo(() => ({ title: t.tabs.heute, tabBarIcon: heuteIcon }), [t]);
  const profileOptions   = useMemo(() => ({ title: t.tabs.profil, tabBarIcon: profileIcon }), [t]);
  const adminOptions    = useMemo(
    () => ({
      title: t.tabs.admin,
      href: isAdmin ? undefined : null,
      tabBarIcon: adminIcon,
      tabBarBadge: isAdmin && pendingReportCount > 0 ? pendingReportCount : undefined,
    }),
    [t, isAdmin, pendingReportCount]
  );

  return (
    <Tabs
      // Simplified nav (Kartentisch pass, 2026-10-18): BOTTOM = Heute,
      // Party, Ich — three tabs instead of five, because five read as "too
      // many windows". What moved, nothing removed:
      //   - Feed is "Tisch der Welt" now: the continuation of Heute once
      //     today's cards are played (DayDoneNextAction, SocialPayoffCard),
      //     with its own back button — not a separate place to wander
      //     into. Same file and route (/(tabs)/feed), just out of the bar.
      //   - Community was ProfileQuestionSection pointed at the player's
      //     own profile — the same section Ich (profile.tsx) already
      //     renders, so the tab was a duplicate. The file stays, hidden.
      // Reordering Tabs.Screen elements changes left-to-right tab bar
      // order, so the list below IS the bar order.
      initialRouteName="index"
      screenOptions={TABS_SCREEN_OPTIONS}
    >
      {/* Globe, not a house — "what's the world's take today?". No
          combined globe+question-mark glyph exists in Ionicons, so this is
          the explicit globe-alone fallback rather than help-circle. */}
      <Tabs.Screen name="index" options={heuteOptions} />
      <Tabs.Screen name="play/party" options={partyOptions} />
      {/* The player's own companion as the Ich icon (CompanionTabIcon). */}
      <Tabs.Screen name="profile" options={profileOptions} />
      {/* Hidden: its content lives on Ich (see the note on <Tabs> above). */}
      <Tabs.Screen name="community" options={HIDDEN_SCREEN_OPTIONS} />
      <Tabs.Screen name="feed" options={HIDDEN_SCREEN_OPTIONS} />
      {/* Hidden from non-admins: href: null drops it from the tab bar
          entirely (same trick as play/couple etc. below) rather than just
          hiding the label, so it never renders as an empty slot. */}
      <Tabs.Screen name="admin/index" options={adminOptions} />
      {/* play/solo, play/fanstage, play/starduell: none of these are linked
          from anywhere in the UI (solo.tsx ships hardcoded fake data,
          fanstage.tsx is fully mocked, starduell's former only entry point —
          Heute's LiveBanner, never enabled — was removed in Block 2B),
          but Expo Router auto-registers every file under app/(tabs)/play/
          as a bottom tab unless it has an explicit Tabs.Screen entry here —
          omitting the entry does NOT keep a file out of the tab bar, it was
          still showing up as one in production. href: null is what
          actually hides it (same trick already used for couple/whosaidit/
          impostor/guessme/admin below). The .tsx files are left in place,
          not deleted, in case any is revived later. */}
      <Tabs.Screen name="play/solo" options={HIDDEN_SCREEN_OPTIONS} />
      <Tabs.Screen name="play/fanstage" options={HIDDEN_SCREEN_OPTIONS} />
      <Tabs.Screen name="play/starduell" options={HIDDEN_SCREEN_OPTIONS} />
      <Tabs.Screen name="play/couple" options={HIDDEN_SCREEN_OPTIONS} />
      <Tabs.Screen name="play/whosaidit" options={HIDDEN_SCREEN_OPTIONS} />
      <Tabs.Screen name="play/impostor" options={HIDDEN_SCREEN_OPTIONS} />
      <Tabs.Screen name="play/guessme" options={HIDDEN_SCREEN_OPTIONS} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  // Capsule wide enough to clear a 22px icon with room either side;
  // accentDim is the app's existing "accent at low opacity" token
  // (rgba(109,40,217,0.18) — already the 15-20% the design calls for), so
  // this reuses it rather than inventing a new alpha value.
  iconWrap:       { width: 40, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  iconWrapActive: { backgroundColor: Colors.accentDim },
  iconDim:        { opacity: 0.7 },
});
