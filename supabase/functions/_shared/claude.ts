// supabase/functions/_shared/claude.ts
// Minimal Claude Messages API client for Edge Functions — plain fetch, no
// SDK. Used by world-drafts (KI-Vorschläge aus Schlagzeilen) and twin
// (Charakter + KI-Zwilling).
//
// Secret: CLAUDE_API_KEY (the name generate-questions/moderate-answer
// already use; ANTHROPIC_API_KEY is accepted too). Set it with
//   npx supabase secrets set CLAUDE_API_KEY=...
// in a terminal — never in a file of this repo.
//
// JSON answers use structured outputs (output_config.format with a JSON
// schema): the reply's text block is guaranteed to parse against the
// schema. Schema rules (Claude API): every object needs
// additionalProperties: false, no minLength/maxLength/maxItems/minimum —
// length limits are checked by the callers after parsing.

export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2023-06-01";

export class ClaudeError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) {
    super(message);
    this.name = "ClaudeError";
  }
}

export function claudeApiKey(): string | null {
  return Deno.env.get("CLAUDE_API_KEY") ?? Deno.env.get("ANTHROPIC_API_KEY") ?? null;
}

export interface ClaudeTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ClaudeJsonRequest {
  model: string;
  system: string;
  user: string;
  // Earlier turns of a conversation (oldest first, starting with "user"),
  // sent before `user` — the twin chat uses it.
  history?: ClaudeTurn[];
  schema: Record<string, unknown>;
  maxTokens: number;
  // e.g. { type: "disabled" } for Haiku 5.5 (fast, cheap calls). Omitted =
  // the model's default (adaptive thinking on Sonnet 5.5).
  thinking?: Record<string, unknown>;
  timeoutMs?: number;
  attempts?: number;
}

export interface ClaudeJsonResult<T> {
  data: T;
  model: string;
  usage: { input_tokens?: number; output_tokens?: number } | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One JSON answer. Retries transient failures (429 with retry-after,
// 500/529, network/timeouts) a couple of times; everything else throws a
// ClaudeError right away. A refusal or a cut-off answer is an error too —
// the caller then simply creates nothing.
export async function claudeJson<T>(
  req: ClaudeJsonRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<ClaudeJsonResult<T>> {
  const key = claudeApiKey();
  if (!key) throw new ClaudeError("CLAUDE_API_KEY is not set", 0, false);

  const body: Record<string, unknown> = {
    model: req.model,
    max_tokens: req.maxTokens,
    system: req.system,
    messages: [...(req.history ?? []), { role: "user", content: req.user }],
    output_config: { format: { type: "json_schema", schema: req.schema } },
  };
  if (req.thinking) body.thinking = req.thinking;

  const attempts = Math.max(1, req.attempts ?? 3);
  let lastError: ClaudeError | null = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let res: Response;
    try {
      res = await fetchImpl(ANTHROPIC_MESSAGES_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(req.timeoutMs ?? 90_000),
      });
    } catch (err) {
      lastError = new ClaudeError(`network: ${err instanceof Error ? err.message : String(err)}`, 0, true);
      if (attempt < attempts) { await sleep(1500 * attempt); continue; }
      throw lastError;
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const retryable = res.status === 429 || res.status === 500 || res.status === 529 || res.status === 504;
      lastError = new ClaudeError(`claude ${res.status}: ${text.slice(0, 300)}`, res.status, retryable);
      if (retryable && attempt < attempts) {
        const retryAfter = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 20) * 1000 : 2000 * attempt);
        continue;
      }
      throw lastError;
    }

    // deno-lint-ignore no-explicit-any
    const json: any = await res.json();
    if (json?.stop_reason === "refusal") throw new ClaudeError("refusal", 200, false);
    if (json?.stop_reason === "max_tokens") throw new ClaudeError("max_tokens", 200, false);
    // deno-lint-ignore no-explicit-any
    const text = (json?.content ?? []).find((b: any) => b?.type === "text")?.text;
    if (typeof text !== "string") throw new ClaudeError("no text block in reply", 200, false);
    let data: T;
    try {
      data = JSON.parse(text) as T;
    } catch {
      throw new ClaudeError("reply is not valid JSON", 200, false);
    }
    return { data, model: String(json?.model ?? req.model), usage: json?.usage ?? null };
  }
  throw lastError ?? new ClaudeError("unknown", 0, false);
}

// Length as the database counts it (code points), not UTF-16 units —
// "👨‍👩‍👧".length is 8 in JS but 5 in Postgres.
export function codePoints(s: string): number {
  return [...s].length;
}
