// components/AdminWorldDrafts.tsx
// Admin tab: the KI-Vorschläge from real headlines. Every evening the
// world-drafts Edge Function (supabase/functions/world-drafts) reads news
// feeds and writes drafts into public.world_question_drafts (supabase/sql/
// daily_five.sql) — a table no player can read. Nothing a model writes
// reaches players until an admin taps "Freigeben" here: approval turns the
// draft into a current question (valid_from/valid_until) for card 1-3 of
// the 5-card day, and it falls out of rotation again when its window ends.
// Below the list: an own current question for news the admin saw elsewhere.
// Every RPC checks is_admin() server-side.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet, Linking } from "react-native";
import { Colors, Spacing, Typography, BorderRadius, TextOnGold } from "../constants/design";
import { admin, isMissingFunctionError, type WorldDraft, type WorldDraftEdits } from "../lib/supabase";
import { showAlert, confirmAlert } from "../lib/alert";
import { flexRow } from "../lib/rtl";
import type { Lang, Translations } from "../lib/i18n";
import { LANE_TOPICS, optionsToLines, parseOptionLines, sourceFor, type AnswerOption } from "../lib/dailyFive";

interface Props {
  t: Translations;
  lang: Lang;
  isRtl: boolean;
  // admin/index.tsx's questionTypeLabel — same labels as everywhere else.
  typeLabel: (questionType: string | null | undefined) => string;
}

// Server dates are UTC (current_date on Supabase) — same convention as
// admin/index.tsx's todayStr().
const utcToday = () => new Date().toISOString().slice(0, 10);
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
function fmtDay(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return "—";
  // Noon UTC: the same calendar day in every timezone from UTC-11 to +11.
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleDateString(lang === "AR" ? "ar" : lang === "DE" ? "de" : "en", { day: "numeric", month: "short" });
  } catch {
    return iso.slice(0, 10);
  }
}

const ALL_TOPICS: string[] = [...LANE_TOPICS[1], ...LANE_TOPICS[2], ...LANE_TOPICS[3]];
const HTTPS_URL = /^https:\/\/[^\s]+$/i;

type TextKey = "text_de" | "text_ar" | "text_en" | "context_de" | "context_ar" | "context_en";
const TEXT_KEYS: TextKey[] = ["text_de", "text_ar", "text_en", "context_de", "context_ar", "context_en"];
type EditForm = Record<TextKey, string> & { options: string };

const emptyCreate = () => ({
  topic: "world",
  text_de: "", text_ar: "", text_en: "",
  context_de: "", context_ar: "", context_en: "",
  source_name: "", source_url: "", options: "",
});

const sameOptions = (a: AnswerOption[] | null, b: AnswerOption[] | null | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function AdminWorldDrafts({ t, lang, isRtl, typeLabel }: Props) {
  const a = t.adminFive;
  const [drafts, setDrafts] = useState<WorldDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<"missing" | "failed" | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const fetchingRef = useRef(false);
  const [startToday, setStartToday] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [edit, setEdit] = useState<EditForm | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyCreate);
  const [creating, setCreating] = useState(false);

  const topicLabel = (topic: string | null | undefined) =>
    (topic && (t.today5.topics as Record<string, string>)[topic]) || topic || "—";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await admin.listWorldDrafts("pending", 50);
      const today = utcToday();
      // A draft whose window is over can't be approved any more (the
      // server refuses it) — the next daily run marks it expired.
      setDrafts(rows.filter((d) => !d.valid_until || d.valid_until >= today));
      setLoadError(null);
    } catch (e) {
      setDrafts([]);
      setLoadError(isMissingFunctionError(e) ? "missing" : "failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // ── 🪄 Vorschläge holen ──────────────────────────────────────
  const fetchNow = async (force: boolean) => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    setFetching(true);
    try {
      const r = await admin.requestWorldDrafts(force);
      if (r.skipped === "cooldown" || r.skipped === "daily_cap") {
        confirmAlert({
          title: a.draftsTitle,
          message: r.skipped === "cooldown" ? a.fetchCooldown : a.fetchDailyCap,
          confirmLabel: a.fetchForceBtn,
          cancelLabel: a.cancelBtn,
          onConfirm: () => { void fetchNow(true); },
        });
      } else if (r.skipped === "no_headlines") {
        showAlert("", a.fetchNoHeadlines);
      } else {
        showAlert("", a.fetchResult(r.created));
      }
      await load();
    } catch (e) {
      const reason = (e as { reason?: string } | null)?.reason;
      showAlert("", reason === "no_api_key" ? a.fetchNoKey : a.fetchFailed);
    } finally {
      fetchingRef.current = false;
      setFetching(false);
    }
  };

  // ── Freigeben / Ablehnen ─────────────────────────────────────
  const approve = (d: WorldDraft, edits: WorldDraftEdits) => {
    const run = async () => {
      setBusyId(d.id);
      try {
        const fields: WorldDraftEdits = { ...edits };
        if (startToday[d.id]) fields.valid_from = utcToday();
        await admin.reviewWorldDraft(d.id, "approve", fields);
        const today = utcToday();
        let from = fields.valid_from ?? d.valid_from ?? addDays(today, 1);
        if (from < today) from = today;
        showAlert("", a.approved(fmtDay(from, lang)));
        setEditingId(null);
        setEdit(null);
      } catch {
        showAlert("", a.reviewFailed);
      } finally {
        setBusyId(null);
        await load();
      }
    };
    // Heikel = war, politics, a named person in a sensitive story: one
    // more deliberate tap, with the question itself in the dialog.
    if (d.sensitivity === "high") {
      confirmAlert({
        title: a.sensitivity.high,
        message: `${edits.text_de ?? d.text_de}\n\n${edits.text_ar ?? d.text_ar}`,
        confirmLabel: a.approveBtn,
        cancelLabel: a.cancelBtn,
        onConfirm: () => { void run(); },
      });
    } else {
      void run();
    }
  };

  const reject = async (d: WorldDraft) => {
    setBusyId(d.id);
    try {
      await admin.reviewWorldDraft(d.id, "reject");
      if (editingId === d.id) { setEditingId(null); setEdit(null); }
    } catch {
      showAlert("", a.reviewFailed);
    } finally {
      setBusyId(null);
      await load();
    }
  };

  const startEdit = (d: WorldDraft) => {
    setEditingId(d.id);
    setEdit({
      text_de: d.text_de, text_ar: d.text_ar, text_en: d.text_en,
      context_de: d.context_de ?? "", context_ar: d.context_ar ?? "", context_en: d.context_en ?? "",
      options: optionsToLines(d.answer_options),
    });
  };

  const saveAndApprove = (d: WorldDraft) => {
    if (!edit) return;
    const parsed = parseOptionLines(edit.options);
    if (parsed === "invalid") { showAlert("", a.optionsInvalid); return; }
    const edits: WorldDraftEdits = {};
    for (const k of TEXT_KEYS) {
      const v = edit[k].trim();
      if (v !== (d[k] ?? "").trim()) edits[k] = v;
    }
    if (!sameOptions(parsed, d.answer_options)) edits.answer_options = parsed;
    approve(d, edits);
  };

  // ── Eigene aktuelle Frage ────────────────────────────────────
  const create = async () => {
    if (creating) return;
    const f = form;
    if ([f.text_de, f.text_ar, f.text_en].some((s) => [...s.trim()].length < 5)) {
      showAlert("", a.createFailed);
      return;
    }
    if (f.source_url.trim() && !HTTPS_URL.test(f.source_url.trim())) {
      showAlert("", a.urlInvalid);
      return;
    }
    const parsed = parseOptionLines(f.options);
    if (parsed === "invalid") { showAlert("", a.optionsInvalid); return; }
    setCreating(true);
    try {
      await admin.createWorldQuestion({
        topic: f.topic,
        text_de: f.text_de.trim(), text_ar: f.text_ar.trim(), text_en: f.text_en.trim(),
        ...(f.context_de.trim() ? { context_de: f.context_de.trim() } : {}),
        ...(f.context_ar.trim() ? { context_ar: f.context_ar.trim() } : {}),
        ...(f.context_en.trim() ? { context_en: f.context_en.trim() } : {}),
        ...(f.source_name.trim() ? { source_name: f.source_name.trim() } : {}),
        ...(f.source_url.trim() ? { source_url: f.source_url.trim() } : {}),
        answer_options: parsed,
      });
      showAlert("", a.created);
      setForm(emptyCreate());
      setCreateOpen(false);
    } catch {
      showAlert("", a.createFailed);
    } finally {
      setCreating(false);
    }
  };

  // ── Render ───────────────────────────────────────────────────
  const sensitivityColor = (s: WorldDraft["sensitivity"]) =>
    s === "low" ? Colors.green : s === "medium" ? Colors.amber : Colors.red;

  const renderOptions = (opts: AnswerOption[] | null) =>
    opts && opts.length > 0 ? (
      <View style={styles.optionList}>
        {opts.map((o, i) => (
          <Text key={i} style={styles.optionLine} numberOfLines={2}>
            {o.emoji ? `${o.emoji} ` : ""}{o.de} · {o.ar} · {o.en}
          </Text>
        ))}
      </View>
    ) : (
      <Text style={[styles.muted, isRtl && styles.rtl]}>{a.noOptions}</Text>
    );

  const input = (value: string, onChange: (v: string) => void, placeholder: string, opts: { rtl?: boolean; multiline?: boolean; url?: boolean } = {}) => (
    <TextInput
      style={[styles.input, opts.multiline && styles.inputMulti, opts.rtl && styles.rtl]}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={Colors.muted}
      multiline={opts.multiline}
      autoCapitalize={opts.url ? "none" : "sentences"}
      autoCorrect={!opts.url}
      keyboardType={opts.url ? "url" : "default"}
    />
  );

  const renderDraft = (d: WorldDraft) => {
    const busy = busyId === d.id;
    const ef = editingId === d.id ? edit : null;
    const src = sourceFor({ news_source_name: d.source_name, news_source_url: d.source_url });
    const color = sensitivityColor(d.sensitivity);
    const today = startToday[d.id] === true;
    return (
      <View key={d.id} style={styles.draft}>
        <View style={[styles.tagRow, flexRow(isRtl)]}>
          <View style={styles.topicTag}><Text style={styles.topicTagTxt}>{topicLabel(d.topic)}</Text></View>
          <View style={styles.typeTag}><Text style={styles.typeTagTxt}>{typeLabel(d.question_type)}</Text></View>
          <View style={[styles.sensTag, { borderColor: color, backgroundColor: color + "22" }]}>
            <Text style={[styles.sensTagTxt, { color }]}>{a.sensitivity[d.sensitivity] ?? d.sensitivity}</Text>
          </View>
        </View>

        {ef ? (
          <View style={styles.editStack}>
            {input(ef.text_de, (v) => setEdit({ ...ef, text_de: v }), a.fieldQuestion("DE"), { multiline: true })}
            {input(ef.text_ar, (v) => setEdit({ ...ef, text_ar: v }), a.fieldQuestion("AR"), { multiline: true, rtl: true })}
            {input(ef.text_en, (v) => setEdit({ ...ef, text_en: v }), a.fieldQuestion("EN"), { multiline: true })}
            {input(ef.context_de, (v) => setEdit({ ...ef, context_de: v }), a.fieldContext("DE"), { multiline: true })}
            {input(ef.context_ar, (v) => setEdit({ ...ef, context_ar: v }), a.fieldContext("AR"), { multiline: true, rtl: true })}
            {input(ef.context_en, (v) => setEdit({ ...ef, context_en: v }), a.fieldContext("EN"), { multiline: true })}
            <Text style={[styles.fieldLabel, isRtl && styles.rtl]}>{a.fieldOptions}</Text>
            {input(ef.options, (v) => setEdit({ ...ef, options: v }), "👍 Ja | إي | Yes", { multiline: true })}
          </View>
        ) : (
          <>
            <View style={styles.langStack}>
              <Text style={styles.qText}>🇩🇪 {d.text_de}</Text>
              <Text style={[styles.qText, styles.rtl]}>🇸🇦 {d.text_ar}</Text>
              <Text style={styles.qText}>🇬🇧 {d.text_en}</Text>
            </View>
            {(d.context_de || d.context_ar || d.context_en) && (
              <View style={styles.block}>
                <Text style={[styles.blockLabel, isRtl && styles.rtl]}>{a.context}</Text>
                {!!d.context_de && <Text style={styles.small}>{d.context_de}</Text>}
                {!!d.context_ar && <Text style={[styles.small, styles.rtl]}>{d.context_ar}</Text>}
                {!!d.context_en && <Text style={styles.small}>{d.context_en}</Text>}
              </View>
            )}
            <View style={styles.block}>
              <Text style={[styles.blockLabel, isRtl && styles.rtl]}>{a.options}</Text>
              {renderOptions(d.answer_options)}
            </View>
          </>
        )}

        {(!!d.headline || !!src) && (
          <View style={styles.block}>
            <Text style={[styles.blockLabel, isRtl && styles.rtl]}>{a.headline}</Text>
            {!!d.headline && <Text style={styles.small}>{d.headline}</Text>}
            {src && (
              <Text
                style={styles.link}
                onPress={() => { Linking.openURL(src.url).catch(() => {}); }}
                accessibilityRole="link"
              >
                {t.today5.sourceLabel(src.name)} ↗
              </Text>
            )}
          </View>
        )}
        {!!d.rationale && (
          <View style={styles.block}>
            <Text style={[styles.blockLabel, isRtl && styles.rtl]}>{a.why}</Text>
            <Text style={[styles.small, isRtl && styles.rtl]}>{d.rationale}</Text>
          </View>
        )}

        <View style={[styles.windowRow, flexRow(isRtl)]}>
          <Text style={[styles.muted, isRtl && styles.rtl]}>
            {a.window(fmtDay(today ? utcToday() : d.valid_from, lang), fmtDay(d.valid_until, lang))}
          </Text>
          <TouchableOpacity
            style={[styles.toggle, flexRow(isRtl)]}
            onPress={() => setStartToday((m) => ({ ...m, [d.id]: !today }))}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: today }}
            activeOpacity={0.8}
          >
            <View style={[styles.checkbox, today && styles.checkboxOn]}>
              {today && <Text style={styles.checkboxTick}>✓</Text>}
            </View>
            <Text style={styles.toggleTxt}>{a.startToday}</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.actions, flexRow(isRtl)]}>
          {busy ? (
            <ActivityIndicator size="small" color={Colors.accent} />
          ) : ef ? (
            <>
              <TouchableOpacity style={styles.approveBtn} onPress={() => saveAndApprove(d)} activeOpacity={0.85}>
                <Text style={styles.approveTxt}>{a.saveApproveBtn}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.neutralBtn} onPress={() => { setEditingId(null); setEdit(null); }} activeOpacity={0.85}>
                <Text style={styles.neutralTxt}>{a.cancelBtn}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <TouchableOpacity style={styles.approveBtn} onPress={() => approve(d, {})} activeOpacity={0.85}>
                <Text style={styles.approveTxt}>{a.approveBtn}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.neutralBtn} onPress={() => startEdit(d)} activeOpacity={0.85}>
                <Text style={styles.neutralTxt}>{a.editBtn}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.dangerBtn} onPress={() => reject(d)} activeOpacity={0.85}>
                <Text style={styles.dangerTxt}>{a.rejectBtn}</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.wrap}>
      <View style={[styles.headRow, flexRow(isRtl)]}>
        <Text style={[styles.title, isRtl && styles.rtl]}>{a.draftsTitle}</Text>
        {!loading && drafts.length > 0 && (
          <View style={styles.countPill}><Text style={styles.countTxt}>{a.draftsCount(drafts.length)}</Text></View>
        )}
      </View>
      <Text style={[styles.muted, isRtl && styles.rtl]}>{a.draftsIntro}</Text>

      <TouchableOpacity
        style={[styles.fetchBtn, fetching && styles.fetchBtnBusy, flexRow(isRtl)]}
        onPress={() => { void fetchNow(false); }}
        disabled={fetching || loadError === "missing"}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityState={{ busy: fetching }}
      >
        {fetching && <ActivityIndicator size="small" color={TextOnGold} />}
        <Text style={styles.fetchTxt}>{fetching ? a.fetching : a.fetchBtn}</Text>
      </TouchableOpacity>

      {loading ? (
        <ActivityIndicator size="small" color={Colors.accent} />
      ) : loadError ? (
        <Text style={[styles.muted, isRtl && styles.rtl]}>{loadError === "missing" ? a.notInstalled : a.loadFailed}</Text>
      ) : drafts.length === 0 ? (
        <Text style={[styles.muted, isRtl && styles.rtl]}>{a.draftsEmpty}</Text>
      ) : (
        drafts.map(renderDraft)
      )}

      <View style={styles.divider} />

      <TouchableOpacity
        onPress={() => setCreateOpen((v) => !v)}
        style={[styles.createHead, flexRow(isRtl)]}
        accessibilityRole="button"
        accessibilityState={{ expanded: createOpen }}
        activeOpacity={0.8}
      >
        <Text style={[styles.title, isRtl && styles.rtl]}>{a.createTitle}</Text>
        <Text style={styles.chevron}>{createOpen ? "▲" : "▼"}</Text>
      </TouchableOpacity>
      {createOpen && (
        <View style={styles.editStack}>
          <Text style={[styles.muted, isRtl && styles.rtl]}>{a.createHint}</Text>
          <Text style={[styles.fieldLabel, isRtl && styles.rtl]}>{a.fieldTopic}</Text>
          <View style={[styles.chipRow, flexRow(isRtl)]}>
            {ALL_TOPICS.map((topic) => {
              const on = form.topic === topic;
              return (
                <TouchableOpacity
                  key={topic}
                  style={[styles.chip, on && styles.chipOn]}
                  onPress={() => setForm({ ...form, topic })}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.chipTxt, on && styles.chipTxtOn]}>{topicLabel(topic)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {input(form.text_de, (v) => setForm({ ...form, text_de: v }), a.fieldQuestion("DE"), { multiline: true })}
          {input(form.text_ar, (v) => setForm({ ...form, text_ar: v }), a.fieldQuestion("AR"), { multiline: true, rtl: true })}
          {input(form.text_en, (v) => setForm({ ...form, text_en: v }), a.fieldQuestion("EN"), { multiline: true })}
          {input(form.context_de, (v) => setForm({ ...form, context_de: v }), a.fieldContext("DE"), { multiline: true })}
          {input(form.context_ar, (v) => setForm({ ...form, context_ar: v }), a.fieldContext("AR"), { multiline: true, rtl: true })}
          {input(form.context_en, (v) => setForm({ ...form, context_en: v }), a.fieldContext("EN"), { multiline: true })}
          {input(form.source_name, (v) => setForm({ ...form, source_name: v }), a.fieldSource)}
          {input(form.source_url, (v) => setForm({ ...form, source_url: v }), a.fieldSourceUrl, { url: true })}
          <Text style={[styles.fieldLabel, isRtl && styles.rtl]}>{a.fieldOptions}</Text>
          {input(form.options, (v) => setForm({ ...form, options: v }), "👍 Ja | إي | Yes\n👎 Nein | لا | No", { multiline: true })}
          <TouchableOpacity style={styles.approveBtn} onPress={create} disabled={creating} activeOpacity={0.85}>
            {creating ? <ActivityIndicator size="small" color={TextOnGold} /> : <Text style={styles.approveTxt}>{a.createBtn}</Text>}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, gap: Spacing.sm, marginTop: Spacing.lg,
  },
  headRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  title: { ...Typography.body, fontWeight: "800", color: Colors.text, flexShrink: 1 },
  countPill: { backgroundColor: Colors.goldDim, borderColor: Colors.gold, borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: 10, paddingVertical: 2 },
  countTxt: { ...Typography.caption, color: Colors.gold, fontWeight: "800" },
  muted: { ...Typography.caption, color: Colors.muted },
  small: { ...Typography.caption, color: Colors.sub },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  divider: { height: 1, backgroundColor: Colors.border, marginVertical: Spacing.xs },

  fetchBtn: {
    backgroundColor: Colors.gold, borderRadius: BorderRadius.md, minHeight: 44, paddingHorizontal: Spacing.md,
    alignItems: "center", justifyContent: "center", gap: Spacing.sm,
  },
  fetchBtnBusy: { backgroundColor: Colors.goldPressed },
  fetchTxt: { ...Typography.button, color: TextOnGold, fontWeight: "800", flexShrink: 1, textAlign: "center" },

  draft: {
    backgroundColor: Colors.well, borderRadius: BorderRadius.md, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, gap: Spacing.sm,
  },
  tagRow: { flexWrap: "wrap", gap: 6 },
  topicTag: { backgroundColor: Colors.accentDim, borderColor: Colors.accent, borderWidth: 1, borderRadius: BorderRadius.sm, paddingHorizontal: 8, paddingVertical: 2 },
  topicTagTxt: { ...Typography.label, color: Colors.text, fontWeight: "800" },
  typeTag: { borderColor: Colors.border, borderWidth: 1, borderRadius: BorderRadius.sm, paddingHorizontal: 8, paddingVertical: 2 },
  typeTagTxt: { ...Typography.label, color: Colors.sub, fontWeight: "700" },
  sensTag: { borderWidth: 1, borderRadius: BorderRadius.sm, paddingHorizontal: 8, paddingVertical: 2 },
  sensTagTxt: { ...Typography.label, fontWeight: "800" },

  langStack: { gap: 6 },
  qText: { ...Typography.body, color: Colors.text, fontWeight: "700" },
  block: { gap: 2 },
  blockLabel: { ...Typography.label, color: Colors.accent, fontWeight: "800", textTransform: "uppercase", letterSpacing: 1 },
  optionList: { gap: 2 },
  optionLine: { ...Typography.caption, color: Colors.text, fontWeight: "600" },
  link: { ...Typography.caption, color: Colors.teal, fontWeight: "800" },

  windowRow: { alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: Spacing.sm },
  toggle: { alignItems: "center", gap: 6, minHeight: 36 },
  checkbox: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: Colors.muted, alignItems: "center", justifyContent: "center" },
  checkboxOn: { backgroundColor: Colors.gold, borderColor: Colors.gold },
  checkboxTick: { color: TextOnGold, fontWeight: "900", fontSize: 13, lineHeight: 16 },
  toggleTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },

  actions: { flexWrap: "wrap", gap: Spacing.sm, alignItems: "center" },
  approveBtn: { backgroundColor: Colors.gold, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.md, minHeight: 40, justifyContent: "center", alignItems: "center" },
  approveTxt: { ...Typography.caption, color: TextOnGold, fontWeight: "900" },
  neutralBtn: { borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.md, minHeight: 40, justifyContent: "center" },
  neutralTxt: { ...Typography.caption, color: Colors.text, fontWeight: "800" },
  dangerBtn: { borderWidth: 1, borderColor: Colors.red, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.md, minHeight: 40, justifyContent: "center" },
  dangerTxt: { ...Typography.caption, color: Colors.red, fontWeight: "800" },

  editStack: { gap: Spacing.sm },
  fieldLabel: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  input: {
    borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm, color: Colors.text, backgroundColor: Colors.bg, minHeight: 44,
  },
  inputMulti: { minHeight: 64, textAlignVertical: "top" },

  createHead: { alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  chevron: { color: Colors.muted, fontSize: 12 },
  chipRow: { flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.full, paddingHorizontal: 12, minHeight: 34, justifyContent: "center" },
  chipOn: { backgroundColor: Colors.gold, borderColor: Colors.gold },
  chipTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  chipTxtOn: { color: TextOnGold, fontWeight: "900" },
});
