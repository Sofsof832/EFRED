import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  RefreshControl,
  type ViewToken,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useFocusEffect } from "@react-navigation/native";
import { Colors, Spacing, Typography, BorderRadius, StyleColors, type StyleKey } from "../../constants/design";
import { social, questions as questionsApi, type FeedCursor, type FeedRow } from "../../lib/supabase";
import { trackEvent } from "../../lib/analytics";
import { hasAnsweredPublication } from "../../lib/dailyAnswerGuard";
import { useLangStore, useAuthStore } from "../../store";
import { translations } from "../../lib/i18n";
import { flexRow } from "../../lib/rtl";
import { Avatar } from "../../components/Avatar";
import { ReactionBar } from "../../components/ReactionBar";
import { ReportModal } from "../../components/ReportModal";
import { CommentSection } from "../../components/CommentSection";
import { NotificationBell } from "../../components/NotificationBell";
import { ActionMenu } from "../../components/ActionMenu";
import { useBlockStore, isUserBlocked, canBlockUser, confirmAndBlockUser } from "../../lib/blocking";

const STYLE_EMOJI: Record<StyleKey, string> = { funny: "😂", honest: "💙", brave: "🔥", empathy: "🤝" };

// Must equal the "meaningful view" viewabilityConfig's minimumViewTime
// below (viewabilityConfigCallbackPairs) — kept as one named constant so
// the two can never drift apart. handleMeaningfulView's dwell_ms floors
// at this value for a concrete reason, not just as a safety clamp: see
// that function's own comment.
const MEANINGFUL_VIEW_MIN_MS = 1000;

// Phase 4 — which feed source is currently displayed. "following" is the
// unchanged Phase 3 ranked-by-follows feed (supabase/sql/feed_ranking.sql);
// "for_you" is the new algorithmic, non-follow-gated feed
// (supabase/sql/feed_for_you.sql). Both RPCs share the exact same row
// shape, so every rendering/interaction path below (cards, reactions,
// comments, blocking, report, RTL) is source-agnostic — only which API
// method is called, and the analytics `source_tab` property, differ.
type FeedSource = "following" | "for_you";

interface FeedEntry {
  id: string;
  text: string;
  style: string | null;
  created_at: string;
  userId: string | null;
  username: string | null;
  avatarUrl: string | null;
  question: string | null;
}

function toEntry(row: FeedRow): FeedEntry {
  return {
    id: row.id,
    text: row.text,
    style: row.style,
    created_at: row.created_at,
    userId: row.user_id ?? null,
    username: row.users?.username ?? null,
    avatarUrl: row.users?.avatar_url ?? null,
    question: row.questions?.text_de ?? row.questions?.text_ar ?? null,
  };
}

export default function FeedScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const user = useAuthStore((s) => s.user);

  // Defaults to "for_you" (UX revision, 2026-09-23 — was "following").
  // Feed ranking/pagination/session-snapshot/analytics behavior for
  // either tab is untouched; only which one is selected when this screen
  // first mounts changed. The segmented control below still lets a player
  // switch to Following at any time.
  const [feedSource, setFeedSource] = useState<FeedSource>("for_you");
  // Kept in sync with feedSource via the effect below, read (instead of
  // the state) inside the viewability callbacks — those callbacks have a
  // stable identity (empty useCallback deps, so
  // viewabilityConfigCallbackPairs never has to change, which RN
  // requires), so they can't close over feedSource directly without
  // going stale the moment the tab is switched after first render.
  const feedSourceRef = useRef<FeedSource>(feedSource);
  React.useEffect(() => { feedSourceRef.current = feedSource; }, [feedSource]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Phase 10 P0 — distinguishes "the fetch actually failed" from "there's
  // genuinely nothing here yet," which used to render identically (both
  // just left `entries` empty). Reset to false at the start of every
  // fresh load attempt (the reload effect and handleRetry below) so a
  // stale error from a previous attempt never lingers after a successful
  // one, and left untouched by handleRefresh/handleLoadMore's own
  // failures — those already have their own established "keep whatever
  // was on screen and let the next natural retry handle it" behavior,
  // which this doesn't change.
  const [loadError, setLoadError] = useState(false);
  const [entries, setEntries] = useState<FeedEntry[]>([]);
  // Opaque page-boundary marker — this screen never inspects what's
  // inside it, just echoes back whatever the last fetch returned (see
  // lib/supabase.ts's FeedCursor). Following packs {score, id} into it;
  // For You packs {sessionId, rankPosition, id} (Phase 4's pagination
  // redesign — see supabase/sql/feed_for_you.sql's "PAGINATION DESIGN").
  // Because this state doesn't care which shape it's holding, switching
  // feedSource or resetting on refresh needs no source-specific branch
  // here at all — nulling it out is *both* "forget the old cursor" and,
  // for For You specifically, "the next fetch should start a brand-new
  // ranking snapshot," entirely as a side effect of how getForYouFeed
  // interprets a null cursor. Nothing in this file needed to change to
  // pick that up.
  const [nextCursor, setNextCursor] = useState<FeedCursor | null>(null);
  // Frozen for one scroll session — the exact ISO timestamp passed to
  // the server as "now". For Following (Phase 3 ranking), it pins the
  // recency component of a formula recomputed on every page. For You
  // (Phase 4) only actually consults this on the FIRST request of a
  // session, when it computes and persists that session's ranking
  // snapshot once — every later page of the same session reads the
  // stored snapshot and ignores this value entirely, but this screen
  // still always supplies it (see social.getForYouFeed's own comment for
  // why that's fine to do unconditionally). Reset to null to force a
  // fresh snapshot/ranking — only done on refresh (and implicitly, since
  // this state resets alongside nextCursor whenever feedSource changes).
  const [rankingNow, setRankingNow] = useState<string | null>(null);

  // Reported answers vanish from the feed immediately, client-side — no
  // refetch needed, and no wait for the admin queue to act (auto-hide only
  // kicks in at report_count >= 3 — see supabase/sql/reports.sql).
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  // Blocking a comment's author (CommentSection's onBlocked) drops every
  // entry by that user from this list immediately, not just their
  // comments — social.getFeed already excludes them server-side on the
  // NEXT fetch (see get_feed's redefinition in comments.sql), this is only
  // for what's already rendered in the current session.
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());
  const sessionBlockedIds = useBlockStore((s) => s.blockedIds);
  const sessionUnblockedIds = useBlockStore((s) => s.unblockedIds);

  // Guards a single in-flight "load next page" request — FlatList's
  // onEndReached can fire more than once before state updates land, and
  // this ref (unlike the loadingMore *state*) is readable synchronously
  // inside the same callback that's about to set it.
  const loadingMoreRef = useRef(false);

  // Feed view tracking (Phase 2) state — declared here, ahead of the
  // reload effect below that resets them on every user/feedSource
  // change, and the viewability callbacks further down that populate
  // them. See those callbacks' own comments for what each one means.
  const viewedIdsRef = useRef<Set<string>>(new Set());
  const skippedIdsRef = useRef<Set<string>>(new Set());
  const enteredAtRef = useRef<Map<string, number>>(new Map());

  const fetchPage = useCallback(
    async (
      cursor: FeedCursor | null,
      sessionNow: string | null
    ): Promise<{ items: FeedEntry[]; nextCursor: FeedCursor | null; rankingNow: string }> => {
      if (!user) return { items: [], nextCursor: null, rankingNow: sessionNow ?? new Date().toISOString() };
      const fetcher = feedSource === "for_you" ? social.getForYouFeed : social.getFeed;
      const { items, nextCursor: next, rankingNow: usedNow } = await fetcher(user.id, 20, cursor, sessionNow);
      return { items: items.map(toEntry), nextCursor: next, rankingNow: usedNow };
    },
    [user?.id, feedSource]
  );

  // Phase 10 P1 — "you have an unanswered Daily Question" banner (see
  // renderHeader below). Reuses questions.getDaily() (the same RPC
  // Heute itself calls) rather than a new endpoint — there is no
  // lighter-weight existing way to know today's 3 daily-question ids, and
  // answeredQuestionIds (already-shared auth-store state) is what
  // determines whether any of them is still open, exactly like Heute's
  // own hasAnsweredCurrent. Best-effort: any failure just hides the
  // banner rather than showing a broken CTA.
  const [hasUnansweredDaily, setHasUnansweredDaily] = useState(false);
  // Once-per-mount dedup for daily_question_cta_viewed — this is checked
  // on every focus (see the useFocusEffect below), and firing again each
  // time the player returns to this tab would be exactly the per-render/
  // per-visit spam the event is meant to avoid.
  const ctaViewedFiredRef = useRef(false);
  const checkDailyStatus = useCallback(async (isCancelled: () => boolean = () => false) => {
    if (!user) { setHasUnansweredDaily(false); return; }
    try {
      const daily = await questionsApi.getDaily();
      if (isCancelled()) return;
      const answered = useAuthStore.getState().answeredQuestionIds;
      // Per publication (lib/dailyAnswerGuard.ts): a question published again
      // on a later day is open again.
      const unanswered = daily.length > 0 && daily.some((q) => !hasAnsweredPublication(answered, q.id, q.daily_date));
      setHasUnansweredDaily(unanswered);
      if (unanswered && !ctaViewedFiredRef.current) {
        ctaViewedFiredRef.current = true;
        void trackEvent("daily_question_cta_viewed", { source: "feed" });
      }
    } catch {
      if (!isCancelled()) setHasUnansweredDaily(false);
    }
  }, [user?.id]);

  const handleDailyQuestionCta = useCallback(() => {
    void trackEvent("daily_question_cta_clicked", { source: "feed" });
    // Heute's own mount-fetch already resumes at the first unanswered
    // slot (app/(tabs)/index.tsx's fetchDailyQuestions) — no question id
    // to pass, the default tab route already lands correctly.
    router.push("/(tabs)");
  }, [router]);

  // Initial load / reload whenever the signed-in user OR the selected
  // feed source changes — always a fresh ranking snapshot (sessionNow:
  // null). Switching tabs is treated exactly like switching accounts:
  // the previous source's list, cursor, and view-tracking state are all
  // dropped rather than cached, so there is only ever one in-flight
  // notion of "the current feed" to reason about. `cancelled` guards
  // against a stale response (e.g. the user taps For You then
  // Following again before the first request resolves) overwriting
  // newer state.
  React.useEffect(() => {
    let cancelled = false;
    // A tab switch invalidates in-progress view-tracking state — an item
    // "entered" or "viewed" in the previous source's list means nothing
    // once that list is gone.
    viewedIdsRef.current = new Set();
    skippedIdsRef.current = new Set();
    enteredAtRef.current = new Map();
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setLoadError(false);
    if (!user) { setEntries([]); setNextCursor(null); setRankingNow(null); setLoading(false); return; }
    (async () => {
      setLoading(true);
      try {
        const page = await fetchPage(null, null);
        if (!cancelled) { setEntries(page.items); setNextCursor(page.nextCursor); setRankingNow(page.rankingNow); }
      } catch {
        if (!cancelled) { setEntries([]); setNextCursor(null); setLoadError(true); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id, feedSource, fetchPage]);

  // Phase 10 P0 — the empty-state's explicit "Retry" button (a genuine
  // fetch failure gets its own state now, see loadError above, and needs
  // its own way back rather than relying on the player noticing pull-to-
  // refresh exists). Deliberately the same shape as the reload effect
  // above rather than a shared helper — this one has no `cancelled` guard
  // since it's a direct user action, not a background effect that could
  // be superseded by a tab switch mid-flight.
  const handleRetry = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(false);
    try {
      const page = await fetchPage(null, null);
      setEntries(page.items);
      setNextCursor(page.nextCursor);
      setRankingNow(page.rankingNow);
    } catch {
      setEntries([]);
      setNextCursor(null);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [user, fetchPage]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      // Refresh always resets to the first page AND mints a fresh ranking
      // snapshot (sessionNow: null) — the simplest, safest way to
      // guarantee no duplicate/stale items across a refresh + load-more
      // sequence, and the one deliberate point where re-ranking with
      // up-to-date recency/engagement numbers is supposed to happen.
      const page = await fetchPage(null, null);
      setEntries(page.items);
      setNextCursor(page.nextCursor);
      setRankingNow(page.rankingNow);
    } catch {
      // keep whatever was already on screen
    } finally {
      setRefreshing(false);
    }
  }, [fetchPage]);

  const handleLoadMore = useCallback(async () => {
    if (loadingMoreRef.current || !nextCursor) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      // Reuses this session's frozen rankingNow — never mints a new one
      // mid-scroll (see the rankingNow state comment above).
      const page = await fetchPage(nextCursor, rankingNow);
      setEntries((prev) => {
        // Defensive de-dupe on top of the cursor's own guarantee — keyset
        // pagination shouldn't produce overlap, but a double-fired
        // onEndReached racing an in-flight request is exactly the kind of
        // thing that could otherwise slip a repeat item in.
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...page.items.filter((e) => !seen.has(e.id))];
      });
      setNextCursor(page.nextCursor);
    } catch {
      // Leave nextCursor as-is; the next onEndReached (or a manual pull)
      // will simply retry from the same page boundary.
    } finally {
      setLoadingMore(false);
      loadingMoreRef.current = false;
    }
  }, [fetchPage, nextCursor, rankingNow]);

  // feed_opened analytics event, fires on mount AND every time this tab
  // regains focus. The bell badge itself moved to components/
  // NotificationBell.tsx (shared across all five main tabs, UX revision
  // 2026-09-23) — it polls on its own via lib/useUnreadNotifications.ts's
  // own useFocusEffect, so it no longer needs a local fetch here.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void trackEvent("feed_opened", { source_tab: feedSource });
      checkDailyStatus(() => cancelled);
      return () => { cancelled = true; };
    }, [feedSource, checkDailyStatus])
  );

  // ── Feed view tracking ──────────────────────────────────────────
  // Two independent viewability configs, registered via
  // viewabilityConfigCallbackPairs (RN requires that array's identity to
  // stay stable across renders — built once via useRef below, which is
  // exactly why these callbacks read feedSourceRef.current rather than
  // closing over the feedSource state directly: a stable-identity
  // callback can't pick up a new value of a state variable after the
  // render it was created in):
  //
  //  - "enter/exit" (any visibility, no minimum time): tracks when an
  //    item first appears on screen at all, purely so a later exit can
  //    compute how long it was visible for and decide viewed vs. skipped.
  //  - "meaningful view" (>=50% visible for >=1s, RN's own
  //    minimumViewTime): the actual "the user looked at this" signal —
  //    fires feed_item_viewed exactly once per item per screen session
  //    and records the durable feed_impressions row.
  //
  // An item that entered but left before ever crossing the meaningful-
  // view threshold fires feed_item_skipped instead, once. Neither event
  // re-fires for the same item if it scrolls back into view again — and
  // switching tabs resets all three tracking sets (see the reload effect
  // above), so a tab switch always starts a fresh view-tracking session.
  const handleEnterExit = useCallback(({ changed }: { changed: ViewToken[] }) => {
    changed.forEach((v) => {
      const id = (v.item as FeedEntry | undefined)?.id;
      if (!id) return;
      if (v.isViewable) {
        if (!enteredAtRef.current.has(id)) enteredAtRef.current.set(id, Date.now());
        return;
      }
      const enteredAt = enteredAtRef.current.get(id);
      enteredAtRef.current.delete(id);
      if (enteredAt != null && !viewedIdsRef.current.has(id) && !skippedIdsRef.current.has(id)) {
        skippedIdsRef.current.add(id);
        void trackEvent("feed_item_skipped", {
          answer_id: id,
          dwell_ms: Date.now() - enteredAt,
          // Same FlatList index handleMeaningfulView records for
          // feed_item_viewed (see that function) — added so skips can
          // finally be broken down by position the same way views
          // already can (previously always absent; see
          // EFRED_PHASE_5_ANALYTICS_AUDIT's finding on this).
          rank_position: v.index ?? undefined,
          source_tab: feedSourceRef.current,
        });
      }
    });
  }, []);

  const handleMeaningfulView = useCallback(({ changed }: { changed: ViewToken[] }) => {
    changed.forEach((v) => {
      const id = (v.item as FeedEntry | undefined)?.id;
      if (!id || !v.isViewable || viewedIdsRef.current.has(id)) return;
      viewedIdsRef.current.add(id);
      // enteredAtRef is populated by the OTHER viewability config
      // (handleEnterExit above) — a much lower, no-minimum-time
      // threshold (>=1% visible, fires instantly). During fast
      // scrolling that tracker can flicker: an item can briefly drop
      // below 1% and get its enteredAt entry deleted, then cross back
      // above 1% moments before THIS callback fires, resetting
      // enteredAt to a timestamp very close to "now" — even though RN's
      // own tracking for *this* config (>=50% visible, continuously, for
      // >= MEANINGFUL_VIEW_MIN_MS) has already independently confirmed
      // the item has genuinely been meaningfully visible for at least
      // that long. Computing dwell from enteredAt alone can therefore
      // read as low as a few tens of milliseconds despite the event
      // only ever firing once the real elapsed time is >=1000ms — a
      // reproducible bug, not a hypothetical one (confirmed in
      // production analytics data, see EFRED_PHASE_5_ANALYTICS_AUDIT).
      //
      // RN's viewability API doesn't expose the exact moment THIS
      // config's own qualifying period began, only that it has already
      // been satisfied by the time the callback runs — so the most
      // accurate dwell we can report is the larger of the two lower
      // bounds we actually have: however long it's been since
      // enteredAt (which is sometimes right, sometimes an
      // underestimate), and the config's own guaranteed minimum. Never
      // the raw, potentially-reset enteredAt delta on its own.
      const enteredAt = enteredAtRef.current.get(id) ?? Date.now();
      const dwellMs = Math.max(Date.now() - enteredAt, MEANINGFUL_VIEW_MIN_MS);
      void trackEvent("feed_item_viewed", {
        answer_id: id,
        dwell_ms: dwellMs,
        rank_position: v.index ?? undefined,
        source_tab: feedSourceRef.current,
      });
      void social.recordFeedImpression(id);
    });
  }, []);

  const viewabilityConfigCallbackPairs = useRef([
    { viewabilityConfig: { itemVisiblePercentThreshold: 1, minimumViewTime: 0 }, onViewableItemsChanged: handleEnterExit },
    { viewabilityConfig: { itemVisiblePercentThreshold: 50, minimumViewTime: MEANINGFUL_VIEW_MIN_MS }, onViewableItemsChanged: handleMeaningfulView },
  ]).current;

  const visibleEntries = useMemo(
    // Blocks/unblocks made anywhere this session apply immediately
    // (lib/blocking.ts), on top of the ids fetched at load.
    () => entries.filter((e) => !hiddenIds.has(e.id)
      && !isUserBlocked(e.userId, blockedUserIds, { blockedIds: sessionBlockedIds, unblockedIds: sessionUnblockedIds })),
    [entries, hiddenIds, blockedUserIds, sessionBlockedIds, sessionUnblockedIds]
  );

  const handleOpenProfile = useCallback((userId: string) => {
    void trackEvent("profile_opened", { viewed_user_id: userId, source: "feed" });
    router.push(`/player/${userId}`);
  }, [router]);

  // Switching to the tab already showing is a no-op — avoids tearing
  // down/reloading the list (and re-firing feed_opened) for a tap that
  // changes nothing.
  const handleSwitchTab = useCallback((next: FeedSource) => {
    setFeedSource((current) => (current === next ? current : next));
  }, []);

  if (loading) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={Colors.accent} />
      </View>
    );
  }

  const renderHeader = () => (
    <View style={styles.header}>
      <View style={[styles.headerTop, flexRow(isRtl)]}>
        {/* Kartentisch pass — Feed left the tab bar and is reached from
            Heute once the day's cards are played, so it needs its own way
            back. Tabs keep their default "back goes to the first tab"
            behaviour, which is Heute — where this screen is opened from. */}
        <View style={[styles.titleWrap, flexRow(isRtl)]}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => (router.canGoBack() ? router.back() : router.navigate("/(tabs)"))}
            activeOpacity={0.7}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={t.feed.backToToday}
          >
            <Text style={styles.backChevron}>{isRtl ? "›" : "‹"}</Text>
          </TouchableOpacity>
          <Text style={[styles.title, isRtl && styles.rtl]} numberOfLines={1}>{t.feed.tableTitle}</Text>
        </View>
        <View style={[styles.headerBtns, flexRow(isRtl)]}>
          {/* Global notification entry point (UX revision, 2026-09-23) —
              same shared component every other main tab's header uses now,
              replacing this screen's own local unreadCount/badge. Default
              (non-compact) size to match the adjacent 34px search
              iconBtn below. */}
          <NotificationBell lang={lang} />
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => router.push("/search")}
            activeOpacity={0.7}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Text style={styles.iconBtnTxt}>🔍</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Compact segmented control — one connected pill, not two loose
          buttons, so the active source reads unambiguously at a glance
          without adding header height. */}
      <View style={[styles.segmented, flexRow(isRtl)]}>
        <TouchableOpacity
          style={[styles.segment, feedSource === "for_you" && styles.segmentActive]}
          onPress={() => handleSwitchTab("for_you")}
          activeOpacity={0.7}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Text style={[styles.segmentTxt, feedSource === "for_you" && styles.segmentTxtActive]} numberOfLines={1}>
            {t.feed.forYouTab}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.segment, feedSource === "following" && styles.segmentActive]}
          onPress={() => handleSwitchTab("following")}
          activeOpacity={0.7}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Text style={[styles.segmentTxt, feedSource === "following" && styles.segmentTxtActive]} numberOfLines={1}>
            {t.feed.followingTab}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Phase 10 P1 — the Feed-side half of the core-loop connection back
          to Heute (see checkDailyStatus above; Heute's own half is
          FeedDiscoverCard in app/(tabs)/index.tsx). A small text link, not
          a banner card — no fill/border, just an icon + link + chevron —
          and it appears once here, not repeated above every answer card. */}
      {hasUnansweredDaily && (
        <TouchableOpacity
          style={[styles.dailyLink, flexRow(isRtl)]}
          onPress={handleDailyQuestionCta}
          activeOpacity={0.7}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Text style={styles.dailyLinkIcon}>📝</Text>
          <Text style={[styles.dailyLinkTxt, isRtl && styles.rtl]}>{t.feed.dailyQuestionCta}</Text>
          <Text style={styles.dailyLinkChevron}>{isRtl ? "‹" : "›"}</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  const renderItem = ({ item: entry }: { item: FeedEntry }) => {
    const meta = entry.style && (entry.style as StyleKey) in StyleColors
      ? { emoji: STYLE_EMOJI[entry.style as StyleKey], color: StyleColors[entry.style as StyleKey] }
      : { emoji: "💭", color: Colors.muted };
    const styleLabel = entry.style
      ? (t.common.styles as Record<string, string>)[entry.style] ?? entry.style
      : "";
    const dateLabel = new Date(entry.created_at).toLocaleDateString(
      lang === "AR" ? "ar" : lang === "DE" ? "de" : "en",
      { day: "2-digit", month: "short" }
    );
    return (
      <View style={styles.card}>
        {/* 1. Author — the human behind the answer, first and foremost. */}
        <TouchableOpacity
          style={[styles.authorRow, flexRow(isRtl), isRtl && styles.authorRowRtl]}
          onPress={() => entry.userId && handleOpenProfile(entry.userId)}
          activeOpacity={0.7}
          disabled={!entry.userId}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Avatar uri={entry.avatarUrl} label={entry.username ?? "?"} size={32} />
          <Text style={[styles.username, isRtl && styles.rtl]} numberOfLines={1}>@{entry.username ?? "?"}</Text>
        </TouchableOpacity>

        {/* 2. Question — context for the answer below, visually quieter and
            clearly set apart (italic, muted, own left accent) so it never
            reads as a continuation of the answer itself. */}
        {entry.question && (
          <Text
            style={[
              styles.question,
              isRtl ? { borderRightWidth: 2, borderColor: Colors.border } : { borderLeftWidth: 2, borderColor: Colors.border },
              isRtl && styles.rtl,
            ]}
            numberOfLines={2}
          >
            {entry.question}
          </Text>
        )}

        {/* 3. Answer — the actual content; gets the most visual weight and
            room on the card, everything else stays smaller/quieter. */}
        <Text style={[styles.answer, isRtl && styles.rtl]}>{entry.text}</Text>

        {/* Low-weight answer metadata (style + date) — describes the
            answer, isn't a control, so it stays small and attached to it
            rather than competing with the engagement row below. */}
        <View style={[styles.answerMeta, flexRow(isRtl)]}>
          <View style={[styles.styleBadge, flexRow(isRtl), { backgroundColor: meta.color + "1A" }]}>
            <Text style={styles.styleBadgeEmoji}>{meta.emoji}</Text>
            {!!styleLabel && <Text style={[styles.styleBadgeTxt, { color: meta.color }]}>{styleLabel}</Text>}
          </View>
          <Text style={styles.date}>{dateLabel}</Text>
        </View>

        {/* 4. Reactions / comments — the engagement surface. */}
        <View style={styles.engagementWrap}>
          <ReactionBar answerId={entry.id} isRtl={isRtl} />
          <CommentSection
            answerId={entry.id}
            isRtl={isRtl}
            onBlocked={(uid) => setBlockedUserIds((prev) => new Set(prev).add(uid))}
          />
        </View>

        {/* 5. Secondary actions — last, smallest, quietest. This was
            previously named/styled as a leftover "gift" stub from an
            already-removed feature; it has always actually been the report
            action (flag icon, opens ReportModal below), just mislabeled —
            renamed here, not new functionality. */}
        {entry.userId !== user?.id && (
          <View style={[styles.secondaryRow, flexRow(isRtl)]}>
            {/* ⋯ -> Report / Block user (App Store Guideline 1.2). */}
            <ActionMenu
              compact
              isRtl={isRtl}
              accessibilityLabel={t.safety.moreActionsLabel}
              cancelLabel={t.safety.cancelAction}
              items={[
                { key: "report", label: `🚩 ${t.safety.reportAction}`, onPress: () => setReportingId(entry.id) },
                ...(canBlockUser(user?.id, entry.userId)
                  ? [{
                      key: "block",
                      label: `🚫 ${t.safety.blockUserBtn}`,
                      destructive: true,
                      onPress: () => confirmAndBlockUser({
                        userId: entry.userId!,
                        username: entry.username,
                        t,
                        onBlocked: (uid) => setBlockedUserIds((prev) => new Set(prev).add(uid)),
                      }),
                    }]
                  : []),
              ]}
            />
          </View>
        )}
      </View>
    );
  };

  // Phase 10 P0 — the three previously-identical causes of an empty list,
  // now told apart: no account (Feed is fully gated — see fetchPage's own
  // early return above), a genuine fetch failure (loadError), and a real
  // empty result (either tab). Order matters: a guest with a stale
  // loadError from a prior session should still see the guest explanation,
  // not the error one, since signing in is the actual fix either way.
  const renderEmptyState = () => {
    if (!user) {
      return (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyIcon}>🔒</Text>
          <Text style={[styles.emptyTitle, isRtl && styles.rtl]}>{t.feed.guestTitle}</Text>
          <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.feed.guestMsg}</Text>
          <TouchableOpacity
            style={styles.emptyCtaBtn}
            onPress={() => router.push("/(tabs)/profile")}
            activeOpacity={0.85}
          >
            <Text style={styles.emptyCtaTxt}>{t.home.createAccountCta}</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (loadError) {
      return (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyIcon}>⚠️</Text>
          <Text style={[styles.emptyTitle, isRtl && styles.rtl]}>{t.feed.errorTitle}</Text>
          <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.feed.errorMsg}</Text>
          {/* No inline busy state needed here: handleRetry's setLoading(true)
              immediately swaps this whole screen for the full-screen
              spinner above (this component only ever renders while
              loading is false), so a second in-button spinner would never
              actually be visible. */}
          <TouchableOpacity style={styles.emptyCtaBtn} onPress={handleRetry} activeOpacity={0.85}>
            <Text style={styles.emptyCtaTxt}>{t.feed.retryCta}</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (feedSource === "following") {
      return (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyIcon}>👥</Text>
          <Text style={[styles.emptyTitle, isRtl && styles.rtl]}>{t.feed.noFollowsTitle}</Text>
          <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.feed.noFollowsMsg}</Text>
          <TouchableOpacity
            style={styles.emptyCtaBtn}
            onPress={() => router.push("/search")}
            activeOpacity={0.85}
          >
            <Text style={styles.emptyCtaTxt}>{t.feed.discoverCta}</Text>
          </TouchableOpacity>
          {/* For You stays visible as an alternative — just a small text
              link, not a second full CTA button, and reuses the existing
              tab-switch handler (no new navigation/logic). */}
          <TouchableOpacity
            onPress={() => handleSwitchTab("for_you")}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={[styles.emptySecondaryLink, isRtl && styles.rtl]}>{t.feed.tryForYouCta}</Text>
          </TouchableOpacity>
        </View>
      );
    }
    // Empty For You — its own neutral state, deliberately not styled like
    // the error state above (no warning icon, no retry button).
    return (
      <View style={styles.emptyCard}>
        <Text style={styles.emptyIcon}>✨</Text>
        <Text style={[styles.emptyTitle, isRtl && styles.rtl]}>{t.feed.emptyForYouTitle}</Text>
        <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.feed.emptyForYou}</Text>
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <FlatList
        data={visibleEntries}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={renderEmptyState()}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footerLoading}>
              <ActivityIndicator size="small" color={Colors.accent} />
            </View>
          ) : null
        }
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.5}
        viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={Colors.accent}
            colors={[Colors.accent]}
            progressBackgroundColor={Colors.surface}
          />
        }
      />

      <ReportModal
        visible={!!reportingId}
        answerId={reportingId}
        onClose={() => setReportingId(null)}
        onReported={(answerId) => setHiddenIds((prev) => new Set(prev).add(answerId))}
        // Block entry point on answer cards (App Store readiness). A block
        // hides every loaded answer of that user right away; the next
        // fetch excludes them server-side (get_feed / get_for_you_feed).
        authorUserId={entries.find((e) => e.id === reportingId)?.userId ?? null}
        authorUsername={entries.find((e) => e.id === reportingId)?.username ?? null}
        onBlocked={(userId) => setHiddenIds((prev) => {
          const next = new Set(prev);
          entries.forEach((e) => { if (e.userId === userId) next.add(e.id); });
          return next;
        })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root:    { flex: 1, backgroundColor: Colors.bg },
  center:  { flex: 1, backgroundColor: Colors.bg, justifyContent: "center", alignItems: "center" },
  content: { paddingHorizontal: Spacing.md, paddingBottom: 40 },

  // Header — kept deliberately short: small title, one compact segmented
  // control, at most one small link row. No hero heading.
  header: { marginBottom: Spacing.md },
  headerTop: { alignItems: "center", justifyContent: "space-between", marginBottom: Spacing.md },
  titleWrap: { flex: 1, alignItems: "center", gap: Spacing.sm },
  title:  { flexShrink: 1, fontSize: 19, fontWeight: "800", color: Colors.text, letterSpacing: -0.3 },
  backChevron: { fontSize: 22, lineHeight: 24, fontWeight: "700", color: Colors.text, marginTop: -2 },
  headerBtns: { alignItems: "center", gap: Spacing.sm },
  iconBtn:    { width: 34, height: 34, borderRadius: 17, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, justifyContent: "center", alignItems: "center" },
  iconBtnTxt: { fontSize: 15 },

  // Segmented control — one connected pill (not two loose buttons) so the
  // active source reads as a single, unambiguous choice.
  segmented: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 3,
    marginBottom: Spacing.sm,
  },
  segment: { flex: 1, paddingVertical: 7, borderRadius: BorderRadius.full, alignItems: "center" },
  segmentActive: { backgroundColor: Colors.accent },
  segmentTxt: { ...Typography.body, fontWeight: "700", fontSize: 13, color: Colors.muted },
  segmentTxtActive: { color: "#fff" },

  // Daily-question link — a small text link back to Heute, not a banner:
  // no fill, no border, appears once in the header, never per-card.
  dailyLink: { alignItems: "center", gap: 6, paddingVertical: Spacing.xs },
  dailyLinkIcon: { fontSize: 14 },
  dailyLinkTxt: { ...Typography.caption, fontWeight: "700", color: Colors.accent, flexShrink: 1 },
  dailyLinkChevron: { fontSize: 14, color: Colors.accent },

  emptyCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    alignItems: "center",
    gap: Spacing.sm,
    marginTop: Spacing.xl,
  },
  emptyIcon: { fontSize: 36 },
  emptyTitle: { ...Typography.body, fontWeight: "800", color: Colors.text, textAlign: "center" },
  emptyTxt:  { ...Typography.body, color: Colors.muted, textAlign: "center" },
  emptyCtaBtn: {
    marginTop: Spacing.xs,
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  emptyCtaTxt: { ...Typography.body, fontWeight: "700", color: "#fff" },
  emptySecondaryLink: { ...Typography.caption, fontWeight: "700", color: Colors.accent, marginTop: Spacing.xs },

  footerLoading: { paddingVertical: Spacing.lg, alignItems: "center" },

  // Answer card — a flat, quiet surface (no border) so repeated down a
  // scrolling list it never competes with the content inside it.
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  authorRow: { alignItems: "center", gap: Spacing.sm, alignSelf: "flex-start", marginBottom: Spacing.sm },
  // P1.10 — flexRow(isRtl) on the row only flips its own children
  // (avatar/username order); alignSelf:"flex-start" above still pins the
  // whole row to the card's physical left in RTL, opposite edge from the
  // right-aligned question/answer text below it. This flips the row itself.
  authorRowRtl: { alignSelf: "flex-end" },
  username: { ...Typography.body, fontWeight: "700", color: Colors.text, flexShrink: 1 },

  // Question reads as context (quieter, italic, own accent bar), clearly
  // set apart from the answer directly below it. The accent bar's side is
  // computed per-render (see renderItem) — never a hardcoded left/right.
  question: {
    ...Typography.caption,
    color: Colors.muted,
    fontStyle: "italic",
    borderWidth: 0,
    paddingHorizontal: Spacing.sm,
    marginBottom: 6,
  },
  // The answer is the actual content — most visual weight on the card.
  answer: { ...Typography.body, color: Colors.text, fontWeight: "700", fontSize: 15, lineHeight: 21 },

  // Low-weight metadata attached to the answer (not a control), so it
  // stays small and close to it rather than reading as a toolbar.
  answerMeta: { alignItems: "center", gap: Spacing.sm, marginTop: Spacing.sm },
  styleBadge:      { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: BorderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  styleBadgeEmoji: { fontSize: 12 },
  styleBadgeTxt:   { fontSize: 11, fontWeight: "700" },
  date: { ...Typography.caption, color: Colors.muted },

  // Engagement surface (reactions + comments) — visually separated from
  // the answer/metadata above it by more room than anything else on the
  // card gets, so "content" and "engagement" read as distinct sections.
  engagementWrap: { marginTop: Spacing.md },

  // Secondary actions — last, smallest, quietest element on the card.
  secondaryRow: { justifyContent: "flex-end", marginTop: Spacing.xs },
  reportBtn:  { width: 28, height: 28, borderRadius: 14, backgroundColor: Colors.surfaceHigh, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: Colors.border },
  reportIcon: { fontSize: 13 },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
