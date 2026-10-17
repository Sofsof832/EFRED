// supabase/functions/_shared/sentry.ts
// Error reporting for Edge Functions (Launch Readiness P0 #1). Bundled
// into each function that imports it by `supabase functions deploy`.
//
// Needs the SENTRY_DSN secret (`supabase secrets set SENTRY_DSN=...`) —
// without it every export here is a no-op, so deploying this before the
// secret exists changes nothing.
//
// defaultIntegrations: false — per Supabase's own Sentry guide: the Deno
// SDK's default integrations assume a long-lived Deno process and misbehave
// in the Edge Runtime. Tracing stays off; this is errors only.
import * as Sentry from "https://deno.land/x/sentry@8.55.0/index.mjs";

const DSN = Deno.env.get("SENTRY_DSN");

if (DSN) {
  Sentry.init({
    dsn: DSN,
    defaultIntegrations: false,
    tracesSampleRate: 0,
    environment: Deno.env.get("SENTRY_ENVIRONMENT") ?? "production",
  });
  Sentry.setTag("region", Deno.env.get("SB_REGION") ?? "unknown");
  Sentry.setTag("execution_id", Deno.env.get("SB_EXECUTION_ID") ?? "unknown");
}

// Keeps the isolate alive until the event is sent, without holding the
// response back (EdgeRuntime.waitUntil is Supabase's background-task hook).
function flushInBackground(): void {
  const flush = Sentry.flush(2000);
  // deno-lint-ignore no-explicit-any
  const edgeRuntime = (globalThis as any).EdgeRuntime;
  if (edgeRuntime?.waitUntil) edgeRuntime.waitUntil(flush);
}

// A failure the function already handles (logs + returns/continues) —
// reported without changing what the function does next.
export function reportEdgeError(fn: string, error: unknown, extra: Record<string, unknown> = {}): void {
  if (!DSN) return;
  Sentry.withScope((scope) => {
    scope.setTag("function", fn);
    scope.setExtras(extra);
    Sentry.captureException(error);
  });
  flushInBackground();
}

// Wraps a serve() handler: anything it throws is reported, then rethrown
// unchanged — the runtime still answers exactly as it did before (500).
export function withSentry(
  fn: string,
  handler: (req: Request) => Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    try {
      return await handler(req);
    } catch (error) {
      if (DSN) {
        Sentry.withScope((scope) => {
          scope.setTag("function", fn);
          Sentry.captureException(error);
        });
        await Sentry.flush(2000);
      }
      throw error;
    }
  };
}
