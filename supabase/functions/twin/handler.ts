// supabase/functions/twin/handler.ts
// The KI-Zwilling's three AI actions, behind the checks that decide
// whether any data may go to the model at all:
//   1. a signed-in player (JWT) — always about their own data, never an id
//      from the request
//   2. the twin switched on for them (app_settings, twin_enabled_for)
//   3. their active consent (ai_consents)
//   4. a per-day limit (check_and_increment_rate_limit; fails CLOSED —
//      no limit check, no model call)
// Actions (POST JSON):
//   { action: "build" }                     -> portrait + how the twin thinks
//   { action: "ask", message }              -> the twin answers like the player
//   { action: "predict", question_id }      -> the twin's guess on a card with options
// Consent, revoking and deleting live in SQL (set_twin_consent), so they
// work even without this function. Errors are reported without user id
// and without any text the player wrote.
// Separate from index.ts so it can be tested without a server (twin_test.ts).
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { claudeApiKey, claudeJson, ClaudeError } from "../_shared/claude.ts";
import {
  buildPersonaPrompt, cleanMessage, formatAnswers, LIMITS, MIN_ANSWERS, parseOptions, PERSONA_SCHEMA, PERSONA_SYSTEM,
  PREDICT_SCHEMA, predictSystem, predictUser, REPLY_SCHEMA, toHistory, twinChatSystem, UUID_RE, validatePersona,
  validatePrediction, validateReply, type AiAnswer, type TwinAction,
} from "./logic.ts";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

export interface TwinDeps {
  db: SupabaseClient; // service role
  fetch: typeof fetch;
  report?: (err: unknown, extra: Record<string, unknown>) => void;
  now?: () => Date;
}

const models = () => ({
  build: Deno.env.get("TWIN_BUILD_MODEL") ?? "claude-sonnet-5-5",
  chat: Deno.env.get("TWIN_CHAT_MODEL") ?? "claude-haiku-5-5",
  predict: Deno.env.get("TWIN_PREDICT_MODEL") ?? "claude-haiku-5-5",
});
const NO_THINKING = { type: "disabled" };

export async function handleTwin(req: Request, deps: TwinDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const jwt = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!jwt) return json({ error: "unauthorized" }, 401);
  const { data: auth } = await deps.db.auth.getUser(jwt);
  const uid = auth?.user?.id;
  if (!uid) return json({ error: "unauthorized" }, 401);

  // deno-lint-ignore no-explicit-any
  let body: any = null;
  try { body = await req.json(); } catch { body = null; }
  const action = body?.action as TwinAction;
  if (!["build", "ask", "predict"].includes(action)) return json({ error: "bad_request" }, 400);

  const { data: enabled, error: enabledErr } = await deps.db.rpc("twin_enabled_for", { p_user: uid });
  if (enabledErr) return json({ error: "not_set_up" }, 503);
  if (enabled !== true) return json({ error: "disabled" }, 403);
  const { data: consent } = await deps.db.from("ai_consents").select("user_id")
    .eq("user_id", uid).eq("purpose", "twin").is("revoked_at", null).maybeSingle();
  if (!consent) return json({ error: "no_consent" }, 403);
  if (!claudeApiKey()) return json({ error: "no_api_key" }, 503);

  try {
    if (action === "build") return await build(uid, deps);
    if (action === "ask") return await ask(uid, body, deps);
    return await predict(uid, body, deps);
  } catch (err) {
    if (err instanceof ClaudeError) {
      // Only the status goes to Sentry — an API error text could quote input.
      deps.report?.(new Error(`twin: claude ${err.status || "network"}`), { action, status: err.status });
      return json({ error: "model_failed" }, 502);
    }
    deps.report?.(err, { action });
    return json({ error: "failed" }, 500);
  }
}

async function limit(uid: string, action: TwinAction, deps: TwinDeps): Promise<Response | null> {
  const l = LIMITS[action];
  const { data, error } = await deps.db.rpc("check_and_increment_rate_limit", {
    p_user_id: uid, p_action: `twin_${action}`, p_max: l.max, p_window_seconds: l.windowSeconds,
  });
  if (error) return json({ error: "rate_limit_unavailable" }, 503);
  if (data !== true) return json({ error: "rate_limited" }, 429);
  return null;
}

async function answersFor(uid: string, deps: TwinDeps, o: { limit: number; exclude?: string; beforeToday: boolean }): Promise<AiAnswer[]> {
  const { data, error } = await deps.db.rpc("twin_answers_for_ai", {
    p_user: uid, p_limit: o.limit, p_exclude_question: o.exclude ?? null, p_before_today: o.beforeToday,
  });
  if (error) throw new Error(`twin_answers_for_ai failed: ${error.code ?? ""}`);
  return (data ?? []) as AiAnswer[];
}

async function personaPrompt(uid: string, deps: TwinDeps): Promise<string | null> {
  const { data } = await deps.db.from("user_personas").select("twin_prompt").eq("user_id", uid).maybeSingle();
  return typeof data?.twin_prompt === "string" ? data.twin_prompt : null;
}

async function build(uid: string, deps: TwinDeps): Promise<Response> {
  const rows = await answersFor(uid, deps, { limit: 300, beforeToday: true });
  if (rows.length < MIN_ANSWERS) return json({ error: "not_enough_answers", have: rows.length, need: MIN_ANSWERS }, 409);
  const limited = await limit(uid, "build", deps);
  if (limited) return limited;

  const { text, used } = formatAnswers(rows, 40_000);
  const res = await claudeJson({
    model: models().build, system: PERSONA_SYSTEM, user: buildPersonaPrompt(text, used), schema: PERSONA_SCHEMA as unknown as Record<string, unknown>,
    maxTokens: 3000, thinking: NO_THINKING, timeoutMs: 90_000, attempts: 2,
  }, deps.fetch);
  const v = validatePersona(res.data);
  if ("error" in v) {
    deps.report?.(new Error("twin portrait rejected"), { action: "build", reason: v.error });
    return json({ error: "model_failed" }, 502);
  }
  const { data: saved, error } = await deps.db.rpc("twin_save_persona", {
    p_user: uid, p_portrait: v.portrait, p_twin_prompt: v.twinPrompt, p_answers_used: used, p_model: res.model,
  });
  if (error) throw new Error(`twin_save_persona failed: ${error.code ?? ""}`);
  if (saved !== true) return json({ error: "no_consent" }, 403); // revoked while the model was writing
  return json({ ok: true, portrait: v.portrait, twin_prompt: v.twinPrompt, answers_used: used });
}

// deno-lint-ignore no-explicit-any
async function ask(uid: string, body: any, deps: TwinDeps): Promise<Response> {
  const message = cleanMessage(body?.message);
  if (!message) return json({ error: "bad_request" }, 400);
  const twinPrompt = await personaPrompt(uid, deps);
  if (!twinPrompt) return json({ error: "no_persona" }, 409);
  const limited = await limit(uid, "ask", deps);
  if (limited) return limited;

  const { data: past } = await deps.db.from("twin_messages").select("role, content")
    .eq("user_id", uid).order("created_at", { ascending: false }).limit(12);
  const history = toHistory(((past ?? []) as { role: string; content: string }[]).slice().reverse());
  const rows = await answersFor(uid, deps, { limit: 60, beforeToday: false });
  const { text } = formatAnswers(rows, 12_000);
  const res = await claudeJson({
    model: models().chat, system: twinChatSystem(twinPrompt, text), user: message, history,
    schema: REPLY_SCHEMA as unknown as Record<string, unknown>, maxTokens: 600, thinking: NO_THINKING, timeoutMs: 30_000, attempts: 2,
  }, deps.fetch);
  const reply = validateReply(res.data);
  if (!reply) return json({ error: "model_failed" }, 502);
  const { data: saved, error } = await deps.db.rpc("twin_add_messages", { p_user: uid, p_user_text: message, p_twin_text: reply });
  if (error) throw new Error(`twin_add_messages failed: ${error.code ?? ""}`);
  if (saved !== true) return json({ error: "no_consent" }, 403);
  return json({ ok: true, reply });
}

// deno-lint-ignore no-explicit-any
async function predict(uid: string, body: any, deps: TwinDeps): Promise<Response> {
  const qid = typeof body?.question_id === "string" && UUID_RE.test(body.question_id) ? body.question_id : null;
  if (!qid) return json({ error: "bad_request" }, 400);
  const { data: q } = await deps.db.from("questions").select("id, text_de, text_en, answer_options").eq("id", qid).maybeSingle();
  const options = parseOptions(q?.answer_options);
  if (!q || !options) return json({ error: "bad_request" }, 400);

  // One guess per card — asking again shows the same one (no model call).
  const { data: existing } = await deps.db.from("twin_predictions").select("predicted_choice, reason, actual_choice")
    .eq("user_id", uid).eq("question_id", qid).maybeSingle();
  if (existing) {
    return json({ ok: true, choice: existing.predicted_choice, reason: existing.reason, actual: existing.actual_choice, existing: true });
  }
  const twinPrompt = await personaPrompt(uid, deps);
  if (!twinPrompt) return json({ error: "no_persona" }, 409);
  const limited = await limit(uid, "predict", deps);
  if (limited) return limited;

  // Everything the player wrote except the answer to this very card.
  const rows = await answersFor(uid, deps, { limit: 80, exclude: qid, beforeToday: false });
  const { text } = formatAnswers(rows, 10_000);
  const res = await claudeJson({
    model: models().predict, system: predictSystem(twinPrompt, text), user: predictUser(q.text_en || q.text_de, options),
    schema: PREDICT_SCHEMA as unknown as Record<string, unknown>, maxTokens: 400, thinking: NO_THINKING, timeoutMs: 20_000, attempts: 2,
  }, deps.fetch);
  const p = validatePrediction(res.data, options.length);
  if (!p) return json({ error: "model_failed" }, 502);
  const today = (deps.now?.() ?? new Date()).toISOString().slice(0, 10);
  const { data: saved, error } = await deps.db.rpc("twin_save_prediction", {
    p_user: uid, p_question: qid, p_daily_date: today, p_choice: p.choice, p_reason: p.reason,
  });
  if (error) throw new Error(`twin_save_prediction failed: ${error.code ?? ""}`);
  const row = Array.isArray(saved) ? saved[0] : saved;
  if (!row) return json({ error: "no_consent" }, 403);
  return json({ ok: true, choice: row.predicted_choice, reason: row.reason, actual: row.actual_choice });
}
