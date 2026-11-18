// lib/useGameEndAd.ts
// Shows the capped full-screen ad (lib/ads.ts maybeShowInterstitial) a
// moment after a game has ended — once per game, never for Plus members,
// never while ads are switched off. The short delay lets the final
// scoreboard land first so the ad never covers the result reveal.
import { useEffect, useRef } from "react";
import { ADS_ENABLED } from "./plus";
import { usePlusStore } from "./usePlus";
import { initAds, maybeShowInterstitial } from "./ads";
import { trackEvent } from "./analytics";

const DELAY_MS = 3500;

export function useGameEndAd(ended: boolean, mode: string): void {
  const shownRef = useRef(false);
  // warm the SDK up when a game screen opens, so an ad is loaded by the end
  useEffect(() => { if (ADS_ENABLED) void initAds(); }, []);
  useEffect(() => {
    if (!ended) { shownRef.current = false; return; }
    if (!ADS_ENABLED || shownRef.current) return;
    shownRef.current = true;
    const id = setTimeout(() => {
      const s = usePlusStore.getState();
      if (!s.loaded) return; // unknown status: rather no ad than one for a member
      void maybeShowInterstitial(s.status.plus || s.devicePlus).then((shown) => {
        if (shown) void trackEvent("ad_interstitial_shown", { mode });
      });
    }, DELAY_MS);
    return () => clearTimeout(id);
  }, [ended, mode]);
}
