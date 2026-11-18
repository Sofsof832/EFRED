// supabase/functions/notify-engagement/index.ts
// Fire-and-forget: tells a user someone commented on their answer, reacted
// to their answer or comment, answered their profile question, or
// followed them. Called right after comments.post() (components/
// CommentSection.tsx), reactions.toggle()/commentReactions.toggle() adding
// a fresh reaction (components/ReactionBar.tsx/CommentReactionBar.tsx), or
// followUser() (lib/supabase.ts) succeeds — every call site wraps this in
// try/catch (lib/supabase.ts's engagement.notify/notifyCommentReaction),
// so a failure here never blocks or fails the comment/reaction/follow
// itself.
//
// Deliberately NOT extended for the new 'evolution' notification
// (engagement_notifications_v2.sql) — that one has no reactor client to
// call this from (it's a system event about the recipient's own
// progression, detected server-side inside a DB trigger); see this
// feature's report for why that's a real architectural gap, not an
// oversight.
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
import { reportEdgeError, withSentry } from "../_shared/sentry.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

type EngagementType =
  | "comment"
  | "reaction"
  | "follow"
  | "profile_question_answer"
  | "comment_reaction"
  // Moderation removal (content_removed_notifications.sql) — the text never
  // names the actor (admin/reporter), so the username arg is ignored.
  | "answer_removed"
  | "comment_removed"
  // A followed user published a Profile Question
  // (profile_question_published_notify.sql).
  | "profile_question_published"
  // A followed user answered one of today's cards — pushed to their
  // followers for the first card of the day only (no DB row; the in-app
  // "Für dich" list on the notifications screen reads the answers).
  | "friend_answered";

// Reaction XP for the answer's author: +2 while the answer has at most 10
// live reactions — the same rule as award_xp_event('reaction_received')
// (reaction_xp_regression_fix.sql). Shown in the push only when it applies.
const REACTION_XP = 2;
const REACTION_XP_CAP = 10;
const XP_SUFFIX: Record<"de" | "ar" | "en", (xp: number) => string> = {
  de: (xp) => ` · +${xp} XP für dich`,
  ar: (xp) => ` · +${xp} XP لك`,
  en: (xp) => ` · +${xp} XP for you`,
};

// Recipient's own users.language (public.language_code: 'de'|'ar'|'en',
// not null, default 'de') picks the text — never the actor's language.
const TEXTS: Record<"de" | "ar" | "en", Record<EngagementType, (username: string) => string>> = {
  de: {
    comment:  (u) => `💬 ${u} hat auf deine Antwort geantwortet`,
    reaction: (u) => `🔥 ${u} hat auf deine Antwort reagiert`,
    follow:   (u) => `👤 ${u} folgt dir jetzt`,
    profile_question_answer: (u) => `✍️ ${u} hat deine Frage beantwortet`,
    comment_reaction: (u) => `🔥 ${u} hat auf deinen Kommentar reagiert`,
    answer_removed: () => `🛡️ Deine Antwort wurde entfernt`,
    comment_removed: () => `🛡️ Dein Kommentar wurde entfernt`,
    profile_question_published: (u) => `❓ ${u} hat eine neue Frage veröffentlicht`,
    friend_answered: (u) => `🃏 ${u} hat die Karten von heute gespielt – schau dir die Antwort an`,
  },
  ar: {
    comment:  (u) => `علق ${u} على إجابتك`,
    reaction: (u) => `تفاعل ${u} مع إجابتك`,
    follow:   (u) => `بدأ ${u} بمتابعتك`,
    profile_question_answer: (u) => `أجاب ${u} على سؤالك`,
    comment_reaction: (u) => `تفاعل ${u} مع تعليقك`,
    answer_removed: () => `تمت إزالة إجابتك`,
    comment_removed: () => `تمت إزالة تعليقك`,
    profile_question_published: (u) => `نشر ${u} سؤالاً جديداً`,
    friend_answered: (u) => `🃏 لعب ${u} بطاقات اليوم – شاهد إجابته`,
  },
  en: {
    comment:  (u) => `${u} commented on your answer`,
    reaction: (u) => `${u} reacted to your answer`,
    follow:   (u) => `${u} started following you`,
    profile_question_answer: (u) => `${u} answered your question`,
    comment_reaction: (u) => `${u} reacted to your comment`,
    answer_removed: () => `Your answer was removed`,
    comment_removed: () => `Your comment was removed`,
    profile_question_published: (u) => `${u} posted a new question`,
    friend_answered: (u) => `🃏 ${u} played today's cards – see the answer`,
  },
};

serve(withSentry("notify-engagement", async (req: Request) => {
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
    const { answer_id, following_id, comment_id, question_id, type } = await req.json();
    const validType =
      type === "comment" || type === "reaction" || type === "follow" ||
      type === "profile_question_answer" || type === "comment_reaction" ||
      type === "answer_removed" || type === "comment_removed" || type === "profile_question_published" ||
      type === "friend_answered";
    // follow carries following_id (the followed user — no answer
    // involved); comment_reaction/comment_removed carry comment_id;
    // profile_question_published carries question_id; everything else
    // carries answer_id.
    const missingId =
      type === "follow" ? !following_id
      : type === "comment_reaction" || type === "comment_removed" ? !comment_id
      : type === "profile_question_published" ? !question_id
      : !answer_id;
    if (!validType || missingId) {
      return new Response(
        JSON.stringify({
          ok: false,
          error:
            "type ('comment'|'reaction'|'follow'|'profile_question_answer'|'comment_reaction'|" +
            "'answer_removed'|'comment_removed'|'profile_question_published') required, " +
            "plus answer_id (comment/reaction/profile_question_answer/answer_removed), " +
            "comment_id (comment_reaction/comment_removed), question_id (profile_question_published), " +
            "or following_id (follow)",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Recipient(s): every type but 'comment' resolves to exactly one —
    // the answer's author for reaction, the followed user directly for
    // follow, the comment's author for comment_reaction, or —
    // profile_question_answer only — the OWNER OF THE QUESTION the answer
    // replied to, a different person from the answer's own author (the
    // answerer). 'comment' fans out to every DISCUSSION PARTICIPANT (the
    // answer's owner union everyone with a non-flagged comment on it) —
    // this mirrors supabase/sql/comment_thread_participants_notify.sql's
    // in-app fan-out exactly (same participant set, same self-exclusion,
    // same blocked-user guard), computed independently here since this
    // push path has no visibility into what that DB trigger just
    // inserted. follows.following_id is never null, so there's no "guest"
    // case to skip for that branch the way there is for the
    // answer/comment-based ones.
    // comment_reaction's push `data` payload reuses the same
    // "engagement_comment"/"engagement_reaction" style answer_id-based
    // routing app/_layout.tsx's routeForNotificationData already has —
    // resolved here (the comment's parent answer), not sent by the
    // client, same "never trust the caller for anything beyond which
    // comment" posture as the rest of this function.
    let commentAnswerId: string | undefined;
    let recipientIds: string[];
    // reaction only: whether this reaction still paid the author XP
    let reactionXp = 0;
    // answer_removed / comment_removed / profile_question_published: push
    // recipients are taken from the in-app notification rows the DB already
    // created for this event (content_removed_notifications.sql /
    // profile_question_published_notify.sql) — never rebuilt here and never
    // taken from the client. No fresh row -> nothing to push. The 10-minute
    // window keeps a replayed call from re-pushing old events.
    const freshSince = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    if (type === "follow") {
      recipientIds = [following_id];
    } else if (type === "friend_answered") {
      // Only the author of a public answer to one of TODAY's cards, and only
      // for their first card today (five cards must not mean five pushes).
      const todayUtc = new Date().toISOString().slice(0, 10);
      const { data: answer } = await supabase
        .from("answers")
        .select("id, user_id, room_id, daily_date, is_flagged")
        .eq("id", answer_id)
        .maybeSingle();
      if (!answer || answer.user_id !== actor.id || answer.room_id || answer.is_flagged || answer.daily_date !== todayUtc) {
        return new Response(JSON.stringify({ ok: true, skipped: "not_own_daily_answer_today" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { count: answeredToday } = await supabase
        .from("answers")
        .select("id", { count: "exact", head: true })
        .eq("user_id", actor.id)
        .is("room_id", null)
        .eq("daily_date", todayUtc);
      if ((answeredToday ?? 0) > 1) {
        return new Response(JSON.stringify({ ok: true, skipped: "already_announced_today" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: followers } = await supabase
        .from("follows")
        .select("follower_id")
        .eq("following_id", actor.id);
      recipientIds = Array.from(new Set((followers ?? []).map((f: { follower_id: string }) => f.follower_id)));
      // Blocks in either direction — read from the actor's side (a handful
      // of rows), not with an .in() over a possibly long follower list.
      if (recipientIds.length > 0) {
        const { data: blockRows } = await supabase
          .from("blocked_users")
          .select("blocker_user_id, blocked_user_id")
          .or(`blocker_user_id.eq.${actor.id},blocked_user_id.eq.${actor.id}`);
        const blocked = new Set<string>();
        (blockRows ?? []).forEach((b: { blocker_user_id: string; blocked_user_id: string }) => {
          blocked.add(b.blocker_user_id === actor.id ? b.blocked_user_id : b.blocker_user_id);
        });
        recipientIds = recipientIds.filter((id) => !blocked.has(id));
      }
    } else if (type === "answer_removed") {
      // Only an admin removes answers (admin_review_report). is_admin()
      // can't be used here — auth.uid() is null under the service role —
      // so admin_flags is read directly for the verified caller.
      const { data: flag } = await supabase
        .from("admin_flags")
        .select("is_admin")
        .eq("user_id", actor.id)
        .maybeSingle();
      if (!flag?.is_admin) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      const { data: rows } = await supabase
        .from("notifications")
        .select("recipient_user_id")
        .eq("type", "answer_removed")
        .eq("answer_id", answer_id)
        .gte("created_at", freshSince);
      recipientIds = (rows ?? []).map((r: { recipient_user_id: string }) => r.recipient_user_id);
    } else if (type === "comment_removed") {
      // The caller must be one of the comment's reporters (report_comment
      // is the only removal path for comments today).
      const { data: report } = await supabase
        .from("comment_reports")
        .select("id")
        .eq("comment_id", comment_id)
        .eq("reporter_id", actor.id)
        .maybeSingle();
      if (!report) {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
      const { data: rows } = await supabase
        .from("notifications")
        .select("recipient_user_id")
        .eq("type", "comment_removed")
        .eq("comment_id", comment_id)
        .gte("created_at", freshSince);
      recipientIds = (rows ?? []).map((r: { recipient_user_id: string }) => r.recipient_user_id);
    } else if (type === "profile_question_published") {
      const todayUtc = new Date().toISOString().slice(0, 10);
      const { data: question } = await supabase
        .from("questions")
        .select("id, profile_owner_id, profile_question_date")
        .eq("id", question_id)
        .maybeSingle();
      if (question?.profile_owner_id !== actor.id || question?.profile_question_date !== todayUtc) {
        return new Response(JSON.stringify({ ok: true, skipped: "not_own_question_today" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: rows } = await supabase
        .from("notifications")
        .select("recipient_user_id")
        .eq("type", "profile_question_published")
        .eq("actor_user_id", actor.id)
        .gte("created_at", freshSince);
      recipientIds = Array.from(
        new Set((rows ?? []).map((r: { recipient_user_id: string }) => r.recipient_user_id))
      );
    } else if (type === "comment_reaction") {
      const { data: comment } = await supabase
        .from("comments")
        .select("id, user_id, answer_id")
        .eq("id", comment_id)
        .maybeSingle();
      // Guest comment (user_id null) — no account to notify, silent no-op.
      if (!comment?.user_id) {
        return new Response(JSON.stringify({ ok: true, skipped: "guest_comment" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      recipientIds = [comment.user_id];
      commentAnswerId = comment.answer_id;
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
      recipientIds = [question.profile_owner_id];
    } else if (type === "comment") {
      const { data: answer } = await supabase
        .from("answers")
        .select("id, user_id")
        .eq("id", answer_id)
        .maybeSingle();
      if (!answer) {
        return new Response(JSON.stringify({ ok: true, skipped: "answer_not_found" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: commenters } = await supabase
        .from("comments")
        .select("user_id")
        .eq("answer_id", answer_id)
        .eq("is_flagged", false);

      const participants = new Set<string>();
      if (answer.user_id) participants.add(answer.user_id);
      (commenters ?? []).forEach((c: { user_id: string | null }) => { if (c.user_id) participants.add(c.user_id); });
      participants.delete(actor.id);

      // Same widened-exposure guard as the SQL fan-out: a recipient who
      // has blocked the commenter must not be pushed either, even though
      // (before this fix) only the answer's owner was ever a candidate
      // here at all.
      if (participants.size > 0) {
        const { data: blockedRows } = await supabase
          .from("blocked_users")
          .select("blocker_user_id")
          .in("blocker_user_id", Array.from(participants))
          .eq("blocked_user_id", actor.id);
        (blockedRows ?? []).forEach((b: { blocker_user_id: string }) => participants.delete(b.blocker_user_id));
      }

      recipientIds = Array.from(participants);
      if (recipientIds.length === 0) {
        return new Response(JSON.stringify({ ok: true, skipped: "no_participants" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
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
      recipientIds = [answer.user_id];
      if (type === "reaction") {
        // Same live-reaction count award_xp_event uses for its cap (the
        // reaction that triggered this call is already in it).
        const { count: liveReactions } = await supabase
          .from("reactions")
          .select("answer_id", { count: "exact", head: true })
          .eq("answer_id", answer_id);
        if ((liveReactions ?? 0) > 0 && (liveReactions ?? 0) <= REACTION_XP_CAP) reactionXp = REACTION_XP;
      }
    }

    // Never notify someone about their own comment/reaction/follow. A
    // self-follow is already impossible (follows_table.sql's own `check
    // (follower_id <> following_id)`), so this branch is unreachable for
    // "follow" today — kept anyway, same defense-in-depth reasoning as the
    // rest of this function's "never trust the caller" posture. The
    // 'comment' branch above already excludes the actor from
    // `participants`, so this is a no-op there, not a second filter pass.
    recipientIds = recipientIds.filter((id) => id !== actor.id);

    // Block in either direction -> no push (App Store readiness, see
    // supabase/sql/block_enforcement.sql). Needed here and not only in the
    // DB: for follow/reaction/comment_reaction/... this function resolves the
    // recipient itself, and a client can call it directly — the DB triggers
    // only stop the interaction row, not this push.
    // Skipped for profile_question_published: those recipients are read
    // from notification rows the DB already block-filtered (central guard
    // in block_enforcement.sql), and a large follower fan-out would make
    // this .in() filter URL too long.
    if (recipientIds.length > 0 && type !== "profile_question_published" && type !== "friend_answered") {
      const { data: blockRows } = await supabase
        .from("blocked_users")
        .select("blocker_user_id, blocked_user_id")
        .or(
          `and(blocked_user_id.eq.${actor.id},blocker_user_id.in.(${recipientIds.join(",")})),` +
          `and(blocker_user_id.eq.${actor.id},blocked_user_id.in.(${recipientIds.join(",")}))`
        );
      const blocked = new Set<string>();
      (blockRows ?? []).forEach((b: { blocker_user_id: string; blocked_user_id: string }) => {
        blocked.add(b.blocker_user_id === actor.id ? b.blocked_user_id : b.blocker_user_id);
      });
      recipientIds = recipientIds.filter((id) => !blocked.has(id));
    }
    if (recipientIds.length === 0) {
      return new Response(JSON.stringify({ ok: true, skipped: "self" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: actorRow } = await supabase
      .from("users")
      .select("username")
      .eq("id", actor.id)
      .maybeSingle();
    const actingUsername = actorRow?.username ?? "jemand";

    const messageData =
      type === "follow"
        ? { type: "engagement_follow", follower_id: actor.id }
        : type === "profile_question_published"
        ? { type: "engagement_profile_question_published", owner_id: actor.id }
        : type === "answer_removed" || type === "comment_removed"
        ? { type: `engagement_${type}` }
        : type === "comment_reaction"
        ? { type: "engagement_comment_reaction", answer_id: commentAnswerId, comment_id }
        : type === "friend_answered"
        ? { type: "engagement_friend_answered", answer_id, author_id: actor.id }
        : { type: `engagement_${type}`, answer_id };

    // Per-recipient: language/opt-out/tokens all vary by recipient, so
    // this loop runs once per participant (exactly once for every
    // non-'comment' type, since those always resolve to a single-element
    // recipientIds) and accumulates every recipient's messages into one
    // array — still a single Expo push API call at the end, not one per
    // recipient.
    const messages: Record<string, unknown>[] = [];
    for (const recipientId of recipientIds) {
      const { data: author } = await supabase
        .from("users")
        .select("username, language, notify_on_engagement")
        .eq("id", recipientId)
        .maybeSingle();

      // Explicit opt-out only. Missing row / missing column (e.g. this ran
      // before supabase/sql/notify_engagement.sql) must fail OPEN (still
      // send), not silently and permanently suppress every push.
      if (author?.notify_on_engagement === false) continue;

      const { data: tokens } = await supabase
        .from("push_tokens")
        .select("expo_push_token")
        .eq("user_id", recipientId);

      // No permission granted (see lib/notifications.ts) -> no row here ->
      // silent no-op for this recipient, exactly per spec.
      if (!tokens || tokens.length === 0) continue;

      const langKey = (author?.language ?? "de") as "de" | "ar" | "en";
      const buildBody = (TEXTS[langKey] ?? TEXTS.de)[type as EngagementType];
      const body = buildBody(actingUsername) + (reactionXp > 0 ? (XP_SUFFIX[langKey] ?? XP_SUFFIX.de)(reactionXp) : "");

      for (const t of tokens as { expo_push_token: string }[]) {
        // channelId: the Android channel the app creates at start
        // (app/_layout.tsx); priority high so Android shows it right away.
        messages.push({
          to: t.expo_push_token, sound: "default", title: "efred", body, data: messageData,
          channelId: "default", priority: "high",
        });
      }
    }

    if (messages.length === 0) {
      return new Response(JSON.stringify({ ok: true, sent: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Expo accepts at most 100 messages per request — a follower fan-out
    // (profile_question_published) can exceed that.
    const failures: { token: string; code: string }[] = [];
    for (let i = 0; i < messages.length; i += 100) {
      const expoRes = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(messages.slice(i, i + 100)),
      });
      if (!expoRes.ok) {
        const expoBody = await expoRes.text();
        console.error("[notify-engagement] Expo push API responded", expoRes.status, expoBody);
        reportEdgeError("notify-engagement", new Error(`Expo push API responded ${expoRes.status}`), { type, body: expoBody });
        return new Response(JSON.stringify({ ok: false, error: "push send failed" }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // A 200 can still carry a failure per message ("ticket") — e.g.
      // InvalidCredentials when the Android FCM V1 key is missing in EAS,
      // which is exactly how Android pushes failed silently while iOS
      // worked. Read the tickets: report real errors, and drop tokens of
      // uninstalled apps (DeviceNotRegistered) so they stop failing.
      const batch = messages.slice(i, i + 100);
      const tickets = await expoRes.json().catch(() => null) as
        { data?: { status: string; message?: string; details?: { error?: string } }[] } | null;
      (tickets?.data ?? []).forEach((ticket, k) => {
        if (ticket?.status !== "error") return;
        const code = ticket.details?.error ?? "unknown";
        failures.push({ token: String(batch[k]?.to ?? ""), code });
        console.error("[notify-engagement] push ticket error", code, ticket.message);
      });
    }

    const dead = failures.filter((f) => f.code === "DeviceNotRegistered").map((f) => f.token);
    if (dead.length > 0) {
      await supabase.from("push_tokens").delete().in("expo_push_token", dead);
    }
    const realErrors = failures.filter((f) => f.code !== "DeviceNotRegistered");
    if (realErrors.length > 0) {
      reportEdgeError(
        "notify-engagement",
        new Error(`Expo push ticket errors: ${Array.from(new Set(realErrors.map((f) => f.code))).join(", ")}`),
        { type, count: realErrors.length },
      );
    }

    return new Response(JSON.stringify({
      ok: failures.length === 0,
      sent: messages.length - failures.length,
      failed: failures.map((f) => f.code),
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[notify-engagement] failed:", err);
    reportEdgeError("notify-engagement", err);
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
