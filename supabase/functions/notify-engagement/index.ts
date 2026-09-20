// supabase/functions/notify-engagement/index.ts
// Fire-and-forget: tells a user someone commented on their answer, reacted
// to their answer, or followed them. Called right after comments.post()
// (components/CommentSection.tsx), reactions.toggle() adding a fresh
// reaction (components/ReactionBar.tsx), or followUser() (lib/supabase.ts)
// succeeds — every call site wraps this in try/catch (lib/supabase.ts's
// engagement.notify), so a failure here never blocks or fails the
// comment/reaction/follow itself.
//
// Same template as notify-admin-submission/index.ts: service-role client,
// JWT-verified caller. The acting user's id is re-derived from that
// verified JWT, NOT trusted from the request body — the client (per spec)
// still sends `user_id` in the payload for parity/logging, but it plays no
// role in who gets credited as the actor or in the self-notification
// check below. Same "re-fetch rather than trust the client" discipline
// notify-admin-submission already uses for the submitter's username.
//
// Deploy: supabase functions deploy notify-engagement

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

type EngagementType = "comment" | "reaction" | "follow" | "profile_question_answer";

// Recipient's own users.language (public.language_code: 'de'|'ar'|'en',
// not null, default 'de') picks the text — never the actor's language.
const TEXTS: Record<"de" | "ar" | "en", Record<EngagementType, (username: string) => string>> = {
  de: {
    comment:  (u) => `💬 ${u} hat auf deine Antwort geantwortet`,
    reaction: (u) => `🔥 ${u} hat auf deine Antwort reagiert`,
    follow:   (u) => `👤 ${u} folgt dir jetzt`,
    profile_question_answer: (u) => `✍️ ${u} hat deine Frage beantwortet`,
  },
  ar: {
    comment:  (u) => `علق ${u} على إجابتك`,
    reaction: (u) => `تفاعل ${u} مع إجابتك`,
    follow:   (u) => `بدأ ${u} بمتابعتك`,
    profile_question_answer: (u) => `أجاب ${u} على سؤالك`,
  },
  en: {
    comment:  (u) => `${u} commented on your answer`,
    reaction: (u) => `${u} reacted to your answer`,
    follow:   (u) => `${u} started following you`,
    profile_question_answer: (u) => `${u} answered your question`,
  },
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user: actor } } = await supabase.auth.getUser(jwt!);
  if (!actor) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  try {
    const { answer_id, following_id, type } = await req.json();
    const validType = type === "comment" || type === "reaction" || type === "follow" || type === "profile_question_answer";
    // follow carries following_id (the followed user — no answer involved);
    // comment/reaction/profile_question_answer all carry answer_id.
    if (!validType || (type === "follow" ? !following_id : !answer_id)) {
      return new Response(
        JSON.stringify({
          ok: false,
          error:
            "type ('comment'|'reaction'|'follow'|'profile_question_answer') required, plus answer_id (comment/reaction/profile_question_answer) or following_id (follow)",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Recipient: the answer's author for comment/reaction, the followed
    // user directly for follow, or — profile_question_answer only — the
    // OWNER OF THE QUESTION the answer replied to, which is a different
    // person from the answer's own author (the answerer). follows.
    // following_id is never null, so there's no "guest" case to skip for
    // that branch the way there is for the two answer-based ones.
    let recipientId: string;
    if (type === "follow") {
      recipientId = following_id;
    } else if (type === "profile_question_answer") {
      const { data: answer } = await supabase
        .from("answers")
        .select("id, question_id")
        .eq("id", answer_id)
        .maybeSingle();
      if (!answer?.question_id) {
        return new Response(JSON.stringify({ ok: true, skipped: "answer_not_found" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: question } = await supabase
        .from("questions")
        .select("profile_owner_id")
        .eq("id", answer.question_id)
        .maybeSingle();
      if (!question?.profile_owner_id) {
        return new Response(JSON.stringify({ ok: true, skipped: "not_a_profile_question" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      recipientId = question.profile_owner_id;
    } else {
      const { data: answer } = await supabase
        .from("answers")
        .select("id, user_id")
        .eq("id", answer_id)
        .maybeSingle();

      // Guest answer (user_id null) — no account to notify, silent no-op.
      if (!answer?.user_id) {
        return new Response(JSON.stringify({ ok: true, skipped: "guest_answer" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      recipientId = answer.user_id;
    }

    // Never notify someone about their own comment/reaction/follow. A
    // self-follow is already impossible (follows_table.sql's own `check
    // (follower_id <> following_id)`), so this branch is unreachable for
    // "follow" today — kept anyway, same defense-in-depth reasoning as the
    // rest of this function's "never trust the caller" posture.
    if (recipientId === actor.id) {
      return new Response(JSON.stringify({ ok: true, skipped: "self" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: author } = await supabase
      .from("users")
      .select("username, language, notify_on_engagement")
      .eq("id", recipientId)
      .maybeSingle();

    // Explicit opt-out only. Missing row / missing column (e.g. this ran
    // before supabase/sql/notify_engagement.sql) must fail OPEN (still
    // send), not silently and permanently suppress every push.
    if (author?.notify_on_engagement === false) {
      return new Response(JSON.stringify({ ok: true, skipped: "opted_out" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: tokens } = await supabase
      .from("push_tokens")
      .select("expo_push_token")
      .eq("user_id", recipientId);

    // No permission granted (see lib/notifications.ts) -> no row here ->
    // silent no-op, exactly per spec.
    if (!tokens || tokens.length === 0) {
      return new Response(JSON.stringify({ ok: true, sent: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: actorRow } = await supabase
      .from("users")
      .select("username")
      .eq("id", actor.id)
      .maybeSingle();
    const actingUsername = actorRow?.username ?? "jemand";

    const langKey = (author?.language ?? "de") as "de" | "ar" | "en";
    const buildBody = (TEXTS[langKey] ?? TEXTS.de)[type as EngagementType];
    const body = buildBody(actingUsername);

    const messages = tokens.map((t: { expo_push_token: string }) => ({
      to: t.expo_push_token,
      sound: "default",
      title: "efred",
      body,
      data:
        type === "follow"
          ? { type: "engagement_follow", follower_id: actor.id }
          : { type: `engagement_${type}`, answer_id },
    }));

    const expoRes = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(messages),
    });
    if (!expoRes.ok) {
      console.error("[notify-engagement] Expo push API responded", expoRes.status, await expoRes.text());
      return new Response(JSON.stringify({ ok: false, error: "push send failed" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: true, sent: messages.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[notify-engagement] failed:", err);
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
