// supabase/functions/world-drafts/run.ts
// The work behind the KI-Vorschläge: fresh headlines -> Claude writes
// question drafts (DE / Gulf AR / EN, context, options, sensitivity) ->
// checked -> stored as 'pending' in world_question_drafts -> admins get a
// push. Nothing goes live here: a draft becomes a Heute card only after an
// admin approves it (admin_review_world_draft, supabase/sql/daily_five.sql).
//
// Separate from index.ts so it can be tested without starting a server.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { claudeApiKey, claudeJson, ClaudeError } from "../_shared/claude.ts";
import {
  feedsFromEnv, fetchFeeds, normalizeTitle, selectHeadlines, sha256Hex, utcDay, type Headline, type Lane,
} from "../_shared/news.ts";
import { buildUserPrompt, DRAFTS_SCHEMA, SYSTEM_PROMPT, validateDrafts, type DraftCounts } from "../_shared/worldPrompt.ts";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

export interface RunOptions {
  trigger: "cron" | "admin";
  // Admin "Trotzdem neu holen": skips the cooldown and the daily cap.
  force: boolean;
  now?: Date;
}

export interface RunSummary {
  ok: boolean;
  trigger: "cron" | "admin";
  skipped?: "cooldown" | "daily_cap" | "no_headlines";
  error?: "no_api_key" | "model_failed" | "db_failed";
  detail?: string;
  feeds: number;
  failed_feeds: string[];
  headlines: number;
  created: number;
  rejected: { index: number; reason: string }[];
}

// How many drafts per card per run. WORLD_DRAFTS_PER_CARD="3,2,2".
export function countsFromEnv(raw: string | undefined | null): DraftCounts {
  const parts = (raw ?? "").split(",").map((s) => Number(s.trim()));
  const pick = (i: number, d: number) => (Number.isInteger(parts[i]) && parts[i] >= 0 && parts[i] <= 6 ? parts[i] : d);
  return { 1: pick(0, 3), 2: pick(1, 2), 3: pick(2, 2) };
}

const COOLDOWN_MINUTES = 20;
const DAILY_CAP = 30;
const WINDOW_DAYS = 3; // a draft can go live tomorrow and the two days after

export async function runWorldDrafts(
  supabase: SupabaseClient,
  opts: RunOptions,
  deps: { fetch: typeof fetch } = { fetch },
): Promise<RunSummary> {
  const now = opts.now ?? new Date();
  const summary: RunSummary = {
    ok: false, trigger: opts.trigger, feeds: 0, failed_feeds: [], headlines: 0, created: 0, rejected: [],
  };
  if (!claudeApiKey()) return { ...summary, error: "no_api_key" };

  // 1. Spend guards.
  if (!opts.force) {
    const since = new Date(now.getTime() - COOLDOWN_MINUTES * 60_000).toISOString();
    const { count: recent } = await supabase.from("world_question_drafts")
      .select("id", { count: "exact", head: true }).gte("created_at", since);
    if ((recent ?? 0) > 0) return { ...summary, ok: true, skipped: "cooldown" };
    const dayStart = `${utcDay(now)}T00:00:00Z`;
    const { count: today } = await supabase.from("world_question_drafts")
      .select("id", { count: "exact", head: true }).gte("created_at", dayStart);
    if ((today ?? 0) >= DAILY_CAP) return { ...summary, ok: true, skipped: "daily_cap" };
  }

  // 2. What was already drafted or asked (14 days) — no repeats.
  const twoWeeksAgo = new Date(now.getTime() - 14 * 86_400_000).toISOString();
  const { data: recentDrafts, error: recentErr } = await supabase.from("world_question_drafts")
    .select("content_key, headline, text_en").gte("created_at", twoWeeksAgo).limit(400);
  if (recentErr) return { ...summary, error: "db_failed", detail: recentErr.message };
  const usedKeys = new Set((recentDrafts ?? []).map((d: { content_key: string }) => d.content_key));
  const usedTitles = new Set((recentDrafts ?? []).map((d: { headline: string | null }) => normalizeTitle(d.headline ?? "")).filter(Boolean));
  const recentQuestions = (recentDrafts ?? []).map((d: { text_en: string }) => d.text_en).filter(Boolean);

  // 3. Headlines.
  const feeds = feedsFromEnv(Deno.env.get("NEWS_FEEDS"));
  summary.feeds = feeds.length;
  const { headlines: all, failed } = await fetchFeeds(feeds, deps.fetch);
  summary.failed_feeds = failed;
  let selected: Headline[] = selectHeadlines(all, {
    now, maxAgeHours: 36, perFeed: 8, perLane: { 1: 24, 2: 14, 3: 12 },
    usedLinks: new Set(), usedTitles,
  });
  const keyed = await Promise.all(selected.map(async (h) => ({ h, key: `news:${await sha256Hex(h.link)}` })));
  selected = keyed.filter((k) => !usedKeys.has(k.key)).map((k) => k.h);
  summary.headlines = selected.length;

  const wanted = countsFromEnv(Deno.env.get("WORLD_DRAFTS_PER_CARD"));
  const available = (lane: Lane) => selected.filter((h) => h.lane === lane).length;
  const counts: DraftCounts = {
    1: Math.min(wanted[1], available(1)),
    2: Math.min(wanted[2], available(2)),
    3: Math.min(wanted[3], available(3)),
  };
  if (counts[1] + counts[2] + counts[3] === 0) return { ...summary, ok: true, skipped: "no_headlines" };

  // 4. The model.
  // deno-lint-ignore no-explicit-any
  let raw: any;
  let model = Deno.env.get("WORLD_DRAFTS_MODEL") ?? "claude-sonnet-5-5";
  try {
    const res = await claudeJson({
      model,
      system: SYSTEM_PROMPT,
      user: buildUserPrompt(selected, counts, recentQuestions),
      schema: DRAFTS_SCHEMA as unknown as Record<string, unknown>,
      maxTokens: 12000,
      // No extended thinking: the editorial rules are all in the prompt,
      // and the run has to end well inside the Edge Function time limit
      // (150 s on the free plan) — an admin tapping "Vorschläge holen"
      // waits for it. Worst case 2 x 100 s, then the run just reports
      // model_failed and creates nothing.
      thinking: { type: "disabled" },
      timeoutMs: 100_000,
      attempts: 2,
    }, deps.fetch);
    raw = res.data;
    model = res.model;
  } catch (err) {
    const detail = err instanceof ClaudeError ? err.message : String(err);
    return { ...summary, error: "model_failed", detail };
  }

  // 5. Check + store.
  const { drafts, rejected } = validateDrafts(raw, selected);
  summary.rejected = rejected;
  const validFrom = utcDay(now, 1);
  const validUntil = utcDay(now, WINDOW_DAYS);
  const rows = await Promise.all(drafts.map(async (d) => ({
    status: "pending",
    topic: d.topic,
    question_type: d.question_type,
    text_de: d.text_de, text_ar: d.text_ar, text_en: d.text_en,
    context_de: d.context_de, context_ar: d.context_ar, context_en: d.context_en,
    answer_options: d.answer_options,
    source_name: d.headline.source.slice(0, 80),
    source_url: d.headline.link,
    source_published_at: d.headline.publishedAt,
    headline: d.headline.title,
    sensitivity: d.sensitivity,
    rationale: d.rationale,
    model,
    valid_from: validFrom,
    valid_until: validUntil,
    content_key: `news:${await sha256Hex(d.headline.link)}`,
  })));
  if (rows.length > 0) {
    const { data: inserted, error: insErr } = await supabase.from("world_question_drafts")
      .upsert(rows, { onConflict: "content_key", ignoreDuplicates: true })
      .select("id");
    if (insErr) return { ...summary, error: "db_failed", detail: insErr.message };
    summary.created = (inserted ?? []).length;
  }

  // 6. Tell the admins (best effort — the panel shows the count anyway).
  if (summary.created > 0) {
    try {
      await notifyAdmins(supabase, summary.created, deps.fetch);
    } catch (err) {
      console.error("[world-drafts] admin push failed:", err);
    }
  }
  summary.ok = true;
  return summary;
}

async function notifyAdmins(supabase: SupabaseClient, created: number, fetchImpl: typeof fetch): Promise<void> {
  const { data: admins } = await supabase.from("admin_flags").select("user_id").eq("is_admin", true);
  const ids = (admins ?? []).map((a: { user_id: string }) => a.user_id);
  if (ids.length === 0) return;
  const { data: tokens } = await supabase.from("push_tokens").select("expo_push_token").in("user_id", ids);
  const messages = (tokens ?? []).map((t: { expo_push_token: string }) => ({
    to: t.expo_push_token,
    sound: "default",
    title: "efred",
    body: created === 1
      ? "🌍 1 neue Weltfrage wartet auf deine Freigabe"
      : `🌍 ${created} neue Weltfragen warten auf deine Freigabe`,
    data: { type: "world_drafts" },
  }));
  if (messages.length === 0) return;
  const res = await fetchImpl(EXPO_PUSH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(messages),
  });
  if (!res.ok) console.error("[world-drafts] Expo push API responded", res.status);
}
