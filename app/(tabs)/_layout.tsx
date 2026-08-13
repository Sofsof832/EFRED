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

export default function TabLayout() {
  const { lang } = useLangStore();
  const t = translations[lang];
  const isAdmin = useAuthStore((s) => s.user?.isAdmin === true);

  return (
    <Tabs
      // Party is the default landing tab on app launch — expo-router's
      // <Tabs> uses file convention (index.tsx) for the "(tabs)" group's
      // own default route otherwise, so this must be set explicitly;
      // reordering the Tabs.Screen elements below only changes the tab
      // bar's left-to-right order, not which one opens first.
      initialRouteName="play/party"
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
        name="play/party"
        options={{
          title: t.tabs.party,
          // Gamepad — energetic, reads as "play" at a glance.
          tabBarIcon: (p) => <TabIcon {...p} outline="game-controller-outline" filled="game-controller" />,
        }}
      />
      <Tabs.Screen
        name="index"
        options={{
          title: t.tabs.heute,
          // Globe, not a house — "what's the world's take today?". No
          // combined globe+question-mark glyph exists in Ionicons, so this
          // is the explicit globe-alone fallback rather than help-circle.
          tabBarIcon: (p) => <TabIcon {...p} outline="globe-outline" filled="globe" />,
        }}
      />
      <Tabs.Screen
        name="feed"
        options={{
          title: t.tabs.feed,
          // Albums — stacked-cards motif for a feed of answer cards.
          tabBarIcon: (p) => <TabIcon {...p} outline="albums-outline" filled="albums" />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t.tabs.profil,
          // Circular avatar frame — a step up from a plain person silhouette.
          tabBarIcon: (p) => <TabIcon {...p} outline="person-circle-outline" filled="person-circle" />,
        }}
      />
      {/* Hidden from non-admins: href: null drops it from the tab bar
          entirely (same trick as play/solo etc. below) rather than just
          hiding the label, so it never renders as an empty slot. */}
      <Tabs.Screen
        name="admin/index"
        options={{
          title: t.tabs.admin,
          href: isAdmin ? undefined : null,
          tabBarIcon: (p) => <TabIcon {...p} outline="shield-checkmark-outline" filled="shield-checkmark" />,
        }}
      />
      <Tabs.Screen name="play/solo" options={{ href: null }} />
      <Tabs.Screen name="play/fanstage" options={{ href: null }} />
      <Tabs.Screen name="play/starduell" options={{ href: null }} />
      <Tabs.Screen name="play/couple" options={{ href: null }} />
      <Tabs.Screen name="play/whosaidit" options={{ href: null }} />
      <Tabs.Screen name="play/impostor" options={{ href: null }} />
      <Tabs.Screen name="play/guessme" options={{ href: null }} />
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
