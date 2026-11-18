// supabase/functions/stage-answer/handler.ts
// Viewer answers for the Creator-Bühne (efred.app/stage/<CODE>).
// POST { code, name, text, device_key } — no account needed. A signed-in
// viewer may send their JWT; then the entry is linked to their account.
// -> { ok: true } | { error }
//
// Order of checks:
//   1. shape and length (cheap, no database)
//   2. per-IP and per-device limits (check_and_increment_rate_limit;
//      fails CLOSED). The IP is hashed with a server-side salt into a
//      UUID-shaped key; the IP itself is never stored.
//   3. stage_submit_entry (SQL): stage open, word filter, per-device and
//      per-stage caps, duplicates. Entries start as "pending" — nothing a
//      viewer sends is visible to anyone but the host until the host
//      shows it.
// Deployed with --no-verify-jwt (viewers have no account); the anon key is
// still sent by the web app as apikey.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

// deno-lint-ignore no-explicit-any
type Db = any;

export interface StageDeps {
  db: Db; // service role
  salt: string; // STAGE_IP_SALT secret, or a fallback derived from the project
  report?: (err: unknown, extra: Record<string, unknown>) => void;
}

export const CODE_RE = /^[A-Z0-9]{6}$/;
export const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const LIMITS = {
  ipPerMinute: 12, // a household or a café shares one IP
  devicePerMinute: 4,
};

// deno-lint-ignore no-explicit-any
export function parseStageBody(b: any): { code: string; name: string; text: string; deviceKey: string } | null {
  const code = typeof b?.code === "string" ? b.code.trim().toUpperCase() : "";
  const name = typeof b?.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
  const text = typeof b?.text === "string" ? b.text.trim() : "";
  const deviceKey = typeof b?.device_key === "string" ? b.device_key.trim() : "";
  if (!CODE_RE.test(code) || !DEVICE_RE.test(deviceKey)) return null;
  if ([...name].length < 1 || [...name].length > 24) return null;
  if ([...text].length < 1 || [...text].length > 200) return null;
  return { code, name, text, deviceKey };
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for") ?? "";
  return fwd.split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "unknown";
}

// SHA-256(salt + value) shaped as a UUID, so it fits the uuid key of
// request_counts. Not reversible to the IP without the salt.
export async function hashedKey(salt: string, value: string): Promise<string> {
  const buf = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}|${value}`)));
  const h = [...buf.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

const RESULT_STATUS: Record<string, number> = {
  ok: 200, not_found: 404, closed: 409, disallowed: 422, full: 429, duplicate: 409,
};

export async function handleStageAnswer(req: Request, deps: StageDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body: unknown = null;
  try { body = await req.json(); } catch { body = null; }
  const p = parseStageBody(body);
  if (!p) return json({ error: "bad_request" }, 400);

  try {
    for (const [key, action, max] of [
      [await hashedKey(deps.salt, `ip:${clientIp(req)}`), "stage_answer_ip", LIMITS.ipPerMinute],
      [await hashedKey(deps.salt, `dev:${p.deviceKey}`), "stage_answer_device", LIMITS.devicePerMinute],
    ] as const) {
      const { data, error } = await deps.db.rpc("check_and_increment_rate_limit", {
        p_user_id: key, p_action: action, p_max: max, p_window_seconds: 60,
      });
      if (error) return json({ error: "rate_limit_unavailable" }, 503);
      if (data !== true) return json({ error: "rate_limited" }, 429);
    }

    // Optional: a signed-in viewer. A bad or missing token is simply a guest.
    let userId: string | null = null;
    const jwt = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (jwt && jwt.split(".").length === 3) {
      const { data } = await deps.db.auth.getUser(jwt).catch(() => ({ data: null }));
      userId = data?.user?.id ?? null;
    }

    const { data: result, error } = await deps.db.rpc("stage_submit_entry", {
      p_code: p.code, p_name: p.name, p_text: p.text, p_device_key: await hashedKey(deps.salt, `dev:${p.deviceKey}`), p_user: userId,
    });
    if (error) return json({ error: "not_set_up" }, 503);
    const r = typeof result === "string" ? result : "failed";
    if (r === "ok") return json({ ok: true });
    return json({ error: r }, RESULT_STATUS[r] ?? 500);
  } catch (err) {
    deps.report?.(err, { fn: "stage-answer" });
    return json({ error: "failed" }, 500);
  }
}
