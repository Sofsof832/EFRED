// components/AdBanner.tsx
// Banner slot for non-Plus players (lib/ads.ts). Renders nothing for Plus
// members, on web, while ads are switched off, before the SDK is ready or
// when no ad could be loaded — so the layout never shows an empty box.
// Under the ad: a small "remove ads" link to the paywall.
import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Colors } from "../constants/design";
import { bannerParts, initAds } from "../lib/ads";
import { ADS_ENABLED, PLUS_ENABLED } from "../lib/plus";
import { usePlus } from "../lib/usePlus";
import { translations } from "../lib/i18n";
import { useLangStore } from "../store";

export function AdBanner() {
  const router = useRouter();
  const { plus, loaded } = usePlus();
  const { lang } = useLangStore();
  const t = translations[lang].plus;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const wanted = ADS_ENABLED && loaded && !plus;

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    initAds().then((ok) => { if (!cancelled) setReady(ok); });
    return () => { cancelled = true; };
  }, [wanted]);

  const parts = wanted && ready && !failed ? bannerParts() : null;
  if (!parts) return null;
  const { BannerAd } = parts;
  return (
    <View style={styles.wrap}>
      <BannerAd unitId={parts.unitId} size={parts.size} onAdFailedToLoad={() => setFailed(true)} />
      {PLUS_ENABLED && (
        <TouchableOpacity onPress={() => router.push({ pathname: "/plus", params: { source: "banner" } })} activeOpacity={0.7}>
          <Text style={styles.link}>{t.removeAds} ›</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: 4, paddingVertical: 6 },
  link: { fontSize: 11, fontWeight: "700", color: Colors.muted },
});
