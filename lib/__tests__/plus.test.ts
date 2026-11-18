import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";
import {
  AURAS, EMBLEMS, FRAMES, SKINS, INTERSTITIAL, afterInterstitial, annualSavingPercent, canUseLooks, dayKey,
  parsePlusStatus, periodDays, sanitizeLook, shouldShowInterstitial, type InterstitialState,
} from "../plus";
import { translations } from "../i18n";

const T0 = Date.parse("2026-11-15T10:00:00Z");
const fresh = (): InterstitialState => ({ appStartedAt: T0, lastShownAt: null, shownToday: 0, day: dayKey(T0) });
const on = { adsEnabled: true, plus: false };

describe("plus status", () => {
  it("active only while not expired", () => {
    expect(parsePlusStatus({ plus: true, expires_at: "2026-12-01T00:00:00Z" }, T0).plus).toBe(true);
    expect(parsePlusStatus({ plus: true, expires_at: "2026-11-01T00:00:00Z" }, T0).plus).toBe(false);
    expect(parsePlusStatus({ plus: true, expires_at: null }, T0).plus).toBe(true);
    expect(parsePlusStatus(null, T0).plus).toBe(false);
    expect(parsePlusStatus({ plus: true, streak_save_available: true }, T0).streakSaveAvailable).toBe(true);
    expect(parsePlusStatus({ plus: false, streak_save_available: true }, T0).streakSaveAvailable).toBe(false);
  });
  it("looks: members or a running 24 h pass", () => {
    const trial = parsePlusStatus({ plus: false, look_trial_until: "2026-11-15T20:00:00Z" }, T0);
    expect(canUseLooks(trial, T0)).toBe(true);
    expect(canUseLooks(trial, Date.parse("2026-11-15T21:00:00Z"))).toBe(false);
    expect(canUseLooks(parsePlusStatus({ plus: false, look_trial_until: "2026-11-15T09:00:00Z" }, T0), T0)).toBe(false);
  });
  it("unknown look ids fall back to none", () => {
    expect(sanitizeLook({ skin: "neon", aura: "gold", emblem: "nope", frame: "ocean" })).toEqual({ skin: "neon", aura: "gold", emblem: null, frame: "ocean" });
    expect(sanitizeLook(null)).toEqual({ skin: null, aura: null, emblem: null, frame: null });
  });
});

describe("interstitial rules", () => {
  it("never for members or when ads are off", () => {
    const later = T0 + INTERSTITIAL.graceMs + 1;
    expect(shouldShowInterstitial(fresh(), later, { adsEnabled: true, plus: true })).toBe(false);
    expect(shouldShowInterstitial(fresh(), later, { adsEnabled: false, plus: false })).toBe(false);
    expect(shouldShowInterstitial(fresh(), later, on)).toBe(true);
  });
  it("grace period, gap and daily cap", () => {
    expect(shouldShowInterstitial(fresh(), T0 + 60_000, on)).toBe(false);
    let s = afterInterstitial(fresh(), T0 + INTERSTITIAL.graceMs + 1);
    expect(shouldShowInterstitial(s, s.lastShownAt! + INTERSTITIAL.minGapMs - 1, on)).toBe(false);
    expect(shouldShowInterstitial(s, s.lastShownAt! + INTERSTITIAL.minGapMs, on)).toBe(true);
    for (let i = 1; i < INTERSTITIAL.perDay; i++) s = afterInterstitial(s, s.lastShownAt! + INTERSTITIAL.minGapMs);
    expect(s.shownToday).toBe(INTERSTITIAL.perDay);
    expect(shouldShowInterstitial(s, s.lastShownAt! + INTERSTITIAL.minGapMs, on)).toBe(false);
    // next day the count starts again
    expect(shouldShowInterstitial(s, s.lastShownAt! + 24 * 3600 * 1000, on)).toBe(true);
  });
});

describe("paywall helpers", () => {
  it("yearly saving and trial length", () => {
    expect(annualSavingPercent(3.99, 24.99)).toBe(48);
    expect(annualSavingPercent(3.99, 47.88)).toBeNull();
    expect(annualSavingPercent(0, 10)).toBeNull();
    expect(periodDays("P1W")).toBe(7);
    expect(periodDays("P3D")).toBe(3);
    expect(periodDays("P1M")).toBe(30);
    expect(periodDays(null)).toBe(0);
  });
});

describe("catalog matches the database and the texts", () => {
  const sql = readFileSync(join(__dirname, "../../supabase/sql/efred_plus.sql"), "utf8");
  const list = (col: string) => {
    const m = new RegExp(`${col}\\s+in \\(([^)]*)\\)`).exec(sql);
    return (m?.[1] ?? "").split(",").map((x) => x.trim().replace(/'/g, "")).sort();
  };
  it("same ids in SQL check constraints", () => {
    expect(list("aura")).toEqual(AURAS.map((a) => a.id).sort());
    expect(list("emblem")).toEqual(EMBLEMS.map((a) => a.id).sort());
    expect(list("frame")).toEqual(FRAMES.map((a) => a.id).sort());
    expect(list("skin")).toEqual(SKINS.map((a) => a.id).sort());
  });
  it("every language has the same plus keys", () => {
    const keys = (o: object) => Object.keys(o).sort();
    expect(keys(translations.AR.plus)).toEqual(keys(translations.DE.plus));
    expect(keys(translations.EN.plus)).toEqual(keys(translations.DE.plus));
  });
});
