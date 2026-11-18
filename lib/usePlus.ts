// lib/usePlus.ts
// One place that knows whether the signed-in player has EFRED Plus and
// which companion look they wear. Sources, merged:
//   - Supabase get_plus_status() (truth; fed by the RevenueCat webhook)
//   - RevenueCat on the device (so Plus is on the second the purchase
//     goes through, before the webhook arrives)
// usePlusBootstrap() is mounted once in app/_layout.tsx; everything else
// reads usePlus() / useLookOf().
import { useEffect, useState } from "react";
import { create } from "zustand";
import { useAuthStore } from "../store";
import { plus as plusApi } from "./supabase";
import { NO_LOOK, NO_PLUS, PLUS_ENABLED, canUseLooks, parsePlusStatus, sanitizeLook, type CompanionLook, type PlusStatus } from "./plus";
import { onPurchasesPlusChange, syncPurchasesUser } from "./purchases";
import { setStreakSaveAvailable } from "./streakSave";

interface PlusState {
  status: PlusStatus;
  devicePlus: boolean;   // RevenueCat says active
  look: CompanionLook;   // own look (already empty when not entitled)
  loaded: boolean;
  set: (p: Partial<Pick<PlusState, "status" | "devicePlus" | "look" | "loaded">>) => void;
}

export const usePlusStore = create<PlusState>()((set) => ({
  status: NO_PLUS, devicePlus: false, look: NO_LOOK, loaded: false,
  set: (p) => set(p),
}));

export async function refreshPlus(userId: string | null): Promise<void> {
  if (!userId) {
    setStreakSaveAvailable(false);
    usePlusStore.getState().set({ status: NO_PLUS, look: NO_LOOK, devicePlus: false, loaded: true });
    return;
  }
  const [rawStatus, rawLook] = await Promise.all([plusApi.status(), plusApi.look(userId)]);
  const status = parsePlusStatus(rawStatus);
  setStreakSaveAvailable(status.streakSaveAvailable);
  usePlusStore.getState().set({ status, look: sanitizeLook(rawLook), loaded: true });
}

export function usePlusBootstrap(): void {
  const userId = useAuthStore((s) => s.user?.id ?? null);
  useEffect(() => {
    let cancelled = false;
    void refreshPlus(userId);
    if (PLUS_ENABLED) {
      void syncPurchasesUser(userId).then((p) => { if (!cancelled) usePlusStore.getState().set({ devicePlus: p }); });
    }
    return () => { cancelled = true; };
  }, [userId]);
  useEffect(() => onPurchasesPlusChange((p) => {
    usePlusStore.getState().set({ devicePlus: p });
    // the webhook usually lands within seconds — pick up founder/expiry then
    setTimeout(() => { void refreshPlus(useAuthStore.getState().user?.id ?? null); }, 4000);
  }), []);
}

export function usePlus(): { plus: boolean; founder: boolean; looksUnlocked: boolean; status: PlusStatus; look: CompanionLook; loaded: boolean } {
  const { status, devicePlus, look, loaded } = usePlusStore();
  const isPlus = status.plus || devicePlus;
  return { plus: isPlus, founder: status.founder, looksUnlocked: isPlus || canUseLooks(status), status, look, loaded };
}

export interface PublicLook extends CompanionLook { plus: boolean; founder: boolean }
const NO_PUBLIC: PublicLook = { ...NO_LOOK, plus: false, founder: false };

// Another player's look + badge (public profile).
export function useLookOf(userId: string | null | undefined): PublicLook {
  const [look, setLook] = useState<PublicLook>(NO_PUBLIC);
  useEffect(() => {
    let cancelled = false;
    setLook(NO_PUBLIC);
    if (!userId) return;
    plusApi.look(userId).then((raw) => {
      if (cancelled || !raw) return;
      const r = raw as Record<string, unknown>;
      setLook({ ...sanitizeLook(raw), plus: r.plus === true, founder: r.founder === true });
    });
    return () => { cancelled = true; };
  }, [userId]);
  return look;
}
