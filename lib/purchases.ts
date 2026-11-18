// lib/purchases.ts
// Thin wrapper around RevenueCat (react-native-purchases). The package is
// loaded lazily and optionally: until it is installed and
// EXPO_PUBLIC_PLUS_ENABLED=1 is set, every function here is a quiet no-op
// and the app runs as before (see docs/PLUS_SETUP.md). No purchases on web.
//
// The RevenueCat app user id is the Supabase user id, so the webhook
// (supabase/functions/revenuecat-webhook) can book the purchase on the
// right account.
import { Platform } from "react-native";
import { PLUS_ENABLED, PLUS_ENTITLEMENT, periodDays, type PlusPackage } from "./plus";

// deno/metro: a require inside try/catch is an optional dependency.
let RC: any = null;
let looked = false;
function sdk(): any {
  if (looked) return RC;
  looked = true;
  if (!PLUS_ENABLED || Platform.OS === "web") return null;
  try {
    RC = require("react-native-purchases").default ?? null;
  } catch {
    RC = null;
  }
  return RC;
}

const apiKey = (): string | undefined =>
  Platform.OS === "ios" ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
  : Platform.OS === "android" ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
  : undefined;

export function purchasesAvailable(): boolean {
  return !!sdk() && !!apiKey();
}

let configuredFor: string | null | undefined; // undefined = not configured yet
const listeners = new Set<(plus: boolean) => void>();

const hasPlus = (info: any): boolean => !!info?.entitlements?.active?.[PLUS_ENTITLEMENT];

// Call when the signed-in user changes (null = signed out).
export async function syncPurchasesUser(userId: string | null): Promise<boolean> {
  const P = sdk();
  const key = apiKey();
  if (!P || !key) return false;
  try {
    if (configuredFor === undefined) {
      P.configure({ apiKey: key, appUserID: userId ?? undefined });
      P.addCustomerInfoUpdateListener((info: any) => { const p = hasPlus(info); listeners.forEach((l) => l(p)); });
      configuredFor = userId;
    } else if (configuredFor !== userId) {
      if (userId) await P.logIn(userId);
      else await P.logOut().catch(() => undefined); // throws when already anonymous
      configuredFor = userId;
    }
    return userId ? hasPlus(await P.getCustomerInfo()) : false;
  } catch {
    return false;
  }
}

export function onPurchasesPlusChange(cb: (plus: boolean) => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export async function loadPlusPackages(): Promise<PlusPackage[]> {
  const P = sdk();
  if (!P || configuredFor === undefined) return [];
  try {
    const offerings = await P.getOfferings();
    const list: any[] = offerings?.current?.availablePackages ?? [];
    return list.map((p): PlusPackage => {
      const intro = p?.product?.introPrice;
      return {
        id: String(p.identifier),
        kind: p.packageType === "MONTHLY" ? "monthly" : p.packageType === "ANNUAL" ? "annual" : "other",
        priceString: String(p?.product?.priceString ?? ""),
        price: Number(p?.product?.price ?? 0),
        trialDays: intro && Number(intro.price) === 0 ? periodDays(intro.period) : 0,
        raw: p,
      };
    }).filter((p) => p.priceString);
  } catch {
    return [];
  }
}

export interface PurchaseResult { ok: boolean; plus: boolean; cancelled: boolean }

export async function purchasePlus(pkg: PlusPackage): Promise<PurchaseResult> {
  const P = sdk();
  if (!P) return { ok: false, plus: false, cancelled: false };
  try {
    const res = await P.purchasePackage(pkg.raw);
    return { ok: true, plus: hasPlus(res?.customerInfo), cancelled: false };
  } catch (e: any) {
    return { ok: false, plus: false, cancelled: e?.userCancelled === true };
  }
}

export async function restorePlus(): Promise<{ ok: boolean; plus: boolean }> {
  const P = sdk();
  if (!P) return { ok: false, plus: false };
  try {
    return { ok: true, plus: hasPlus(await P.restorePurchases()) };
  } catch {
    return { ok: false, plus: false };
  }
}

// Where the player manages or cancels the subscription.
export function manageSubscriptionUrl(): string {
  return Platform.OS === "ios"
    ? "https://apps.apple.com/account/subscriptions"
    : "https://play.google.com/store/account/subscriptions?package=app.efred.mobile";
}
