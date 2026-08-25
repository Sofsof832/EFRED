// components/CommentSection.tsx
// "💬 X Kommentare" expandable thread under an answer card — Heute results
// (app/(tabs)/index.tsx) and Feed (app/(tabs)/feed.tsx) only, per spec:
// Party and Paar-Modus stay gameplay-focused and never mount this.
//
// Comment count is fetched once on mount (not just on expand) so the
// collapsed toggle always shows a real number instead of a placeholder —
// same "load once, reveal on demand" shape as the rest of this screen's
// results-phase data. Posting goes through comments.post() (lib/
// supabase.ts -> post_comment RPC, supabase/sql/comments.sql), which
// enforces the 300-char limit, the profanity filter, and rate limiting
// server-side; this component surfaces whichever of those three actually
// rejected the post via a plain substring match on the RPC's error
// message, falling back to a generic failure toast for anything else
// (network error, etc).
//
// Reporting reuses ReportModal with kind="comment" (report_comment RPC,
// not report_answer) — ReportModal itself gates guests out. Blocking calls
// users.block() directly, gated the same way right here (see handleBlock):
// a guest never reaches the confirm dialog, only the sign-up nudge.
// Confirmed blocks remove every comment by that user from this section's
// local list immediately; the block also takes effect on future
// answer/feed fetches (see users.getBlockedIds() in lib/supabase.ts and
// get_feed's redefinition in comments.sql), but this component has no way
// to retroactively pull already-rendered ANSWER cards from other users off
// screen — that's out of scope for a comment thread.
//
// Guests see the thread and can expand it like anyone else — reading stays
// open. Only posting is gated, and it's gated visibly: the input row still
// renders for a guest (readOnly is a different, unrelated flag — "this is
// your own answer, you can't comment on it" — that one still hides the row
// entirely), it just opens the sign-up nudge on tap instead of a keyboard.
// A guest who never sees that commenting is possible has no reason to want
// an account for it.

import React, { useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Colors, Spacing, Typography, BorderRadius } from "../constants/design";
import { useLangStore, useAuthStore } from "../store";
import { translations } from "../lib/i18n";
import { flexRow } from "../lib/rtl";
import { comments as commentsApi, users as usersApi, engagement as engagementApi, type CommentRow } from "../lib/supabase";
import { confirmAlert, showAlert } from "../lib/alert";
import { maybeShowSignupNudge } from "../lib/signupNudge";
import { Avatar } from "./Avatar";
import { ReportModal } from "./ReportModal";

const MAX_LEN = 300;

interface CommentSectionProps {
  answerId: string;
  isRtl: boolean;
  // Fired right after a block succeeds, so the host screen can drop that
  // user's ANSWER card(s) from its own already-rendered list immediately
  // — this component only ever removes their COMMENTS from its own local
  // `list`. Without this, a just-blocked user's answer stays visible until
  // the next fetch (next results view / next poll), since users.block()
  // only affects future answers.getForQuestion/getRecent/getFeed calls.
  onBlocked?: (userId: string) => void;
  // app/answer/[id].tsx (the destination for a comment/reaction
  // notification tap — see app/notifications.tsx) passes true so the
  // thread that was actually the reason for the tap is already open,
  // instead of landing on a collapsed "💬 N Kommentare" toggle the
  // player has to tap again themselves. Feed/Heute never pass this —
  // every thread there still starts collapsed, unchanged.
  startExpanded?: boolean;
  // app/(tabs)/profile.tsx (own profile) passes true on every answer
  // shown there — every one of them is the signed-in player's own, and
  // commenting on your own answer isn't a supported action. Hides the
  // input row + char counter, leaving the thread itself (and the
  // report/block menu on other people's comments) untouched. Default
  // false everywhere else, notably app/player/[id].tsx's public profile
  // — that's the actual "leave a comment on someone else's answer" flow.
  readOnly?: boolean;
}

export function CommentSection({ answerId, isRtl, onBlocked, startExpanded, readOnly }: CommentSectionProps) {
  const { lang } = useLangStore();
  const t = translations[lang];
  const currentUser = useAuthStore((s) => s.user);
  const router = useRouter();

  const [list, setList] = useState<CommentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(!!startExpanded);
  const [input, setInput] = useState("");
  const [posting, setPosting] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [blockingId, setBlockingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const rows = await commentsApi.getForAnswer(answerId);
        if (!cancelled) setList(rows);
      } catch {
        if (!cancelled) setList([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [answerId]);

  const handlePost = async () => {
    const trimmed = input.trim();
    if (!trimmed || posting) return;
    setPosting(true);
    try {
      const { id, created_at } = await commentsApi.post(answerId, trimmed);
      setList((prev) => [
        ...prev,
        {
          id,
          user_id: currentUser?.id ?? null,
          guest_name: null,
          username: currentUser?.username ?? null,
          avatar_url: currentUser?.avatar_url ?? null,
          text: trimmed,
          created_at,
          is_own: true,
        },
      ]);
      setInput("");
      // Fire-and-forget push to the answer's author — engagement.notify
      // never throws, so this can't turn a successful post into a shown
      // error, and it's deliberately not awaited so it can't delay the
      // input clearing/list update above.
      engagementApi.notify(answerId, "comment");
    } catch (err: any) {
      const msg: string = err?.message ?? "";
      if (msg.includes("Rate limit")) showAlert("", t.comments.rateLimitMsg);
      else if (msg.includes("disallowed language")) showAlert("", t.comments.profanityMsg);
      else showAlert("", t.comments.postFailedMsg);
    } finally {
      setPosting(false);
    }
  };

  const handleBlock = (userId: string) => {
    setOpenMenuId(null);
    if (!currentUser) {
      maybeShowSignupNudge(t, "block", () => router.push("/(tabs)/profile"));
      return;
    }
    confirmAlert({
      title: t.comments.blockConfirmTitle,
      message: t.comments.blockConfirmMsg,
      confirmLabel: t.comments.blockConfirmBtn,
      cancelLabel: t.comments.cancelBtn,
      destructive: true,
      onConfirm: async () => {
        setBlockingId(userId);
        try {
          await usersApi.block(userId);
          setList((prev) => prev.filter((c) => c.user_id !== userId));
          onBlocked?.(userId);
          showAlert("", t.comments.blockedToast);
        } catch {
          showAlert("", t.comments.blockFailedMsg);
        } finally {
          setBlockingId(null);
        }
      },
    });
  };

  return (
    <View style={styles.wrap}>
      <TouchableOpacity
        style={[styles.toggle, flexRow(isRtl)]}
        onPress={() => setExpanded((v) => !v)}
        activeOpacity={0.7}
      >
        <Text style={styles.toggleTxt}>
          {loading ? t.comments.sectionTitle(0) : t.comments.sectionTitle(list.length)}
        </Text>
      </TouchableOpacity>

      {expanded && (
        <View style={styles.body}>
          {loading ? (
            <ActivityIndicator size="small" color={Colors.muted} style={{ marginVertical: Spacing.sm }} />
          ) : list.length === 0 ? (
            <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.comments.emptyMsg}</Text>
          ) : (
            list.map((c) => {
              const name = c.username ?? c.guest_name ?? "?";
              const dateLabel = new Date(c.created_at).toLocaleDateString(
                lang === "AR" ? "ar" : lang === "DE" ? "de" : "en",
                { day: "2-digit", month: "short" }
              );
              return (
                <View key={c.id} style={styles.commentRow}>
                  <View style={[styles.commentTop, flexRow(isRtl)]}>
                    <View style={[styles.commentAuthor, flexRow(isRtl)]}>
                      <Avatar uri={c.avatar_url} label={name} size={22} />
                      <Text style={styles.commentUsername}>{name}</Text>
                      <Text style={styles.commentDate}>· {dateLabel}</Text>
                    </View>
                    {!c.is_own && c.user_id && (
                      <TouchableOpacity
                        onPress={() => setOpenMenuId((v) => (v === c.id ? null : c.id))}
                        activeOpacity={0.7}
                        accessibilityLabel={t.comments.menuLabel}
                        style={styles.menuBtn}
                      >
                        <Text style={styles.menuBtnTxt}>⋯</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <Text style={[styles.commentTxt, isRtl && styles.rtl]}>{c.text}</Text>

                  {openMenuId === c.id && (
                    <View style={[styles.menuRow, flexRow(isRtl)]}>
                      <TouchableOpacity
                        style={styles.menuAction}
                        onPress={() => { setOpenMenuId(null); setReportingId(c.id); }}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.menuActionTxt}>🚩 {t.comments.reportBtn}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.menuAction}
                        onPress={() => c.user_id && handleBlock(c.user_id)}
                        activeOpacity={0.75}
                        disabled={blockingId === c.user_id}
                      >
                        {blockingId === c.user_id ? (
                          <ActivityIndicator size="small" color={Colors.red} />
                        ) : (
                          <Text style={[styles.menuActionTxt, { color: Colors.red }]}>🚫 {t.comments.blockBtn}</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })
          )}

          {!readOnly && (currentUser ? (
            <>
              <View style={[styles.inputRow, flexRow(isRtl)]}>
                <TextInput
                  style={[styles.input, isRtl && styles.rtl]}
                  placeholder={t.comments.placeholder}
                  placeholderTextColor={Colors.muted}
                  value={input}
                  onChangeText={(v) => setInput(v.slice(0, MAX_LEN))}
                  maxLength={MAX_LEN}
                  multiline
                />
                <TouchableOpacity
                  style={[styles.postBtn, !input.trim() && styles.postBtnDisabled]}
                  onPress={handlePost}
                  activeOpacity={0.85}
                  disabled={!input.trim() || posting}
                >
                  {posting
                    ? <ActivityIndicator size="small" color={Colors.text} />
                    : <Text style={styles.postBtnTxt}>{t.comments.postBtn}</Text>}
                </TouchableOpacity>
              </View>
              <Text style={styles.charCounter}>{t.comments.charCounter(input.length, MAX_LEN)}</Text>
            </>
          ) : (
            // Guest: the row still looks like a real input (so commenting
            // is discoverable at all — see components/CommentSection.tsx
            // header comment) but tapping it opens the sign-up nudge
            // instead of focusing a keyboard.
            <TouchableOpacity
              style={[styles.inputRow, flexRow(isRtl)]}
              activeOpacity={0.7}
              onPress={() => maybeShowSignupNudge(t, "comment", () => router.push("/(tabs)/profile"))}
            >
              <View style={[styles.input, styles.guestInput]}>
                <Text style={[styles.guestInputTxt, isRtl && styles.rtl]}>{t.comments.placeholder}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <ReportModal
        visible={!!reportingId}
        answerId={reportingId}
        kind="comment"
        onClose={() => setReportingId(null)}
        onReported={(commentId) => setList((prev) => prev.filter((c) => c.id !== commentId))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: Spacing.xs },
  toggle: { paddingVertical: 4 },
  toggleTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "700" },

  body: { marginTop: Spacing.xs, gap: Spacing.sm },
  emptyTxt: { ...Typography.caption, color: Colors.muted },

  commentRow: {
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.sm,
    gap: 4,
  },
  commentTop: { alignItems: "center", justifyContent: "space-between" },
  commentAuthor: { alignItems: "center", gap: 6, flexShrink: 1 },
  commentUsername: { ...Typography.caption, color: Colors.text, fontWeight: "700" },
  commentDate: { ...Typography.caption, color: Colors.muted },
  commentTxt: { ...Typography.body, color: Colors.text },

  menuBtn: { paddingHorizontal: 8, paddingVertical: 2 },
  menuBtnTxt: { ...Typography.body, color: Colors.muted, fontWeight: "800" },

  menuRow: { gap: Spacing.sm, marginTop: 2 },
  menuAction: {
    borderRadius: BorderRadius.full, borderWidth: 1, borderColor: Colors.border,
    backgroundColor: Colors.surface, paddingHorizontal: 10, paddingVertical: 5,
  },
  menuActionTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },

  inputRow: { gap: Spacing.sm, alignItems: "flex-end" },
  input: {
    flex: 1, minHeight: 36, maxHeight: 90, backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.md, borderWidth: 1, borderColor: Colors.border,
    paddingHorizontal: Spacing.sm, paddingVertical: 8, color: Colors.text,
    ...Typography.caption,
  },
  guestInput: { justifyContent: "center" },
  guestInputTxt: { ...Typography.caption, color: Colors.muted },

  postBtn: { backgroundColor: Colors.accent, borderRadius: BorderRadius.md, paddingHorizontal: 14, paddingVertical: 9 },
  postBtnDisabled: { opacity: 0.5 },
  postBtnTxt: { ...Typography.caption, color: Colors.text, fontWeight: "800" },

  charCounter: { ...Typography.caption, color: Colors.muted, alignSelf: "flex-end", fontSize: 10 },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
