import { Tabs } from "expo-router";
import { Colors, Typography } from "../../constants/design";
import { Text } from "react-native";
import { useLangStore } from "../../store";
import { translations } from "../../lib/i18n";

export default function TabLayout() {
  const { lang } = useLangStore();
  const t = translations[lang];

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
        name="play/party"
        options={{
          title: t.tabs.party,
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>🎉</Text>,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t.tabs.profil,
          tabBarIcon: ({ color }) => <Text style={{ fontSize: 20, color }}>👤</Text>,
        }}
      />
      <Tabs.Screen name="play/solo" options={{ href: null }} />
      <Tabs.Screen name="play/fanstage" options={{ href: null }} />
      <Tabs.Screen name="play/starduell" options={{ href: null }} />
    </Tabs>
  );
}
