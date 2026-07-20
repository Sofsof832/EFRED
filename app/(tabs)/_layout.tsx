import { Tabs } from "expo-router";
import { Colors, Typography } from "../../constants/design";
import { Text } from "react-native";
import { useLangStore, useAuthStore } from "../../store";
import { translations } from "../../lib/i18n";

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
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>🎉</Text>,
        }}
      />
      <Tabs.Screen
        name="index"
        options={{
          title: t.tabs.heute,
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>🏠</Text>,
        }}
      />
      <Tabs.Screen
        name="feed"
        options={{
          title: t.tabs.feed,
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>👥</Text>,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t.tabs.profil,
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>👤</Text>,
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
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>🛡️</Text>,
        }}
      />
      <Tabs.Screen name="play/solo" options={{ href: null }} />
      <Tabs.Screen name="play/fanstage" options={{ href: null }} />
      <Tabs.Screen name="play/starduell" options={{ href: null }} />
      <Tabs.Screen name="play/couple" options={{ href: null }} />
    </Tabs>
  );
}
