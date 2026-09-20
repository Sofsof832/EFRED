import { useMemo } from "react";
import { Tabs } from "expo-router";
import { View, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors, Typography } from "../../constants/design";
import { useLangStore, useAuthStore } from "../../store";
import { translations } from "../../lib/i18n";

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

function TabIcon({ focused, color, size, outline, filled }: {
  focused: boolean; color: string; size: number; outline: IoniconName; filled: IoniconName;
}) {
  return (
    <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
      <Ionicons name={focused ? filled : outline} size={size} color={color} />
    </View>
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
} as const;

// Same reasoning — stable icon renderers instead of a fresh arrow function
// per Tabs.Screen on every render.
const partyIcon    = (p: any) => <TabIcon {...p} outline="game-controller-outline" filled="game-controller" />;
const heuteIcon     = (p: any) => <TabIcon {...p} outline="globe-outline" filled="globe" />;
const feedIcon      = (p: any) => <TabIcon {...p} outline="albums-outline" filled="albums" />;
const profileIcon   = (p: any) => <TabIcon {...p} outline="person-circle-outline" filled="person-circle" />;
const adminIcon     = (p: any) => <TabIcon {...p} outline="shield-checkmark-outline" filled="shield-checkmark" />;
// Shared by every tab-bar-hidden screen below — same {href: null} value,
// no reason for each to be its own fresh object.
const HIDDEN_SCREEN_OPTIONS = { href: null } as const;

export default function TabLayout() {
  const { lang } = useLangStore();
  const t = translations[lang];
  const isAdmin = useAuthStore((s) => s.user?.isAdmin === true);

  // Only these five actually vary (by lang and/or isAdmin) — everything
  // else about the tab bar is the static TABS_SCREEN_OPTIONS/icon
  // constants above. Memoized so a Tabs.Screen's `options` object keeps
  // the same reference across renders that don't actually change lang or
  // isAdmin, instead of a fresh object every render.
  const partyOptions   = useMemo(() => ({ title: t.tabs.party, tabBarIcon: partyIcon }), [t]);
  const heuteOptions    = useMemo(() => ({ title: t.tabs.heute, tabBarIcon: heuteIcon }), [t]);
  const feedOptions     = useMemo(() => ({ title: t.tabs.feed, tabBarIcon: feedIcon }), [t]);
  const profileOptions  = useMemo(() => ({ title: t.tabs.profil, tabBarIcon: profileIcon }), [t]);
  const adminOptions    = useMemo(
    () => ({ title: t.tabs.admin, href: isAdmin ? undefined : null, tabBarIcon: adminIcon }),
    [t, isAdmin]
  );

  return (
    <Tabs
      // Final nav (release): BOTTOM = Heute, Party, Profil; Feed moved to
      // a top-right button on the primary tabs instead of its own bottom
      // slot (see app/(tabs)/index.tsx's/play/party.tsx's topBar) — same
      // route (`feed`), same screen, still fully reachable, just no
      // longer a 4th bottom icon. href: null below is what actually keeps
      // it out of the tab bar while leaving it a real, routable screen
      // (same trick already used for admin/couple/whosaidit/impostor/
      // guessme) — reordering Tabs.Screen elements changes left-to-right
      // tab bar order, so Heute is listed first to match.
      initialRouteName="index"
      screenOptions={TABS_SCREEN_OPTIONS}
    >
      {/* Globe, not a house — "what's the world's take today?". No
          combined globe+question-mark glyph exists in Ionicons, so this is
          the explicit globe-alone fallback rather than help-circle. */}
      <Tabs.Screen name="index" options={heuteOptions} />
      <Tabs.Screen name="play/party" options={partyOptions} />
      {/* Circular avatar frame — a step up from a plain person silhouette. */}
      <Tabs.Screen name="profile" options={profileOptions} />
      {/* No longer a bottom tab — see the nav-restructure comment above.
          Still a real, routable screen (router.push("/(tabs)/feed")). */}
      <Tabs.Screen name="feed" options={{ ...feedOptions, href: null }} />
      {/* Hidden from non-admins: href: null drops it from the tab bar
          entirely (same trick as play/couple etc. below) rather than just
          hiding the label, so it never renders as an empty slot. */}
      <Tabs.Screen name="admin/index" options={adminOptions} />
      {/* play/solo, play/fanstage, play/starduell: none of these are linked
          from anywhere in the UI (solo.tsx ships hardcoded fake data,
          fanstage.tsx is fully mocked, starduell's only entry point —
          Heute's LiveBanner — is gated behind isLiveEventActive = false),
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
});
