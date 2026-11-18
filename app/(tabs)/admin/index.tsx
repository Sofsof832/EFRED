import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Modal,
  Switch,
  RefreshControl,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, CoupleColors, Spacing, Typography, BorderRadius, TextOnGold, type StyleKey } from "../../../constants/design";
import { useLangStore, useAuthStore, useProgressStore, type User } from "../../../store";
import { translations } from "../../../lib/i18n";
import { flexRow } from "../../../lib/rtl";
import { social, admin, auth, appConfig, submissions as submissionsApi, type PendingSubmission, type PendingReport, type AdminStats, type RecentSignup, type PushRegistrationLogRow } from "../../../lib/supabase";
import { Avatar } from "../../../components/Avatar";
import { Companion, CompanionEgg } from "../../../components/Companion";
import { companionForStyle, stageForStyleCount } from "../../../lib/companions";
import { ALL_ARENAS } from "../../../lib/regionalArenas";
import { showAlert, confirmAlert } from "../../../lib/alert";
import { AdminSuspensionsPanel } from "../../../components/AdminSuspensionsPanel";
import { AdminWorldDrafts } from "../../../components/AdminWorldDrafts";
import { AdminTwinPanel } from "../../../components/AdminTwinPanel";
import { SectionHeaderLine } from "../../../components/SectionHeaderLine";

type Section = "stats" | "questions" | "users" | "self" | "reports";

// Shared by every question shape the inline editor can open — the "Alle
// Fragen" list rows (AdminQuestion) and the "Tagesfrage" card
// (DailyQuestion) both satisfy this structurally, so handleStartEdit takes
// one instead of AdminQuestion specifically.
interface EditableQuestion {
  id: string;
  text_de: string;
  text_ar: string;
  text_en: string | null;
  category: string | null;
  tier: string;
  question_type: string;
}

interface AdminQuestion extends EditableQuestion {
  is_active: boolean;
  is_reviewed: boolean;
  updated_at: string;
  display_number: number;
}

interface DailyQuestion extends EditableQuestion {
  display_number: number;
  daily_slot: number;
  // Null while merely staged (admin_set_daily_slot) — only set once
  // admin_confirm_daily_questions has published it, and only ever equal
  // to today's date at that point (see supabase/sql/daily_confirm.sql).
  daily_date: string | null;
  // 'admin' = picked via this panel, 'auto' = filled in by
  // ensure_daily_questions() because the admin hadn't picked one (see
  // supabase/sql/daily_fallback.sql). Null never happens for a row with a
  // daily_slot, but the DB column itself is nullable.
  source: "admin" | "auto" | null;
  // supabase/sql/daily_five.sql: the card's lane topic, and the last day
  // of a current ("Aktuell") question. Absent on an older database.
  topic?: string | null;
  valid_until?: string | null;
}

// Same UTC-based "YYYY-MM-DD" convention as questions.getDaily()
// (lib/supabase.ts) — daily_date is stamped via current_date server-side,
// so this must match however that's compared there.
function todayStr(): string {
  return new Date().toISOString().split("T")[0];
}

// "vor 3 Std." on a signup row — same tiering as app/notifications.tsx's
// own formatRelativeTime, reusing that screen's notificationCenter labels
// (already localized DE/AR/EN) instead of duplicating them under `admin`.
function formatRelativeTime(dateStr: string, tc: typeof translations.DE.notificationCenter): string {
  const minutes = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (minutes < 1) return tc.justNowLabel;
  if (minutes < 60) return tc.minutesAgoLabel(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return tc.hoursAgoLabel(hours);
  return tc.daysAgoLabel(Math.floor(hours / 24));
}

// Label + color per push_registration_log.outcome (see supabase/sql/
// push_registration_log.sql for the full meaning of each value) — used by
// the "📡 Push-Registrierung" diagnostic list above. Falls back to the raw
// outcome string for any value this build doesn't recognize yet, rather
// than rendering nothing.
function pushOutcomeMeta(outcome: string, ta: typeof translations.DE.admin): { label: string; color: string } {
  switch (outcome) {
    case "granted_token_saved": return { label: ta.pushLogOutcomeGrantedTokenSaved, color: Colors.green };
    case "permission_denied": return { label: ta.pushLogOutcomePermissionDenied, color: Colors.pink };
    case "permission_dismissed": return { label: ta.pushLogOutcomePermissionDismissed, color: Colors.amber };
    case "token_call_threw": return { label: ta.pushLogOutcomeTokenCallThrew, color: Colors.pink };
    case "db_write_failed": return { label: ta.pushLogOutcomeDbWriteFailed, color: Colors.pink };
    case "unsupported_platform": return { label: ta.pushLogOutcomeUnsupportedPlatform, color: Colors.muted };
    default: return { label: outcome, color: Colors.muted };
  }
}

// 3 cards a day, or 5 once the admin flips the switch below the slots
// (admin_set_daily_slot_count, supabase/sql/daily_five.sql).
type DailySlot = 1 | 2 | 3 | 4 | 5;
const slotsFor = (count: 3 | 5): DailySlot[] => (count === 5 ? [1, 2, 3, 4, 5] : [1, 2, 3]);
const emptySlots = (count: number): (DailyQuestion | null)[] => Array.from({ length: count }, () => null);

type QuestionTier = "junior" | "standard" | "adult";
const QUESTION_TIERS: QuestionTier[] = ["junior", "standard", "adult"];

// question_type — see supabase/sql/question_types.sql +
// question_types_v2_enum.sql. 'hypothetical' first (the original, still
// by far the largest pool), then the 7 original new types, then the 2
// question_types_v2 types, each in the order they were introduced in.
type QuestionType = "hypothetical" | "confession" | "memory" | "dilemma" | "hot_take" | "prediction" | "persuade" | "superlative" | "judgment" | "perspective";
const QUESTION_TYPES: QuestionType[] = ["hypothetical", "confession", "memory", "dilemma", "hot_take", "prediction", "persuade", "superlative", "judgment", "perspective"];

interface QuestionEditForm {
  text_de: string;
  text_ar: string;
  text_en: string;
  category: string;
  tier: QuestionTier;
  question_type: QuestionType;
}

// "all" and "couple" are local sentinels, not real questions.category
// values — "couple" matches any of the couple_* categories (see
// coupleCategoryForRound in lib/couple.ts), which lib/arenas.ts
// deliberately excludes from ARENAS since they only ever apply to Couple
// mode, never to Home/Solo/Party arena selection. Every other id here
// comes straight from ARENAS so category ids/names have one source of
// truth.
type CategoryFilterId = "all" | "couple" | "community" | (string & {});

type QuestionSort = "category" | "updated_at" | "created_at";

// 'community' (approved question submissions) lives outside ARENAS
// entirely — see lib/arenas.ts's own comment on why it's excluded from
// the player-facing list — so it needs its own admin-only color pair here,
// same as couple mode's CoupleColors.
const COMMUNITY_COLORS: [string, string] = ["#B45309", "#F59E0B"];

interface UserSearchResult {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  level: number | null;
}

interface UserStats {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  xp: number;
  level: number;
  total_answers: number;
  total_wins: number;
}

// This screen is only reachable at all when currentUser.isAdmin is true
// (the tab itself is hidden otherwise — see app/(tabs)/_layout.tsx), but
// every mutation here is re-checked server-side regardless: is_admin() is
// evaluated fresh, from the DB, inside each RPC (see
// supabase/sql/admin_setup.sql) — this screen's own gating is only ever a
// convenience, never the actual authorization boundary.
export default function AdminScreen() {
  const insets = useSafeAreaInsets();
  const { lang } = useLangStore();
  const t = translations[lang];
  const isRtl = lang === "AR";
  const currentUser = useAuthStore((s) => s.user);
  const clearAnsweredQuestionIds = useAuthStore((s) => s.clearAnsweredQuestionIds);
  const removeAnsweredQuestionIds = useAuthStore((s) => s.removeAnsweredQuestionIds);

  const [section, setSection] = useState<Section>("stats");

  // ── 📊 Übersicht (stat grid + recent signups) ────────────────
  // Loaded on mount regardless of which tab is active, same as
  // Vorschläge/Meldungen below — this is the default landing view, so it
  // shouldn't wait on a tab switch to fetch anything.
  const [statsData, setStatsData] = useState<AdminStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [signups, setSignups] = useState<RecentSignup[]>([]);
  const [signupsLoading, setSignupsLoading] = useState(true);
  // "📡 Push-Registrierung" diagnostic list — see get_recent_push_
  // registration_log in supabase/sql/push_registration_log.sql. Shows what
  // requestPermissionAndEnable (lib/notifications.ts) actually did on real
  // testers' devices, including the outcomes that used to just vanish into
  // a swallowed console.error on TestFlight builds with no crash reporting.
  const [pushLog, setPushLog] = useState<PushRegistrationLogRow[]>([]);
  const [pushLogLoading, setPushLogLoading] = useState(true);
  const [refreshingOverview, setRefreshingOverview] = useState(false);

  const loadStats = async () => {
    try {
      const row = await admin.getAdminStats();
      setStatsData(row);
    } catch (err) {
      // Most likely cause: supabase/sql/admin_stats.sql hasn't been run
      // yet against this DB — logged so that's diagnosable from the
      // console instead of just the generic failure text on screen.
      console.error("[Admin] getAdminStats failed:", err);
      setStatsData(null);
    }
  };

  const loadSignups = async () => {
    try {
      const rows = await admin.getRecentSignups(20);
      setSignups(rows);
    } catch (err) {
      console.error("[Admin] getRecentSignups failed:", err);
      setSignups([]);
    }
  };

  const loadPushLog = async () => {
    try {
      const rows = await admin.getRecentPushRegistrationLog(50);
      setPushLog(rows);
    } catch (err) {
      // Most likely cause: supabase/sql/push_registration_log.sql hasn't
      // been run yet against this DB — same diagnosability reasoning as
      // loadStats above.
      console.error("[Admin] getRecentPushRegistrationLog failed:", err);
      setPushLog([]);
    }
  };

  useEffect(() => {
    (async () => {
      setStatsLoading(true);
      await loadStats();
      setStatsLoading(false);
    })();
    (async () => {
      setSignupsLoading(true);
      await loadSignups();
      setSignupsLoading(false);
    })();
    (async () => {
      setPushLogLoading(true);
      await loadPushLog();
      setPushLogLoading(false);
    })();
  }, []);

  const handleRefreshOverview = async () => {
    setRefreshingOverview(true);
    await Promise.all([loadStats(), loadSignups(), loadPushLog()]);
    setRefreshingOverview(false);
  };

  // ── Tagesfragen (3 or 5 daily slots) ─────────────────────────
  // Indexed by slot - 1 (slot 1 -> index 0, etc.); null means the admin
  // hasn't picked a question for that slot yet. dailySlotCount is the
  // server switch (get_app_config) — 3 on a database without daily_five.sql.
  const [dailySlotCount, setDailySlotCount] = useState<3 | 5>(3);
  const [dailySlots, setDailySlots] = useState<(DailyQuestion | null)[]>(() => emptySlots(3));
  const [switchingSlotCount, setSwitchingSlotCount] = useState(false);
  const [dailyLoading, setDailyLoading] = useState(true);
  // Which slot (1-5) currently has a "Neue Frage wählen" fetch in
  // flight — null when none does.
  const [pickingSlot, setPickingSlot] = useState<DailySlot | null>(null);
  const [confirmingDaily, setConfirmingDaily] = useState(false);
  const allDailySlotsPicked = dailySlots.every((q) => q !== null);
  // All currently-picked questions share today's daily_date — the exact
  // condition questions.getDaily() (lib/supabase.ts) requires to actually
  // serve them on Home/Heute. Re-picking any one slot after confirming
  // clears that slot's daily_date (see admin_set_daily_slot in
  // supabase/sql/daily_confirm.sql), flipping this back to false until
  // the admin confirms again.
  const dailyConfirmedToday = allDailySlotsPicked && dailySlots.every((q) => q!.daily_date === todayStr());

  const loadDailyQuestions = async () => {
    setDailyLoading(true);
    // Never throws — falls back to 3 cards.
    const { daily_slot_count: count } = await appConfig.get();
    setDailySlotCount(count);
    try {
      const rows = await admin.getDailyQuestions();
      const bySlot = emptySlots(count);
      (rows ?? []).forEach((r: any) => {
        if (r.daily_slot >= 1 && r.daily_slot <= count) bySlot[r.daily_slot - 1] = r as DailyQuestion;
      });
      setDailySlots(bySlot);
    } catch {
      setDailySlots(emptySlots(count));
    } finally {
      setDailyLoading(false);
    }
  };

  useEffect(() => { loadDailyQuestions(); }, []);

  const handlePickNewForSlot = async (slot: DailySlot) => {
    setPickingSlot(slot);
    try {
      // Same rule as the automatic fill: cards 1-3 draw from their lane
      // (current questions first), 4 Meinung, 5 Geschichte.
      const candidateId = await admin.pickDailyCandidate(slot);
      if (!candidateId) {
        showAlert("", t.admin.noCandidateQuestions);
        return;
      }
      await admin.setDailySlot(slot, candidateId);
      await loadDailyQuestions();
    } catch {
      showAlert("", t.admin.setDailyQuestionFailed);
    } finally {
      setPickingSlot(null);
    }
  };

  // The 3 / 5 cards switch (admin_set_daily_slot_count): moves today's
  // questions along and fills the new slots right away. Only switch to 5
  // once every device has the app update — an older app shows "Fragen
  // kommen bald" on any day that doesn't have exactly 3 cards.
  const handleSwitchSlotCount = (next: 3 | 5) => {
    if (next === dailySlotCount || switchingSlotCount) return;
    confirmAlert({
      title: t.adminFive.modeConfirmTitle(next),
      message: next === 5 ? t.adminFive.modeConfirmMsgFive : t.adminFive.modeConfirmMsgThree,
      confirmLabel: next === 5 ? t.adminFive.modeFive : t.adminFive.modeThree,
      cancelLabel: t.adminFive.cancelBtn,
      onConfirm: async () => {
        setSwitchingSlotCount(true);
        try {
          await admin.setDailySlotCount(next);
          showAlert("", t.adminFive.modeChanged(next));
        } catch {
          showAlert("", t.adminFive.modeFailed);
        } finally {
          await loadDailyQuestions();
          setSwitchingSlotCount(false);
        }
      },
    });
  };

  // Publishes whichever questions currently sit in the slots — the one
  // action that actually makes them appear on Home/Heute (see
  // admin_confirm_daily_questions in supabase/sql/daily_confirm.sql).
  // Idempotent: safe to tap again to republish the same 3 questions on a
  // later day, or after swapping a slot.
  const handleConfirmDaily = async () => {
    if (!allDailySlotsPicked || confirmingDaily) return;
    setConfirmingDaily(true);
    try {
      await admin.confirmDailyQuestions();
      await loadDailyQuestions();
      showAlert("", t.admin.confirmDailySuccessMsg);
    } catch {
      showAlert("", t.admin.confirmDailyFailedMsg);
    } finally {
      setConfirmingDaily(false);
    }
  };

  // ── "🔄 Neue Runde starten" ──────────────────────────────────
  // Unblocks testing: lets the admin re-answer today's 3 daily questions
  // without waiting for the next calendar day. Narrower than "Meine
  // Antworten löschen" (self tab below) — only clears the admin's own
  // answers for TODAY'S 3 confirmed daily-slot question ids, both in the
  // DB (admin_reset_daily_answers) and this device's local
  // answeredQuestionIds cache, leaving every other answer (bonus rounds,
  // past days) untouched. Only enabled once dailyConfirmedToday is true —
  // resetting staged-but-unconfirmed slots wouldn't affect what Home/Heute
  // actually serves anyway.
  const [resettingDaily, setResettingDaily] = useState(false);
  const handleResetDailyRound = () => {
    if (!currentUser || !dailyConfirmedToday || resettingDaily) return;
    const todaysQuestionIds = dailySlots.filter((q): q is DailyQuestion => q !== null).map((q) => q.id);
    confirmAlert({
      title: t.admin.resetDailyConfirmTitle,
      message: t.admin.resetDailyConfirmMsg,
      confirmLabel: t.admin.resetDailyBtn,
      cancelLabel: t.admin.cancel,
      destructive: true,
      onConfirm: async () => {
        setResettingDaily(true);
        try {
          await admin.resetDailyAnswers(todaysQuestionIds);
          removeAnsweredQuestionIds(todaysQuestionIds);
          showAlert("", t.admin.resetDailySuccessMsg);
        } catch (err: any) {
          console.error("[Admin] resetDailyAnswers failed:", err);
          showAlert("Fehler", err?.message ?? t.admin.resetDailyFailedMsg);
        } finally {
          setResettingDaily(false);
        }
      },
    });
  };

  // ── Alle Fragen ──────────────────────────────────────────────
  const QUESTIONS_PAGE_SIZE = 100;
  const [questionQuery, setQuestionQuery] = useState("");
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [loadingMoreQuestions, setLoadingMoreQuestions] = useState(false);
  // A page shorter than QUESTIONS_PAGE_SIZE means that was the last page —
  // simple range-pagination, no separate count(*) query needed.
  const [hasMoreQuestions, setHasMoreQuestions] = useState(false);
  const [deletingQuestionId, setDeletingQuestionId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterId>("all");
  const [typeFilter, setTypeFilter] = useState<QuestionType | "all">("all");
  const [onlyUnreviewed, setOnlyUnreviewed] = useState(false);
  const [markingReviewedId, setMarkingReviewedId] = useState<string | null>(null);
  // Catalog-wide "X von Y geprüft (Z%)" line — independent of search/
  // category/type/pagination, see admin.getQuestionReviewStats.
  const [reviewStats, setReviewStats] = useState<{ total: number; reviewed: number } | null>(null);
  const questionDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshReviewStats = async () => {
    try {
      setReviewStats(await admin.getQuestionReviewStats());
    } catch {
      // Non-critical overview stat — leave whatever was there (or null).
    }
  };

  const [questionSort, setQuestionSort] = useState<QuestionSort>("category");

  // "Jump to #N" — separate from the text search box above; undefined =
  // nothing typed yet, null = searched but no match, otherwise the row.
  const [numberQuery, setNumberQuery] = useState("");
  const [numberResult, setNumberResult] = useState<AdminQuestion | null | undefined>(undefined);
  const [numberSearching, setNumberSearching] = useState(false);
  const numberDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (section !== "questions") return;
    if (numberDebounceRef.current) clearTimeout(numberDebounceRef.current);
    const trimmed = numberQuery.trim();
    if (!trimmed) { setNumberResult(undefined); setNumberSearching(false); return; }
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n <= 0) { setNumberResult(null); setNumberSearching(false); return; }
    setNumberSearching(true);
    numberDebounceRef.current = setTimeout(async () => {
      try {
        const row = await admin.getQuestionByNumber(n);
        setNumberResult((row as AdminQuestion | null) ?? null);
      } catch {
        setNumberResult(null);
      } finally {
        setNumberSearching(false);
      }
    }, 300);
    return () => { if (numberDebounceRef.current) clearTimeout(numberDebounceRef.current); };
  }, [section, numberQuery]);

  // ── Daily-slot picker modal ("🔍 Frage suchen") — a real browsable
  // alternative to the 🎲 random-reroll button above: search by text or
  // jump straight to a display_number, then tap a row to stage it into
  // this slot via the SAME admin.setDailySlot RPC the random button uses
  // (it already accepts any question_id, not just random ones).
  const [pickerSlot, setPickerSlot] = useState<DailySlot | null>(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerResults, setPickerResults] = useState<AdminQuestion[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerNumberQuery, setPickerNumberQuery] = useState("");
  const [pickerNumberResult, setPickerNumberResult] = useState<AdminQuestion | null | undefined>(undefined);
  const [pickerNumberSearching, setPickerNumberSearching] = useState(false);
  const [settingPickedQuestion, setSettingPickedQuestion] = useState(false);
  const pickerDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pickerNumberDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openPicker = (slot: DailySlot) => {
    setPickerSlot(slot);
    setPickerQuery("");
    setPickerResults([]);
    setPickerNumberQuery("");
    setPickerNumberResult(undefined);
  };
  const closePicker = () => setPickerSlot(null);

  useEffect(() => {
    if (pickerSlot == null) return;
    if (pickerDebounceRef.current) clearTimeout(pickerDebounceRef.current);
    setPickerLoading(true);
    pickerDebounceRef.current = setTimeout(async () => {
      try {
        const rows = await admin.listQuestions({ search: pickerQuery, category: "all", sort: "category", offset: 0, limit: 40 });
        setPickerResults((rows ?? []) as AdminQuestion[]);
      } catch {
        setPickerResults([]);
      } finally {
        setPickerLoading(false);
      }
    }, 300);
    return () => { if (pickerDebounceRef.current) clearTimeout(pickerDebounceRef.current); };
  }, [pickerSlot, pickerQuery]);

  useEffect(() => {
    if (pickerSlot == null) return;
    if (pickerNumberDebounceRef.current) clearTimeout(pickerNumberDebounceRef.current);
    const trimmed = pickerNumberQuery.trim();
    if (!trimmed) { setPickerNumberResult(undefined); setPickerNumberSearching(false); return; }
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n <= 0) { setPickerNumberResult(null); setPickerNumberSearching(false); return; }
    setPickerNumberSearching(true);
    pickerNumberDebounceRef.current = setTimeout(async () => {
      try {
        const row = await admin.getQuestionByNumber(n);
        setPickerNumberResult((row as AdminQuestion | null) ?? null);
      } catch {
        setPickerNumberResult(null);
      } finally {
        setPickerNumberSearching(false);
      }
    }, 300);
    return () => { if (pickerNumberDebounceRef.current) clearTimeout(pickerNumberDebounceRef.current); };
  }, [pickerSlot, pickerNumberQuery]);

  const handlePickerSelect = async (q: AdminQuestion) => {
    if (pickerSlot == null || settingPickedQuestion) return;
    setSettingPickedQuestion(true);
    try {
      await admin.setDailySlot(pickerSlot, q.id);
      await loadDailyQuestions();
      closePicker();
    } catch {
      showAlert("", t.admin.pickerSettingFailedMsg);
    } finally {
      setSettingPickedQuestion(false);
    }
  };

  // ── Vorschläge (community question submissions) ─────────────
  // Lives inside the "questions" section (not its own top-level Section)
  // specifically so a just-approved submission can be prepended straight
  // into `questions` above — "the question appears immediately in the
  // list below" only works if both lists are on screen together.
  const [pendingSubmissions, setPendingSubmissions] = useState<PendingSubmission[]>([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(true);
  const [approveModal, setApproveModal] = useState<{ id: string; showAuthor: boolean } | null>(null);
  const [approveBusy, setApproveBusy] = useState(false);
  const [rejectModal, setRejectModal] = useState<{ id: string; note: string } | null>(null);
  const [rejectBusy, setRejectBusy] = useState(false);

  const loadSubmissions = async () => {
    setSubmissionsLoading(true);
    try {
      const rows = await submissionsApi.getPending();
      setPendingSubmissions(rows);
    } catch {
      setPendingSubmissions([]);
    } finally {
      setSubmissionsLoading(false);
    }
  };

  useEffect(() => { loadSubmissions(); }, []);

  const handleApproveConfirm = async () => {
    if (!approveModal) return;
    setApproveBusy(true);
    try {
      const newQuestion = await submissionsApi.approve(approveModal.id, approveModal.showAuthor);
      setPendingSubmissions((prev) => prev.filter((s) => s.id !== approveModal.id));
      setQuestions((prev) => [{ ...newQuestion, is_active: newQuestion.is_active } as AdminQuestion, ...prev]);
      setApproveModal(null);
    } catch {
      showAlert("", t.admin.approveFailedMsg);
    } finally {
      setApproveBusy(false);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectModal) return;
    setRejectBusy(true);
    try {
      await submissionsApi.reject(rejectModal.id, rejectModal.note.trim());
      setPendingSubmissions((prev) => prev.filter((s) => s.id !== rejectModal.id));
      setRejectModal(null);
    } catch {
      showAlert("", t.admin.rejectFailedMsg);
    } finally {
      setRejectBusy(false);
    }
  };

  // ── 🚩 Meldungen (reported answers) ──────────────────────────
  const [pendingReports, setPendingReports] = useState<PendingReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  // The report currently mid-action (dismiss or remove) — disables just
  // that report's own two buttons, same idiom as approveBusy/rejectBusy
  // but per-row since either button on any row can be tapped independently.
  const [reviewingReportId, setReviewingReportId] = useState<string | null>(null);

  const loadReports = async () => {
    setReportsLoading(true);
    try {
      const rows = await admin.getPendingReports();
      setPendingReports(rows);
    } catch {
      setPendingReports([]);
    } finally {
      setReportsLoading(false);
    }
  };

  useEffect(() => { loadReports(); }, []);

  const handleReviewReport = async (reportId: string, action: "dismiss" | "remove") => {
    if (reviewingReportId) return;
    setReviewingReportId(reportId);
    try {
      await admin.reviewReport(reportId, action);
      setPendingReports((prev) => prev.filter((r) => r.id !== reportId));
    } catch {
      showAlert("", action === "dismiss" ? t.admin.reportsDismissFailedMsg : t.admin.reportsRemoveFailedMsg);
    } finally {
      setReviewingReportId(null);
    }
  };

  // Suspend the author of a reported answer (supabase/sql/user_suspension.sql)
  // — the RPC resolves the author from the report, no user id in the UI.
  // Content removal stays a separate decision ("Entfernen" above).
  const handleSuspendAuthor = (reportId: string) => {
    if (reviewingReportId) return;
    confirmAlert({
      title: t.safety.adminSuspendConfirmTitle,
      message: t.safety.adminSuspendConfirmMsg,
      confirmLabel: t.safety.adminSuspendBtn,
      cancelLabel: t.common.endRoomConfirmCancel,
      destructive: true,
      onConfirm: async () => {
        setReviewingReportId(reportId);
        try {
          const suspended = await admin.suspendReportAuthor(reportId);
          showAlert("", suspended ? t.safety.adminSuspendedToast : t.safety.adminSuspendNotPossibleMsg);
        } catch {
          showAlert("", t.safety.adminSuspendFailedMsg);
        } finally {
          setReviewingReportId(null);
        }
      },
    });
  };

  const langKey = lang.toLowerCase() as "de" | "ar" | "en";

  // "Alle" first, then every real Arena (skipping "mixed" — a client-only
  // sentinel for "no filter" elsewhere, not an actual questions.category
  // value), then "Paar-Modus" and "Community" last — both live outside
  // ARENAS entirely (couple_* categories belong only to Couple mode;
  // 'community' is assigned only by admin_approve_submission at approval
  // time and is deliberately excluded from the player-facing ARENAS list
  // until it clears the minimum-question threshold, see lib/arenas.ts —
  // but admins still need to find already-approved community questions
  // regardless of that threshold).
  const categoryChips = [
    { id: "all" as CategoryFilterId, label: t.admin.allCategory, icon: "🗂️", colors: [Colors.surfaceHigh, Colors.muted] as [string, string] },
    ...ALL_ARENAS.filter((a) => a.id !== "mixed").map((a) => ({
      id: a.id as CategoryFilterId,
      label: a.names[langKey],
      icon: a.icon,
      colors: a.colors,
    })),
    { id: "couple" as CategoryFilterId, label: t.admin.coupleModeCategory, icon: "💞", colors: [CoupleColors.from, CoupleColors.to] as [string, string] },
    { id: "community" as CategoryFilterId, label: t.admin.communityCategory, icon: "💡", colors: COMMUNITY_COLORS },
  ];

  // Badge info for a question's category tag — an Arena color/name when
  // the category matches ARENAS, the couple-mode gradient/name for any
  // couple_* category, the community gradient/name for 'community', or a
  // plain fallback for anything else (e.g. the schema default 'general').
  const categoryBadge = (category: string | null) => {
    if (category?.startsWith("couple_")) {
      return { label: t.admin.coupleModeCategory, colors: [CoupleColors.from, CoupleColors.to] as [string, string] };
    }
    if (category === "community") {
      return { label: t.admin.communityCategory, colors: COMMUNITY_COLORS };
    }
    const arena = ALL_ARENAS.find((a) => a.id === category);
    if (arena) return { label: arena.names[langKey], colors: arena.colors };
    return null;
  };

  // question_type -> translated label, for the edit-form picker, the
  // filter chip row, and the small type tag on question rows.
  const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
    hypothetical: t.admin.typeHypothetical,
    confession:   t.admin.typeConfession,
    memory:       t.admin.typeMemory,
    dilemma:      t.admin.typeDilemma,
    hot_take:     t.admin.typeHotTake,
    prediction:   t.admin.typePrediction,
    persuade:     t.admin.typePersuade,
    superlative:  t.admin.typeSuperlative,
    judgment:     t.admin.typeJudgment,
    perspective:  t.admin.typePerspective,
  };
  // Falls back to the 'hypothetical' label (not the raw value) for any
  // falsy/unrecognized input — e.g. a just-approved community submission
  // spread straight from admin_approve_submission's RETURNING columns
  // (question_submissions.sql, unchanged by this feature) has no
  // question_type field at all client-side yet, even though the row it
  // points at already got the DB column's 'hypothetical' default. Falling
  // back to the raw string would render the literal word "undefined".
  const questionTypeLabel = (qt: string | undefined | null): string =>
    QUESTION_TYPE_LABELS[qt as QuestionType] ?? t.admin.typeHypothetical;

  // Re-fetches page 1 from scratch whenever the search text or category
  // chip changes — both are server-side filters (lib/supabase.ts's
  // admin.listQuestions), so switching category never has to wait on (or
  // filter down) a full 700+-row client-side list.
  useEffect(() => {
    if (section !== "questions") return;
    if (questionDebounceRef.current) clearTimeout(questionDebounceRef.current);
    setQuestionsLoading(true);
    questionDebounceRef.current = setTimeout(async () => {
      try {
        const rows = await admin.listQuestions({
          search: questionQuery,
          category: categoryFilter,
          question_type: typeFilter,
          sort: questionSort,
          offset: 0,
          limit: QUESTIONS_PAGE_SIZE,
          onlyUnreviewed,
        });
        setQuestions((rows ?? []) as AdminQuestion[]);
        setHasMoreQuestions((rows?.length ?? 0) === QUESTIONS_PAGE_SIZE);
      } catch {
        setQuestions([]);
        setHasMoreQuestions(false);
      } finally {
        setQuestionsLoading(false);
      }
    }, 300);
    return () => { if (questionDebounceRef.current) clearTimeout(questionDebounceRef.current); };
  }, [section, questionQuery, categoryFilter, typeFilter, questionSort, onlyUnreviewed]);

  // Fires once per entry into the questions tab (not on every filter
  // change like the effect above) — this is a catalog-wide figure, not
  // scoped to whatever's currently filtered/paginated.
  useEffect(() => {
    if (section !== "questions") return;
    refreshReviewStats();
  }, [section]);

  const handleLoadMoreQuestions = async () => {
    setLoadingMoreQuestions(true);
    try {
      const rows = await admin.listQuestions({
        search: questionQuery,
        category: categoryFilter,
        question_type: typeFilter,
        onlyUnreviewed,
        sort: questionSort,
        offset: questions.length,
        limit: QUESTIONS_PAGE_SIZE,
      });
      setQuestions((prev) => [...prev, ...((rows ?? []) as AdminQuestion[])]);
      setHasMoreQuestions((rows?.length ?? 0) === QUESTIONS_PAGE_SIZE);
    } catch {
      // Leave the list and button as-is so the admin can just tap again.
    } finally {
      setLoadingMoreQuestions(false);
    }
  };

  const handleDeleteQuestion = (q: AdminQuestion) => {
    // confirmAlert, not Alert.alert directly — react-native-web's
    // Alert.alert is a total no-op (see lib/alert.ts), so on web the
    // confirm dialog never appeared and this destructive callback (the
    // actual delete_question RPC call) never ran. Same bug as
    // handleDeleteSelf originally had.
    confirmAlert({
      title: t.admin.deleteQuestionConfirmTitle,
      message: t.admin.deleteQuestionConfirmMsg(q.text_de),
      confirmLabel: t.admin.deleteBtn,
      cancelLabel: t.admin.cancel,
      destructive: true,
      onConfirm: async () => {
        setDeletingQuestionId(q.id);
        try {
          await admin.deleteQuestion(q.id);
          // Soft delete (is_active -> false server-side) — keep the row
          // visible with the "Inaktiv" badge (see the !q.is_active render
          // below) instead of removing it from the list, matching how
          // listQuestions() deliberately returns inactive rows too.
          setQuestions((prev) => prev.map((x) => (x.id === q.id ? { ...x, is_active: false } : x)));
        } catch {
          showAlert("", t.admin.deleteQuestionFailed);
        } finally {
          setDeletingQuestionId(null);
        }
      },
    });
  };

  const handleMarkReviewed = async (q: AdminQuestion) => {
    setMarkingReviewedId(q.id);
    try {
      await admin.markReviewed(q.id);
      setQuestions((prev) => prev.map((x) => (x.id === q.id ? { ...x, is_reviewed: true } : x)));
      refreshReviewStats();
    } catch {
      showAlert("", t.admin.markReviewedFailed);
    } finally {
      setMarkingReviewedId(null);
    }
  };

  // Card ids whose 3 stacked language texts are expanded past 2 lines —
  // tapping the text block toggles all three at once.
  const [expandedQuestionIds, setExpandedQuestionIds] = useState<Set<string>>(new Set());
  const toggleExpanded = (id: string) =>
    setExpandedQuestionIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // ── Inline question editing ────────────────────────────────────
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<QuestionEditForm | null>(null);
  const [savingQuestion, setSavingQuestion] = useState(false);

  const handleStartEdit = (q: EditableQuestion) => {
    setEditingQuestionId(q.id);
    setEditForm({
      text_de: q.text_de,
      text_ar: q.text_ar,
      text_en: q.text_en ?? "",
      category: q.category ?? "general",
      tier: (QUESTION_TIERS as string[]).includes(q.tier) ? (q.tier as QuestionTier) : "standard",
      question_type: (QUESTION_TYPES as string[]).includes(q.question_type) ? (q.question_type as QuestionType) : "hypothetical",
    });
  };

  const handleCancelEdit = () => {
    setEditingQuestionId(null);
    setEditForm(null);
  };

  const handleSaveEdit = async (questionId: string) => {
    if (!editForm) return;
    setSavingQuestion(true);
    try {
      const text_en = editForm.text_en.trim() === "" ? null : editForm.text_en;
      await admin.updateQuestion(questionId, {
        text_de: editForm.text_de,
        text_ar: editForm.text_ar,
        text_en,
        category: editForm.category,
        tier: editForm.tier,
        question_type: editForm.question_type,
      });
      // Patch the row in place instead of re-fetching — a full reload would
      // also reset search/category/pagination state for no reason. Patches
      // both the list and whichever Tagesfragen slot holds this question
      // (or both at once — it's a normal row too).
      const patch = {
        text_de: editForm.text_de, text_ar: editForm.text_ar, text_en,
        category: editForm.category, tier: editForm.tier, question_type: editForm.question_type,
      };
      // admin_update_question also flips is_reviewed to true server-side
      // (supabase/sql/question_review_flag.sql) — mirror that only on the
      // AdminQuestion list, since DailyQuestion has no is_reviewed field.
      setQuestions((prev) => prev.map((x) => (x.id === questionId ? { ...x, ...patch, is_reviewed: true } : x)));
      setDailySlots((prev) => prev.map((q) => (q && q.id === questionId ? { ...q, ...patch } : q)));
      refreshReviewStats();
      setEditingQuestionId(null);
      setEditForm(null);
    } catch {
      showAlert("", t.admin.updateQuestionFailed);
    } finally {
      setSavingQuestion(false);
    }
  };

  // Shared by both edit entry points (the "Alle Fragen" list rows and the
  // "Tagesfrage" card) — only `editForm` state and `questionId` (for the
  // save call) differ per caller, everything else is generic.
  const renderQuestionEditForm = (questionId: string) => {
    if (!editForm) return null;
    return (
      <View style={styles.editForm}>
        <Text style={[styles.editLabel, isRtl && styles.rtl]}>{t.admin.textDeLabel}</Text>
        <TextInput
          style={[styles.input, styles.editTextArea, isRtl && styles.rtl]}
          value={editForm.text_de}
          onChangeText={(v) => setEditForm((f) => (f ? { ...f, text_de: v } : f))}
          multiline
        />

        <Text style={[styles.editLabel, isRtl && styles.rtl]}>{t.admin.textArLabel}</Text>
        <TextInput
          style={[styles.input, styles.editTextArea, styles.rtl]}
          value={editForm.text_ar}
          onChangeText={(v) => setEditForm((f) => (f ? { ...f, text_ar: v } : f))}
          multiline
        />

        <Text style={[styles.editLabel, isRtl && styles.rtl]}>{t.admin.textEnLabel}</Text>
        <TextInput
          style={[styles.input, styles.editTextArea]}
          value={editForm.text_en}
          onChangeText={(v) => setEditForm((f) => (f ? { ...f, text_en: v } : f))}
          multiline
        />

        <Text style={[styles.editLabel, isRtl && styles.rtl]}>{t.admin.categoryLabel}</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.chipRow, flexRow(isRtl)]}
        >
          {ALL_ARENAS.filter((a) => a.id !== "mixed").map((a) => {
            const active = editForm.category === a.id;
            return (
              <TouchableOpacity
                key={a.id}
                style={[
                  styles.chip,
                  { borderColor: active ? a.colors[1] : a.colors[0] + "55" },
                  active && { backgroundColor: a.colors[0] + "33" },
                ]}
                onPress={() => setEditForm((f) => (f ? { ...f, category: a.id } : f))}
                activeOpacity={0.8}
              >
                <Text style={styles.chipEmoji}>{a.icon}</Text>
                <Text style={[styles.chipTxt, active && { color: a.colors[1] }]} numberOfLines={1}>
                  {a.names[langKey]}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <Text style={[styles.editLabel, isRtl && styles.rtl]}>{t.admin.questionTypeLabel}</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.chipRow, flexRow(isRtl)]}
        >
          {QUESTION_TYPES.map((qt) => {
            const active = editForm.question_type === qt;
            return (
              <TouchableOpacity
                key={qt}
                style={[styles.tierChip, active && styles.tierChipOn]}
                onPress={() => setEditForm((f) => (f ? { ...f, question_type: qt } : f))}
                activeOpacity={0.8}
              >
                <Text style={[styles.tierChipTxt, active && styles.tierChipTxtOn]}>{questionTypeLabel(qt)}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <Text style={[styles.editLabel, isRtl && styles.rtl]}>{t.admin.tierLabel}</Text>
        <View style={[styles.tierRow, flexRow(isRtl)]}>
          {QUESTION_TIERS.map((tr) => {
            const active = editForm.tier === tr;
            const label = tr === "junior" ? t.admin.tierJunior : tr === "standard" ? t.admin.tierStandard : t.admin.tierAdult;
            return (
              <TouchableOpacity
                key={tr}
                style={[styles.tierChip, active && styles.tierChipOn]}
                onPress={() => setEditForm((f) => (f ? { ...f, tier: tr } : f))}
                activeOpacity={0.8}
              >
                <Text style={[styles.tierChipTxt, active && styles.tierChipTxtOn]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={[styles.editActions, flexRow(isRtl)]}>
          <TouchableOpacity
            style={[styles.secondaryBtn, styles.editCancelBtn]}
            onPress={handleCancelEdit}
            disabled={savingQuestion}
            activeOpacity={0.8}
          >
            <Text style={styles.secondaryBtnTxt}>{t.admin.cancel}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.saveBtn}
            onPress={() => handleSaveEdit(questionId)}
            disabled={savingQuestion}
            activeOpacity={0.85}
          >
            {savingQuestion
              ? <ActivityIndicator size="small" color="#fff" />
              : <Text style={styles.saveBtnTxt}>{t.admin.saveBtn}</Text>}
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // Shared by the main "Alle Fragen" list and the number-search result
  // panel above it — a found-by-number question renders identically to a
  // normal list row (same badges, same edit/delete actions), just with a
  // highlighted border so it's obviously the match rather than the first
  // row of a coincidentally-reset list.
  const renderQuestionCard = (q: AdminQuestion, opts?: { highlighted?: boolean }) => {
    const badge = categoryBadge(q.category);
    const isEditing = editingQuestionId === q.id;
    const isExpanded = expandedQuestionIds.has(q.id);
    const clampLines = isExpanded ? undefined : 2;
    // Only shown while actually sorted by "Neueste Änderung" — otherwise
    // every card would carry a timestamp that has nothing to do with why
    // it's positioned where it is.
    const updatedLabel = questionSort === "updated_at"
      ? new Date(q.updated_at).toLocaleString(
          lang === "AR" ? "ar" : lang === "EN" ? "en" : "de",
          { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }
        )
      : null;
    return (
      <View key={q.id} style={[styles.card, opts?.highlighted && styles.cardHighlighted]}>
        <View style={[styles.cardHeaderRow, flexRow(isRtl)]}>
          <View style={styles.numberBadge}>
            <Text style={styles.numberBadgeTxt}>#{q.display_number}</Text>
          </View>
          {updatedLabel && (
            <Text style={styles.updatedAtTxt} numberOfLines={1}>{t.admin.updatedAtLabel(updatedLabel)}</Text>
          )}
        </View>
        <View style={[styles.cardTop, flexRow(isRtl)]}>
          <View style={styles.cardBody}>
            <TouchableOpacity
              style={styles.langStack}
              onPress={() => toggleExpanded(q.id)}
              activeOpacity={0.7}
            >
              <View style={styles.langRow}>
                <Text style={styles.langFlag}>🇩🇪</Text>
                <Text style={styles.langTxt} numberOfLines={clampLines}>{q.text_de}</Text>
              </View>
              <View style={[styles.langRow, styles.langRowRtl]}>
                <Text style={styles.langFlag}>🇸🇦</Text>
                <Text style={[styles.langTxt, styles.rtl]} numberOfLines={clampLines}>{q.text_ar}</Text>
              </View>
              <View style={styles.langRow}>
                <Text style={styles.langFlag}>🇬🇧</Text>
                <Text style={[styles.langTxt, !q.text_en && styles.langTxtMuted]} numberOfLines={clampLines}>
                  {q.text_en ?? "—"}
                </Text>
              </View>
            </TouchableOpacity>
            <View style={[styles.tagRow, flexRow(isRtl)]}>
              {badge ? (
                <View style={[styles.categoryTag, { backgroundColor: badge.colors[0] + "33", borderColor: badge.colors[1] }]}>
                  <Text style={[styles.categoryTagTxt, { color: badge.colors[1] }]}>{badge.label}</Text>
                </View>
              ) : (
                <View style={styles.tag}><Text style={styles.tagTxt}>{q.category ?? "—"}</Text></View>
              )}
              <View style={styles.tag}><Text style={styles.tagTxt}>{q.tier}</Text></View>
              <View style={styles.typeTag}><Text style={styles.typeTagTxt}>{questionTypeLabel(q.question_type)}</Text></View>
              {!q.is_active && (
                <View style={styles.inactiveTag}><Text style={styles.inactiveTagTxt}>{t.admin.inactiveBadge}</Text></View>
              )}
              {q.is_reviewed && (
                <View style={styles.reviewedTag}><Text style={styles.reviewedTagTxt}>✅ {t.admin.reviewedBadge}</Text></View>
              )}
            </View>
          </View>
          <View style={styles.cardActions}>
            <TouchableOpacity
              style={styles.editBtn}
              onPress={() => (isEditing ? handleCancelEdit() : handleStartEdit(q))}
              activeOpacity={0.8}
            >
              <Text style={styles.editBtnTxt}>✏️ {t.admin.editBtn}</Text>
            </TouchableOpacity>
            {!q.is_reviewed && (
              <TouchableOpacity
                style={styles.markReviewedBtn}
                onPress={() => handleMarkReviewed(q)}
                disabled={markingReviewedId === q.id}
                activeOpacity={0.8}
              >
                {markingReviewedId === q.id
                  ? <ActivityIndicator size="small" color={Colors.green} />
                  : <Text style={styles.markReviewedBtnTxt}>✅ {t.admin.markReviewedBtn}</Text>}
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={() => handleDeleteQuestion(q)}
              disabled={deletingQuestionId === q.id}
              activeOpacity={0.8}
            >
              {deletingQuestionId === q.id
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.deleteBtnTxt}>{t.admin.deleteBtn}</Text>}
            </TouchableOpacity>
          </View>
        </View>

        {isEditing && renderQuestionEditForm(q.id)}
      </View>
    );
  };

  // Compact tappable row for the daily-slot picker modal — no edit/delete,
  // just enough to identify the question and stage it.
  const renderPickerRow = (q: AdminQuestion) => (
    <TouchableOpacity
      key={q.id}
      style={styles.pickerRow}
      onPress={() => handlePickerSelect(q)}
      disabled={settingPickedQuestion}
      activeOpacity={0.8}
    >
      <View style={styles.numberBadge}>
        <Text style={styles.numberBadgeTxt}>#{q.display_number}</Text>
      </View>
      <View style={styles.pickerRowText}>
        <Text style={styles.pickerRowTxt} numberOfLines={1}>{q.text_de}</Text>
        <Text style={[styles.pickerRowTxt, styles.rtl]} numberOfLines={1}>{q.text_ar}</Text>
      </View>
      <Text style={styles.pickerSelectTxt}>{t.admin.pickerSelectBtn}</Text>
    </TouchableOpacity>
  );

  // ── Nutzer-Suche ─────────────────────────────────────────────
  const [userQuery, setUserQuery] = useState("");
  const [userResults, setUserResults] = useState<UserSearchResult[]>([]);
  const [userSearchLoading, setUserSearchLoading] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserStats | null>(null);
  const [selectedUserLoading, setSelectedUserLoading] = useState(false);
  const [clearLocalBusy, setClearLocalBusy] = useState(false);
  const [deleteDbBusy, setDeleteDbBusy] = useState(false);
  const [resetPasswordBusy, setResetPasswordBusy] = useState(false);
  const userDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (section !== "users") return;
    if (userDebounceRef.current) clearTimeout(userDebounceRef.current);
    const q = userQuery.trim();
    if (!q) { setUserResults([]); setUserSearchLoading(false); return; }
    setUserSearchLoading(true);
    userDebounceRef.current = setTimeout(async () => {
      try {
        const rows = await social.searchUsers(q, null, 20);
        setUserResults((rows ?? []) as UserSearchResult[]);
      } catch {
        setUserResults([]);
      } finally {
        setUserSearchLoading(false);
      }
    }, 300);
    return () => { if (userDebounceRef.current) clearTimeout(userDebounceRef.current); };
  }, [section, userQuery]);

  const handleSelectUser = async (u: UserSearchResult) => {
    setSelectedUserLoading(true);
    setSelectedUser(null);
    try {
      const stats = await admin.getUserStats(u.id);
      setSelectedUser(stats as UserStats | null);
    } finally {
      setSelectedUserLoading(false);
    }
  };

  // answeredQuestionIds is this device's own local cache — it can only
  // ever reflect whichever account is signed in here, not an arbitrary
  // searched user's device. Only meaningful (and only enabled) when the
  // admin searched up their own account; see selfIntro/selfDeleteBtn below
  // for the always-applicable self case.
  const handleClearLocal = () => {
    if (!selectedUser || selectedUser.id !== currentUser?.id) return;
    setClearLocalBusy(true);
    clearAnsweredQuestionIds();
    setClearLocalBusy(false);
    showAlert("", t.admin.deleteDone);
  };

  const handleDeleteDb = (u: UserStats) => {
    // confirmAlert, not Alert.alert directly — react-native-web's
    // Alert.alert is a total no-op (see lib/alert.ts), so on web the
    // confirm dialog never appeared and this destructive callback never
    // ran. Same bug already fixed for handleDeleteSelf/handleDeleteQuestion.
    confirmAlert({
      title: t.admin.deleteAnswersConfirmTitle,
      message: t.admin.deleteAnswersConfirmMsg(u.username),
      confirmLabel: t.admin.deleteBtn,
      cancelLabel: t.admin.cancel,
      destructive: true,
      onConfirm: async () => {
        setDeleteDbBusy(true);
        try {
          // deleteUserAnswersDB only deletes u's answer rows — it
          // deliberately does NOT zero their xp/level/streak_days/
          // total_answers (unlike deleteOwnAnswersDB, used for "Meine
          // Antworten löschen"): those numbers are real history on
          // someone else's account, not test data, so they're left as
          // whatever the DB actually has. Re-fetching afterward is just
          // to make sure the admin UI's card reflects that DB truth (in
          // case an admin action elsewhere already changed it), not to
          // display a reset.
          await admin.deleteUserAnswersDB(u.id);
          try {
            const refreshed = await admin.getUserStats(u.id);
            if (refreshed) setSelectedUser(refreshed as UserStats);
          } catch (refreshErr) {
            console.warn("[Admin] post-delete getUserStats refresh failed:", refreshErr);
          }
          showAlert("", t.admin.deleteDone);
        } catch {
          showAlert("", t.admin.deleteAnswersFailed);
        } finally {
          setDeleteDbBusy(false);
        }
      },
    });
  };

  // ── Passwort zurücksetzen (admin-triggered) ──────────────────
  // Admins never see or set a password directly — Supabase Auth doesn't
  // expose stored passwords, by design. This only ever triggers the same
  // reset email the self-service "Passwort vergessen" flow sends, via the
  // admin-reset-password Edge Function (service-role only — auth.users.email
  // isn't readable from client code, see that function's header comment).
  // "lookup" resolves the email up front purely so the confirm dialog can
  // say who it's actually being sent to; "send" is the real action and
  // re-resolves the email server-side rather than trusting this one back.
  const handleResetPassword = async (u: UserStats) => {
    setResetPasswordBusy(true);
    let email: string;
    try {
      email = await admin.resetPasswordLookup(u.id);
    } catch {
      setResetPasswordBusy(false);
      showAlert("", t.admin.resetPasswordLookupFailedMsg);
      return;
    }
    setResetPasswordBusy(false);

    // confirmAlert, not Alert.alert directly — react-native-web's
    // Alert.alert is a total no-op (see lib/alert.ts); every other
    // confirm-before-acting admin action in this file already learned that
    // the hard way (handleDeleteDb/handleDeleteSelf above).
    confirmAlert({
      title: t.admin.resetPasswordConfirmTitle,
      message: t.admin.resetPasswordConfirmMsg(email),
      confirmLabel: t.admin.resetPasswordBtn,
      cancelLabel: t.admin.cancel,
      onConfirm: async () => {
        setResetPasswordBusy(true);
        try {
          await admin.resetPasswordSend(u.id);
          showAlert("", t.admin.resetPasswordSuccessMsg(email));
        } catch {
          showAlert("", t.admin.resetPasswordFailedMsg);
        } finally {
          setResetPasswordBusy(false);
        }
      },
    });
  };

  // ── Meine Antworten löschen ──────────────────────────────────
  const [selfBusy, setSelfBusy] = useState(false);
  // Live count so the admin can actually see the reset take effect (goes
  // to 0 right after handleDeleteSelf below finishes) instead of just
  // trusting the confirmation alert.
  const answeredCount = useAuthStore((s) => s.answeredQuestionIds.length);

  const handleDeleteSelf = () => {
    if (!currentUser) {
      // If currentUser is somehow null/stale here (e.g. session hasn't
      // rehydrated), the button would otherwise look like it did nothing.
      showAlert("", t.admin.deleteAnswersFailed);
      return;
    }
    // confirmAlert, not Alert.alert directly: react-native-web's
    // Alert.alert is a total no-op (see lib/alert.ts), so on web the
    // confirm dialog never appeared and this destructive callback (the
    // actual delete logic) never ran — that was the real bug, not
    // anything server-side.
    confirmAlert({
      title: t.admin.deleteAnswersConfirmTitle,
      message: t.admin.selfDeleteConfirmMsg,
      confirmLabel: t.admin.deleteBtn,
      cancelLabel: t.admin.cancel,
      destructive: true,
      onConfirm: async () => {
        setSelfBusy(true);
        try {
          // admin_delete_own_answers (not admin_delete_user_answers) —
          // always auth.uid() server-side, no target param — because this
          // one ALSO zeros xp/level/streak_days/total_answers/win_streak.
          // admin_delete_user_answers alone (delete-only) would leave
          // those columns at their old values, so a re-fetch afterward
          // would pull the stale numbers right back instead of agreeing
          // with the local zero-out below (see supabase/sql/
          // admin_delete_own_answers.sql for why: no AFTER DELETE trigger
          // recomputes them, and xp also comes from voting/winning, not
          // just answering, so there's nothing to recompute from anyway).
          await admin.deleteOwnAnswersDB();

          // Zero the local store immediately so the screen doesn't wait on
          // a round trip to stop showing stale XP/level/answers. reset()
          // alone already zeros everything including streakLastDate, but
          // setFromDB's streakLastDate param falls back to whatever's
          // already in the store when omitted (see useProgressStore.
          // setFromDB in store/index.ts) — passing null explicitly here
          // keeps this line correct on its own even if the reset() call
          // above it is ever removed or reordered, instead of silently
          // depending on that ordering.
          useProgressStore.getState().reset();
          useProgressStore.getState().setFromDB(0, 1, 0, 0, null);
          // ...clear this device's local answered-question cache (lives in
          // useAuthStore, not useProgressStore) so today's questions
          // become answerable again — also flips pendingAnswersReset
          // (store/index.ts) so an already-mounted Home/Heute screen
          // resets its own local phase/dailyIndex too.
          clearAnsweredQuestionIds();

          // ...then re-fetch from Supabase to confirm the store actually
          // matches the DB — safe now that admin_delete_own_answers zeroed
          // xp/level/streak_days/total_answers server-side too, so this
          // reads back 0 rather than reverting the zero-out above.
          try {
            const fresh = await auth.getUser();
            if (fresh) {
              useAuthStore.getState().setUser(fresh as User);
              useProgressStore.getState().setFromDB(
                fresh.xp, fresh.level, fresh.streak_days, fresh.total_answers,
                fresh.streak_last ?? null, fresh.win_streak ?? undefined
              );
            }
          } catch (syncErr) {
            // Best-effort — the local zero-out above already reflects the
            // successful delete; a failed re-sync here just means the next
            // natural sync (app restart, next login) catches up instead.
            console.warn("[Admin] post-delete auth.getUser() resync failed:", syncErr);
          }

          showAlert("", t.admin.deleteDone);
        } catch (err: any) {
          // Shows the exact error (e.g. "Forbidden: admin only") instead
          // of a generic message — was previously swallowed silently.
          console.error("[Admin] deleteOwnAnswersDB failed:", err);
          const detail = err?.message ?? JSON.stringify(err);
          showAlert("Fehler", detail);
        } finally {
          setSelfBusy(false);
        }
      },
    });
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          section === "stats"
            ? <RefreshControl refreshing={refreshingOverview} onRefresh={handleRefreshOverview} tintColor={Colors.accent} />
            : undefined
        }
      >
        <Text style={[styles.title, isRtl && styles.rtl]}>🛡️ {t.admin.title}</Text>

        {/* EFRED Plus: unlock it for players (app/admin-plus.tsx) */}
        <TouchableOpacity
          onPress={() => router.push("/admin-plus")}
          activeOpacity={0.8}
          style={{ alignSelf: isRtl ? "flex-end" : "flex-start", backgroundColor: Colors.goldDim, borderColor: Colors.gold, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, marginBottom: 8 }}
        >
          <Text style={{ color: Colors.text, fontWeight: "800" }}>{t.plus.adminEntry}</Text>
        </TouchableOpacity>

        {/* Segmented control — horizontally scrollable, not flex-equal-width:
            going from 4 to 5 tabs (adding "stats") would otherwise clip
            "📊 Übersicht"/"Meine Antworten" on narrow screens. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.segmentPill, flexRow(isRtl)]}
        >
          {(["stats", "questions", "users", "self", "reports"] as Section[]).map((s) => (
            <TouchableOpacity
              key={s}
              onPress={() => setSection(s)}
              style={[styles.segmentBtn, section === s && styles.segmentBtnOn]}
              activeOpacity={0.75}
            >
              <Text style={[styles.segmentTxt, section === s && styles.segmentTxtOn]} numberOfLines={1}>
                {s === "stats" ? t.admin.statsTab
                  : s === "questions" ? t.admin.questionsTab
                  : s === "users" ? t.admin.usersTab
                  : s === "self" ? t.admin.selfTab
                  : t.admin.reportsTab}
              </Text>
              {s === "reports" && pendingReports.length > 0 && (
                <View style={[styles.tabBadge, isRtl && styles.tabBadgeRtl]}>
                  <Text style={styles.tabBadgeTxt}>{pendingReports.length}</Text>
                </View>
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* ── 📊 Übersicht ── */}
        {section === "stats" && (
          <View>
            <View style={[styles.overviewHeaderRow, flexRow(isRtl)]}>
              <SectionHeaderLine emoji="📊" label={t.admin.statsSectionTitle} color={Colors.purple} isRtl={isRtl} style={styles.overviewHeaderLine} />
              <TouchableOpacity
                style={styles.overviewRefreshBtn}
                onPress={handleRefreshOverview}
                disabled={refreshingOverview}
                activeOpacity={0.8}
              >
                {refreshingOverview
                  ? <ActivityIndicator size="small" color={Colors.accent} />
                  : <Text style={styles.overviewRefreshBtnTxt}>🔄 {t.admin.refreshBtn}</Text>}
              </TouchableOpacity>
            </View>

            {statsLoading ? (
              <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
            ) : !statsData ? (
              <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.admin.statsLoadFailedMsg}</Text>
            ) : (
              <View style={[styles.overviewGrid, flexRow(isRtl)]}>
                {([
                  { icon: "👥", value: statsData.total_users, label: t.admin.statTotalUsers, color: Colors.purple },
                  { icon: "🆕", value: statsData.new_users_24h, label: t.admin.statNewUsers24h, color: Colors.green },
                  { icon: "📈", value: statsData.new_users_7d, label: t.admin.statNewUsers7d, color: Colors.teal },
                  { icon: "🔥", value: statsData.active_users_24h, label: t.admin.statActiveUsers24h, color: Colors.blue },
                  {
                    icon: "✍️",
                    value: statsData.answers_today_daily + statsData.answers_today_party,
                    label: t.admin.statAnswersToday,
                    color: Colors.amber,
                    sub: t.admin.statAnswersTodayBreakdown(statsData.answers_today_daily, statsData.answers_today_party),
                  },
                  {
                    icon: "🎉",
                    value: statsData.active_rooms,
                    label: t.admin.statActiveRooms,
                    color: Colors.pink,
                    sub: t.admin.statActiveRoomsPlayers(statsData.players_in_rooms),
                  },
                ] as const).map((card, i) => (
                  <LinearGradient
                    key={i}
                    colors={[card.color + "33", Colors.surfaceHigh]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[styles.overviewCard, { borderColor: card.color + "55" }]}
                  >
                    <Text style={styles.overviewCardIcon}>{card.icon}</Text>
                    <Text style={[styles.overviewCardVal, { color: card.color }]}>{card.value}</Text>
                    <Text style={[styles.overviewCardLabel, isRtl && styles.rtl]}>{card.label}</Text>
                    {"sub" in card && card.sub && (
                      <Text style={[styles.overviewCardSub, isRtl && styles.rtl]} numberOfLines={1}>{card.sub}</Text>
                    )}
                  </LinearGradient>
                ))}
              </View>
            )}

            <SectionHeaderLine emoji="🆕" label={t.admin.signupsTitle} color={Colors.green} isRtl={isRtl} style={styles.overviewHeaderLine} />

            {signupsLoading ? (
              <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
            ) : signups.length === 0 ? (
              <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.admin.signupsEmpty}</Text>
            ) : (
              <View style={styles.list}>
                {signups.map((u) => (
                  <View key={u.id} style={[styles.signupRow, flexRow(isRtl)]}>
                    <Avatar uri={u.avatar_url} label={u.username} size={36} />
                    <View style={styles.signupMeta}>
                      <View style={[styles.signupTopRow, flexRow(isRtl)]}>
                        <Text style={[styles.username, styles.signupUsernameTxt]} numberOfLines={1}>@{u.username}</Text>
                        <Text style={styles.signupTime}>{formatRelativeTime(u.created_at, t.notificationCenter)}</Text>
                      </View>
                      <View style={[styles.signupBottomRow, flexRow(isRtl)]}>
                        <Text style={styles.signupLevelTxt}>{t.share.levelBadge(u.level)}</Text>
                        <View style={[styles.signupBadge, u.has_answered ? styles.signupBadgeAnswered : styles.signupBadgeUnanswered]}>
                          <Text style={[styles.signupBadgeTxt, u.has_answered ? styles.signupBadgeTxtAnswered : styles.signupBadgeTxtUnanswered]}>
                            {u.has_answered ? t.admin.signupAnsweredBadge : t.admin.signupNotAnsweredBadge}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* ── 📡 Push-Registrierung diagnostic log — see
                get_recent_push_registration_log in supabase/sql/
                push_registration_log.sql. Every branch of
                requestPermissionAndEnable (lib/notifications.ts) writes a
                row here, including the ones that used to just be a
                swallowed console.error — this is how a failure on a real
                tester's device becomes visible without asking them to
                relay logs. */}
            <SectionHeaderLine emoji="📡" label={t.admin.pushLogSectionTitle} color={Colors.blue} isRtl={isRtl} style={styles.overviewHeaderLine} />

            {pushLogLoading ? (
              <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
            ) : pushLog.length === 0 ? (
              <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.admin.pushLogEmpty}</Text>
            ) : (
              <View style={styles.list}>
                {pushLog.map((row) => {
                  const meta = pushOutcomeMeta(row.outcome, t.admin);
                  return (
                    <View key={row.id} style={styles.pushLogRow}>
                      <View style={[styles.pushLogTopRow, flexRow(isRtl)]}>
                        <View style={[styles.pushLogUserRow, flexRow(isRtl)]}>
                          <Text style={styles.username} numberOfLines={1}>@{row.username}</Text>
                          <Text style={styles.pushLogPlatformTxt}>{row.platform}</Text>
                        </View>
                        <Text style={styles.pushLogTime}>{formatRelativeTime(row.created_at, t.notificationCenter)}</Text>
                      </View>
                      <View style={[styles.pushLogBadge, { backgroundColor: meta.color + "22", borderColor: meta.color }]}>
                        <Text style={[styles.pushLogBadgeTxt, { color: meta.color }]}>{meta.label}</Text>
                      </View>
                      {row.error_text && (
                        <Text style={[styles.pushLogErrorTxt, isRtl && styles.rtl]} numberOfLines={2}>{row.error_text}</Text>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* ── Alle Fragen ── */}
        {section === "questions" && (
          <View>
            {/* ── Vorschläge (community submissions) ── */}
            <View style={styles.submissionsCard}>
              <View style={[styles.submissionsHeader, flexRow(isRtl)]}>
                <Text style={[styles.dailyTitle, isRtl && styles.rtl]}>{t.admin.submissionsTitle}</Text>
                {pendingSubmissions.length > 0 && (
                  <View style={styles.submissionsBadge}>
                    <Text style={styles.submissionsBadgeTxt}>{pendingSubmissions.length}</Text>
                  </View>
                )}
              </View>

              {submissionsLoading ? (
                <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
              ) : pendingSubmissions.length === 0 ? (
                <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.admin.submissionsEmpty}</Text>
              ) : (
                pendingSubmissions.map((sub) => {
                  const companion = sub.dominant_style ? companionForStyle(sub.dominant_style as StyleKey) : null;
                  const companionStage = stageForStyleCount(sub.dominant_style_count ?? 0);
                  const badge = categoryBadge(sub.category);
                  const dateLabel = new Date(sub.created_at).toLocaleDateString(
                    lang === "AR" ? "ar" : lang === "EN" ? "en" : "de",
                    { day: "2-digit", month: "short", year: "numeric" }
                  );
                  return (
                    <View key={sub.id} style={styles.submissionCard}>
                      <View style={[styles.submissionSubmitterRow, flexRow(isRtl)]}>
                        <Avatar uri={sub.avatar_url} label={sub.username} size={28} />
                        <Text style={styles.submissionUsername} numberOfLines={1}>@{sub.username}</Text>
                        <View style={styles.submissionCompanionWrap} pointerEvents="none">
                          {companion ? (
                            <Companion type={companion.id} stage={companionStage} size={26} />
                          ) : (
                            <CompanionEgg size={26} />
                          )}
                        </View>
                      </View>

                      <View style={styles.langStack}>
                        <View style={styles.langRow}>
                          <Text style={styles.langFlag}>🇩🇪</Text>
                          <Text style={[styles.langTxt, !sub.text_de && styles.langTxtMuted]}>
                            {sub.text_de ?? "—"}
                          </Text>
                        </View>
                        <View style={[styles.langRow, styles.langRowRtl]}>
                          <Text style={styles.langFlag}>🇸🇦</Text>
                          <Text style={[styles.langTxt, styles.rtl, !sub.text_ar && styles.langTxtMuted]}>
                            {sub.text_ar ?? "—"}
                          </Text>
                        </View>
                        <View style={styles.langRow}>
                          <Text style={styles.langFlag}>🇬🇧</Text>
                          <Text style={[styles.langTxt, !sub.text_en && styles.langTxtMuted]}>
                            {sub.text_en ?? "—"}
                          </Text>
                        </View>
                      </View>

                      {badge && (
                        <View style={[styles.tagRow, flexRow(isRtl)]}>
                          <View style={[styles.tag, { backgroundColor: badge.colors[0] + "33", borderColor: badge.colors[0] }]}>
                            <Text style={[styles.tagTxt, { color: badge.colors[1] }]}>{badge.label}</Text>
                          </View>
                        </View>
                      )}

                      {sub.reason && (
                        <>
                          <Text style={[styles.submissionReasonLabel, isRtl && styles.rtl]}>{t.admin.submissionReasonLabel}</Text>
                          <Text style={[styles.submissionReasonTxt, isRtl && styles.rtl]}>{sub.reason}</Text>
                        </>
                      )}
                      <Text style={[styles.submissionDate, isRtl && styles.rtl]}>{t.admin.submissionSubmittedLabel(dateLabel)}</Text>

                      <View style={[styles.submissionActionRow, flexRow(isRtl)]}>
                        <TouchableOpacity
                          style={styles.approveBtn}
                          onPress={() => setApproveModal({ id: sub.id, showAuthor: sub.show_author })}
                          activeOpacity={0.85}
                        >
                          <Text style={styles.approveBtnTxt}>{t.admin.approveBtn}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.rejectBtn}
                          onPress={() => setRejectModal({ id: sub.id, note: "" })}
                          activeOpacity={0.85}
                        >
                          <Text style={styles.rejectBtnTxt}>{t.admin.rejectBtn}</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            {/* ── Tagesfragen (3 or 5 daily slots) ── */}
            <View style={styles.dailyCard}>
              <View style={[styles.dailyHeader, flexRow(isRtl)]}>
                <Text style={styles.dailyIcon}>📅</Text>
                <Text style={[styles.dailyTitle, isRtl && styles.rtl]}>{t.admin.dailyQuestionTitle}</Text>
              </View>

              <View style={styles.slotModeWrap}>
                <View style={[styles.slotModeRow, flexRow(isRtl)]}>
                  <Text style={[styles.slotModeLabel, isRtl && styles.rtl]}>{t.adminFive.modeTitle}</Text>
                  <View style={[styles.slotModeSeg, flexRow(isRtl)]} accessibilityRole="radiogroup">
                    {([3, 5] as const).map((n) => {
                      const on = dailySlotCount === n;
                      return (
                        <TouchableOpacity
                          key={n}
                          style={[styles.slotModeBtn, on && styles.slotModeBtnOn]}
                          onPress={() => handleSwitchSlotCount(n)}
                          disabled={switchingSlotCount || dailyLoading}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: on }}
                          activeOpacity={0.85}
                        >
                          <Text style={[styles.slotModeBtnTxt, on && styles.slotModeBtnTxtOn]}>
                            {n === 5 ? t.adminFive.modeFive : t.adminFive.modeThree}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
                {switchingSlotCount ? (
                  <ActivityIndicator size="small" color={Colors.accent} />
                ) : dailySlotCount === 3 ? (
                  <Text style={[styles.slotModeHint, isRtl && styles.rtl]}>{t.adminFive.modeHint}</Text>
                ) : null}
              </View>

              {dailyLoading ? (
                <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
              ) : (
                slotsFor(dailySlotCount).map((slot) => {
                  const q = dailySlots[slot - 1] ?? null;
                  const isEditingThis = !!q && editingQuestionId === q.id;
                  const isPicking = pickingSlot === slot;
                  return (
                    <View key={slot} style={[styles.dailySlotCard, slot > 1 && styles.dailySlotCardDivider]}>
                      <View style={[styles.dailySlotLabelRow, flexRow(isRtl)]}>
                        <Text style={[styles.dailySlotLabel, isRtl && styles.rtl]}>
                          {dailySlotCount === 5 ? t.adminFive.slotName(slot) : t.admin.dailySlotLabel(slot)}
                        </Text>
                        {q?.source === "auto" && (
                          <View style={styles.autoBadge}>
                            <Text style={styles.autoBadgeTxt}>{t.admin.dailyAutoBadge}</Text>
                          </View>
                        )}
                      </View>

                      {q ? (
                        <>
                          <View style={styles.numberBadge}>
                            <Text style={styles.numberBadgeTxt}>#{q.display_number}</Text>
                          </View>
                          <View style={styles.langStack}>
                            <View style={styles.langRow}>
                              <Text style={styles.langFlag}>🇩🇪</Text>
                              <Text style={styles.langTxt}>{q.text_de}</Text>
                            </View>
                            <View style={[styles.langRow, styles.langRowRtl]}>
                              <Text style={styles.langFlag}>🇸🇦</Text>
                              <Text style={[styles.langTxt, styles.rtl]}>{q.text_ar}</Text>
                            </View>
                            <View style={styles.langRow}>
                              <Text style={styles.langFlag}>🇬🇧</Text>
                              <Text style={[styles.langTxt, !q.text_en && styles.langTxtMuted]}>
                                {q.text_en ?? "—"}
                              </Text>
                            </View>
                          </View>

                          <View style={[styles.tagRow, flexRow(isRtl)]}>
                            {(() => {
                              const dailyBadge = categoryBadge(q.category);
                              return dailyBadge ? (
                                <View style={[styles.categoryTag, { backgroundColor: dailyBadge.colors[0] + "33", borderColor: dailyBadge.colors[1] }]}>
                                  <Text style={[styles.categoryTagTxt, { color: dailyBadge.colors[1] }]}>{dailyBadge.label}</Text>
                                </View>
                              ) : (
                                <View style={styles.tag}><Text style={styles.tagTxt}>{q.category ?? "—"}</Text></View>
                              );
                            })()}
                            <View style={styles.typeTag}><Text style={styles.typeTagTxt}>{questionTypeLabel(q.question_type)}</Text></View>
                            {!!q.topic && q.topic !== "story" && (
                              <View style={styles.typeTag}>
                                <Text style={styles.typeTagTxt}>{(t.today5.topics as Record<string, string>)[q.topic] ?? q.topic}</Text>
                              </View>
                            )}
                            {!!q.valid_until && (
                              <View style={styles.currentTag}><Text style={styles.currentTagTxt}>🔴 {t.today5.currentBadge}</Text></View>
                            )}
                          </View>
                        </>
                      ) : (
                        <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.admin.noDailyQuestion}</Text>
                      )}

                      <View style={[styles.dailyActions, flexRow(isRtl)]}>
                        {q && (
                          <TouchableOpacity
                            style={styles.editBtn}
                            onPress={() => (isEditingThis ? handleCancelEdit() : handleStartEdit(q))}
                            activeOpacity={0.8}
                          >
                            <Text style={styles.editBtnTxt}>✏️ {t.admin.editBtn}</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={styles.pickDailyBtn}
                          onPress={() => handlePickNewForSlot(slot)}
                          disabled={isPicking}
                          activeOpacity={0.85}
                        >
                          {isPicking
                            ? <ActivityIndicator size="small" color="#fff" />
                            : <Text style={styles.pickDailyBtnTxt}>🎲 {t.admin.pickNewDailyBtn}</Text>}
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.browseDailyBtn}
                          onPress={() => openPicker(slot)}
                          activeOpacity={0.85}
                        >
                          <Text style={styles.browseDailyBtnTxt}>{t.admin.browseQuestionsBtn}</Text>
                        </TouchableOpacity>
                      </View>

                      {q && isEditingThis && renderQuestionEditForm(q.id)}
                    </View>
                  );
                })
              )}

              {!dailyLoading && (
                <View style={styles.dailyConfirmRow}>
                  <Text style={[styles.dailyConfirmStatusTxt, dailyConfirmedToday && styles.dailyConfirmStatusTxtOn, isRtl && styles.rtl]}>
                    {dailyConfirmedToday
                      ? t.admin.confirmedForDate(new Date().toLocaleDateString(
                          isRtl ? "ar" : lang === "DE" ? "de" : "en",
                          { day: "2-digit", month: "2-digit", year: "numeric" }
                        ))
                      : allDailySlotsPicked
                      ? t.admin.notConfirmedYet
                      : t.admin.confirmDailyHint}
                  </Text>
                  <TouchableOpacity
                    style={[styles.confirmDailyBtn, !allDailySlotsPicked && styles.confirmDailyBtnDisabled]}
                    onPress={handleConfirmDaily}
                    disabled={!allDailySlotsPicked || confirmingDaily}
                    activeOpacity={0.85}
                  >
                    {confirmingDaily
                      ? <ActivityIndicator size="small" color="#fff" />
                      : <Text style={styles.confirmDailyBtnTxt}>✅ {t.admin.confirmDailyBtn}</Text>}
                  </TouchableOpacity>
                </View>
              )}

              {!dailyLoading && (
                <View style={styles.resetDailyRow}>
                  <TouchableOpacity
                    style={[styles.resetDailyBtn, !dailyConfirmedToday && styles.resetDailyBtnDisabled]}
                    onPress={handleResetDailyRound}
                    disabled={!dailyConfirmedToday || resettingDaily}
                    activeOpacity={0.85}
                  >
                    {resettingDaily
                      ? <ActivityIndicator size="small" color={Colors.accent} />
                      : <Text style={styles.resetDailyBtnTxt}>{t.admin.resetDailyBtn}</Text>}
                  </TouchableOpacity>
                  {!dailyConfirmedToday && (
                    <Text style={[styles.hint, isRtl && styles.rtl]}>{t.admin.resetDailyDisabledHint}</Text>
                  )}
                </View>
              )}
            </View>

            {/* KI-Vorschläge from real headlines — approve before they play. */}
            <AdminWorldDrafts t={t} lang={lang} isRtl={isRtl} typeLabel={questionTypeLabel} />

            <View style={[styles.reviewStatsRow, flexRow(isRtl)]}>
              <Text style={[styles.reviewStatsTxt, isRtl && styles.rtl]}>
                {reviewStats
                  ? t.admin.reviewedCountLabel(
                      reviewStats.reviewed,
                      reviewStats.total,
                      reviewStats.total > 0 ? Math.round((reviewStats.reviewed / reviewStats.total) * 100) : 0
                    )
                  : " "}
              </Text>
              <TouchableOpacity
                style={[styles.reviewFilterChip, onlyUnreviewed && styles.reviewFilterChipOn]}
                onPress={() => setOnlyUnreviewed((v) => !v)}
                activeOpacity={0.8}
              >
                <Text style={[styles.reviewFilterChipTxt, onlyUnreviewed && styles.reviewFilterChipTxtOn]}>
                  {t.admin.onlyUnreviewedFilter}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.searchRow, flexRow(isRtl)]}>
              <TextInput
                style={[styles.input, styles.searchTextInput, isRtl && styles.rtl]}
                placeholder={t.admin.searchQuestionsPlaceholder}
                placeholderTextColor={Colors.muted}
                value={questionQuery}
                onChangeText={setQuestionQuery}
                autoCapitalize="none"
              />
              <TextInput
                style={[styles.input, styles.searchNumberInput, isRtl && styles.rtl]}
                placeholder={t.admin.searchByNumberPlaceholder}
                placeholderTextColor={Colors.muted}
                value={numberQuery}
                onChangeText={setNumberQuery}
                keyboardType="number-pad"
              />
            </View>

            {numberQuery.trim() !== "" && (
              numberSearching ? (
                <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
              ) : numberResult ? (
                renderQuestionCard(numberResult, { highlighted: true })
              ) : (
                <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>
                  {t.admin.numberNotFoundMsg(Number(numberQuery.trim()))}
                </Text>
              )
            )}

            <View style={[styles.sortRow, flexRow(isRtl)]}>
              <Text style={[styles.sortLabel, isRtl && styles.rtl]}>{t.admin.sortByLabel}</Text>
              {([
                ["category", t.admin.sortByCategory],
                ["updated_at", t.admin.sortByUpdated],
                ["created_at", t.admin.sortByCreated],
              ] as [QuestionSort, string][]).map(([s, label]) => {
                const active = questionSort === s;
                return (
                  <TouchableOpacity
                    key={s}
                    onPress={() => setQuestionSort(s)}
                    style={[styles.sortChip, active && styles.sortChipOn]}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.sortChipTxt, active && styles.sortChipTxtOn]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.chipRow, flexRow(isRtl)]}
            >
              {categoryChips.map((chip) => {
                const active = chip.id === categoryFilter;
                return (
                  <TouchableOpacity
                    key={chip.id}
                    style={[
                      styles.chip,
                      { borderColor: active ? chip.colors[1] : chip.colors[0] + "55" },
                      active && { backgroundColor: chip.colors[0] + "33" },
                    ]}
                    onPress={() => setCategoryFilter(chip.id)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.chipEmoji}>{chip.icon}</Text>
                    <Text style={[styles.chipTxt, active && { color: chip.colors[1] }]} numberOfLines={1}>
                      {chip.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* question_type filter — a second, independent filter row
                (combinable with the category chips above), same
                horizontal-scroll chip idiom, flat (no per-type colors —
                see typeTag/typeTagTxt) since there's no ARENAS-style color
                table for types. */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.chipRow, flexRow(isRtl)]}
            >
              {(["all", ...QUESTION_TYPES] as (QuestionType | "all")[]).map((qt) => {
                const active = qt === typeFilter;
                const label = qt === "all" ? t.admin.allTypes : questionTypeLabel(qt);
                return (
                  <TouchableOpacity
                    key={qt}
                    style={[styles.tierChip, active && styles.tierChipOn]}
                    onPress={() => setTypeFilter(qt)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.tierChipTxt, active && styles.tierChipTxtOn]} numberOfLines={1}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {questionsLoading ? (
              <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
            ) : questions.length === 0 ? (
              <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.admin.noQuestions}</Text>
            ) : (
              <View style={styles.list}>
                {questions.map((q) => renderQuestionCard(q))}

                {hasMoreQuestions && (
                  <TouchableOpacity
                    style={styles.loadMoreBtn}
                    onPress={handleLoadMoreQuestions}
                    disabled={loadingMoreQuestions}
                    activeOpacity={0.8}
                  >
                    {loadingMoreQuestions
                      ? <ActivityIndicator size="small" color={Colors.accent} />
                      : <Text style={styles.loadMoreBtnTxt}>{t.admin.loadMoreQuestions}</Text>}
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        )}

        {/* ── Nutzer-Suche ── */}
        {section === "users" && (
          <View>
            <TextInput
              style={[styles.input, isRtl && styles.rtl]}
              placeholder={t.admin.searchUserPlaceholder}
              placeholderTextColor={Colors.muted}
              value={userQuery}
              onChangeText={(v) => { setUserQuery(v); setSelectedUser(null); }}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {userSearchLoading ? (
              <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
            ) : userQuery.trim() !== "" && userResults.length === 0 ? (
              <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.admin.noUsers}</Text>
            ) : (
              <View style={styles.list}>
                {userResults.map((u) => (
                  <TouchableOpacity
                    key={u.id}
                    style={[styles.userRow, flexRow(isRtl), selectedUser?.id === u.id && styles.userRowOn]}
                    onPress={() => handleSelectUser(u)}
                    activeOpacity={0.75}
                  >
                    <Avatar uri={u.avatar_url} label={u.display_name ?? u.username} size={36} />
                    <Text style={styles.username}>@{u.username}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {selectedUserLoading && <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />}

            {selectedUser && (
              <View style={styles.statsCard}>
                <View style={[styles.statsHeader, flexRow(isRtl)]}>
                  <Avatar uri={selectedUser.avatar_url} label={selectedUser.display_name ?? selectedUser.username} size={44} />
                  <Text style={styles.username}>@{selectedUser.username}</Text>
                </View>
                <View style={[styles.statsGrid, flexRow(isRtl)]}>
                  <View style={styles.statBox}>
                    <Text style={styles.statVal}>{selectedUser.xp}</Text>
                    <Text style={styles.statLabel}>{t.admin.statXp}</Text>
                  </View>
                  <View style={styles.statBox}>
                    <Text style={styles.statVal}>{selectedUser.level}</Text>
                    <Text style={styles.statLabel}>{t.admin.statLevel}</Text>
                  </View>
                  <View style={styles.statBox}>
                    <Text style={styles.statVal}>{selectedUser.total_answers}</Text>
                    <Text style={styles.statLabel}>{t.admin.statAnswers}</Text>
                  </View>
                  <View style={styles.statBox}>
                    <Text style={styles.statVal}>{selectedUser.total_wins}</Text>
                    <Text style={styles.statLabel}>{t.admin.statWins}</Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={[styles.secondaryBtn, selectedUser.id !== currentUser?.id && styles.secondaryBtnDisabled]}
                  onPress={handleClearLocal}
                  disabled={clearLocalBusy || selectedUser.id !== currentUser?.id}
                  activeOpacity={0.8}
                >
                  {clearLocalBusy
                    ? <ActivityIndicator size="small" color={Colors.accent} />
                    : <Text style={styles.secondaryBtnTxt}>{t.admin.clearLocalBtn}</Text>}
                </TouchableOpacity>
                {selectedUser.id !== currentUser?.id && (
                  <Text style={[styles.hint, isRtl && styles.rtl]}>{t.admin.localOnlyHint}</Text>
                )}

                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => handleResetPassword(selectedUser)}
                  disabled={resetPasswordBusy}
                  activeOpacity={0.8}
                >
                  {resetPasswordBusy
                    ? <ActivityIndicator size="small" color={Colors.accent} />
                    : <Text style={styles.secondaryBtnTxt}>{t.admin.resetPasswordBtn}</Text>}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.dangerBtn}
                  onPress={() => handleDeleteDb(selectedUser)}
                  disabled={deleteDbBusy}
                  activeOpacity={0.85}
                >
                  {deleteDbBusy
                    ? <ActivityIndicator size="small" color="#fff" />
                    : <Text style={styles.dangerBtnTxt}>{t.admin.deleteDbBtn}</Text>}
                </TouchableOpacity>
              </View>
            )}

            {/* Suspend / unsuspend users (App Store Guideline 1.2) */}
            <AdminSuspensionsPanel t={t} isRtl={isRtl} currentUserId={currentUser?.id ?? null} />

            {/* KI-Zwilling switch (off / admins / all) + counts only */}
            <AdminTwinPanel t={t} isRtl={isRtl} />
          </View>
        )}

        {/* ── Meine Antworten löschen ── */}
        {section === "self" && (
          <View style={styles.statsCard}>
            <Text style={[styles.cardTxt, isRtl && styles.rtl]}>{t.admin.selfIntro}</Text>
            <Text style={[styles.selfCountLabel, isRtl && styles.rtl]}>{t.admin.answeredCountLabel(answeredCount)}</Text>
            <TouchableOpacity
              style={styles.dangerBtn}
              onPress={handleDeleteSelf}
              disabled={selfBusy}
              activeOpacity={0.85}
            >
              {selfBusy
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={styles.dangerBtnTxt}>{t.admin.selfDeleteBtn}</Text>}
            </TouchableOpacity>
          </View>
        )}

        {/* ── 🚩 Meldungen (reported answers) ── */}
        {section === "reports" && (
          <View style={styles.submissionsCard}>
            <View style={[styles.submissionsHeader, flexRow(isRtl)]}>
              <Text style={[styles.dailyTitle, isRtl && styles.rtl]}>{t.admin.reportsTitle}</Text>
              {pendingReports.length > 0 && (
                <View style={styles.submissionsBadge}>
                  <Text style={styles.submissionsBadgeTxt}>{pendingReports.length}</Text>
                </View>
              )}
            </View>

            {reportsLoading ? (
              <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
            ) : pendingReports.length === 0 ? (
              <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.admin.reportsEmpty}</Text>
            ) : (
              pendingReports.map((r) => {
                const questionText = lang === "AR" ? r.question_text_ar : r.question_text_de;
                const dateLabel = new Date(r.created_at).toLocaleDateString(
                  lang === "AR" ? "ar" : lang === "EN" ? "en" : "de",
                  { day: "2-digit", month: "short", year: "numeric" }
                );
                const busy = reviewingReportId === r.id;
                return (
                  <View key={r.id} style={styles.submissionCard}>
                    <View style={[styles.tagRow, flexRow(isRtl)]}>
                      <View style={[styles.tag, { backgroundColor: Colors.red + "22", borderColor: Colors.red }]}>
                        <Text style={[styles.tagTxt, { color: Colors.red }]}>{t.report.reasons[r.reason]}</Text>
                      </View>
                      <View style={styles.tag}>
                        <Text style={styles.tagTxt}>{t.admin.reportsCountLabel(r.report_count)}</Text>
                      </View>
                    </View>

                    <Text style={[styles.submissionReasonLabel, isRtl && styles.rtl]}>{t.admin.reportsQuestionLabel}</Text>
                    <Text style={[styles.submissionReasonTxt, isRtl && styles.rtl]} numberOfLines={2}>{questionText}</Text>

                    <Text style={[styles.submissionReasonLabel, isRtl && styles.rtl]}>{t.admin.reportsAnswerLabel}</Text>
                    <Text style={[styles.submissionReasonTxt, isRtl && styles.rtl]}>{r.answer_text}</Text>

                    {r.note && (
                      <>
                        <Text style={[styles.submissionReasonLabel, isRtl && styles.rtl]}>{t.admin.reportsNoteLabel}</Text>
                        <Text style={[styles.submissionReasonTxt, isRtl && styles.rtl]}>{r.note}</Text>
                      </>
                    )}

                    <Text style={[styles.submissionDate, isRtl && styles.rtl]}>
                      {r.reporter_username ? t.admin.reportsReportedBy(r.reporter_username) : t.admin.reportsReportedByDeleted}
                      {" · "}
                      {dateLabel}
                    </Text>

                    <View style={[styles.submissionActionRow, flexRow(isRtl)]}>
                      <TouchableOpacity
                        style={styles.modalCancelBtn}
                        onPress={() => handleReviewReport(r.id, "dismiss")}
                        activeOpacity={0.85}
                        disabled={busy}
                      >
                        {busy
                          ? <ActivityIndicator size="small" color={Colors.sub} />
                          : <Text style={styles.modalCancelTxt}>{t.admin.reportsDismissBtn}</Text>}
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.rejectBtn}
                        onPress={() => handleReviewReport(r.id, "remove")}
                        activeOpacity={0.85}
                        disabled={busy}
                      >
                        {busy
                          ? <ActivityIndicator size="small" color={Colors.red} />
                          : <Text style={styles.rejectBtnTxt}>{t.admin.reportsRemoveBtn}</Text>}
                      </TouchableOpacity>
                    </View>
                    <TouchableOpacity
                      onPress={() => handleSuspendAuthor(r.id)}
                      activeOpacity={0.85}
                      disabled={busy}
                      style={{ alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: Spacing.md }}
                    >
                      <Text style={styles.rejectBtnTxt}>🚫 {t.safety.adminSuspendBtn}</Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {/* ── Approve submission: confirm show_author ── */}
      <Modal visible={!!approveModal} transparent animationType="fade" onRequestClose={() => setApproveModal(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={[styles.modalTitle, isRtl && styles.rtl]}>{t.admin.approveConfirmTitle}</Text>
            <View style={[styles.toggleRow, flexRow(isRtl)]}>
              <Text style={[styles.toggleLabel, isRtl && styles.rtl]}>{t.admin.approveShowAuthorLabel}</Text>
              <Switch
                value={approveModal?.showAuthor ?? true}
                onValueChange={(v) => setApproveModal((prev) => (prev ? { ...prev, showAuthor: v } : prev))}
                trackColor={{ false: Colors.border, true: Colors.accent }}
                thumbColor="#fff"
              />
            </View>
            <View style={[styles.modalBtnRow, flexRow(isRtl)]}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setApproveModal(null)} activeOpacity={0.8} disabled={approveBusy}>
                <Text style={styles.modalCancelTxt}>{t.admin.cancel}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.approveBtn} onPress={handleApproveConfirm} activeOpacity={0.85} disabled={approveBusy}>
                {approveBusy
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={styles.approveBtnTxt}>{t.admin.approveConfirmBtn}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Reject submission: admin note ── */}
      <Modal visible={!!rejectModal} transparent animationType="fade" onRequestClose={() => setRejectModal(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={[styles.modalTitle, isRtl && styles.rtl]}>{t.admin.rejectPromptTitle}</Text>
            <TextInput
              style={[styles.input, isRtl && styles.rtl]}
              placeholder={t.admin.rejectNotePlaceholder}
              placeholderTextColor={Colors.muted}
              value={rejectModal?.note ?? ""}
              onChangeText={(v) => setRejectModal((prev) => (prev ? { ...prev, note: v } : prev))}
              maxLength={200}
            />
            <View style={[styles.modalBtnRow, flexRow(isRtl)]}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setRejectModal(null)} activeOpacity={0.8} disabled={rejectBusy}>
                <Text style={styles.modalCancelTxt}>{t.admin.cancel}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.rejectBtn} onPress={handleRejectConfirm} activeOpacity={0.85} disabled={rejectBusy}>
                {rejectBusy
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={styles.rejectBtnTxt}>{t.admin.rejectConfirmBtn}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Daily-slot picker: browse/search to pick a SPECIFIC question,
          instead of only re-rolling random via the 🎲 button above ── */}
      <Modal visible={pickerSlot !== null} transparent animationType="fade" onRequestClose={closePicker}>
        <View style={styles.modalOverlay}>
          <View style={styles.pickerModalCard}>
            <View style={[styles.modalHeaderRow, flexRow(isRtl)]}>
              <Text style={[styles.modalTitle, isRtl && styles.rtl]}>
                {pickerSlot != null ? t.admin.pickerModalTitle(pickerSlot) : ""}
              </Text>
              <TouchableOpacity onPress={closePicker} style={styles.modalCloseBtn} activeOpacity={0.7}>
                <Text style={styles.modalCloseTxt}>✕</Text>
              </TouchableOpacity>
            </View>

            <TextInput
              style={[styles.input, isRtl && styles.rtl]}
              placeholder={t.admin.searchByNumberPlaceholder}
              placeholderTextColor={Colors.muted}
              value={pickerNumberQuery}
              onChangeText={setPickerNumberQuery}
              keyboardType="number-pad"
            />
            <TextInput
              style={[styles.input, isRtl && styles.rtl]}
              placeholder={t.admin.searchQuestionsPlaceholder}
              placeholderTextColor={Colors.muted}
              value={pickerQuery}
              onChangeText={setPickerQuery}
              autoCapitalize="none"
            />

            <ScrollView style={styles.pickerList}>
              {pickerNumberQuery.trim() !== "" && (
                pickerNumberSearching ? (
                  <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
                ) : pickerNumberResult ? (
                  renderPickerRow(pickerNumberResult)
                ) : (
                  <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>
                    {t.admin.numberNotFoundMsg(Number(pickerNumberQuery.trim()))}
                  </Text>
                )
              )}
              {pickerLoading ? (
                <ActivityIndicator size="small" color={Colors.accent} style={styles.spinner} />
              ) : pickerResults.length === 0 ? (
                <Text style={[styles.emptyTxt, isRtl && styles.rtl]}>{t.admin.noQuestions}</Text>
              ) : (
                pickerResults.map((q) => renderPickerRow(q))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: Spacing.md, gap: Spacing.md },

  title: { ...Typography.h1, color: Colors.text },

  segmentPill: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 4,
    gap: 4,
  },
  segmentBtn: { paddingVertical: 8, paddingHorizontal: Spacing.md, borderRadius: BorderRadius.full, alignItems: "center", position: "relative" },
  segmentBtnOn: { backgroundColor: Colors.accent },
  segmentTxt: { ...Typography.caption, fontWeight: "700", color: Colors.muted },
  segmentTxtOn: { color: "#fff" },
  tabBadge: {
    position: "absolute", top: -4, right: -4, minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: Colors.red, alignItems: "center", justifyContent: "center", paddingHorizontal: 3,
  },
  tabBadgeRtl: { right: undefined, left: -4 },
  tabBadgeTxt: { fontSize: 10, fontWeight: "800", color: "#fff" },

  overviewHeaderRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm, marginBottom: Spacing.sm },
  overviewHeaderLine: { flex: 1, marginBottom: 0 },
  overviewRefreshBtn: {
    backgroundColor: Colors.accentDim, borderRadius: BorderRadius.full,
    borderWidth: 1, borderColor: Colors.accent + "55",
    paddingHorizontal: Spacing.sm, paddingVertical: 6, minWidth: 40, alignItems: "center", justifyContent: "center",
  },
  overviewRefreshBtnTxt: { ...Typography.label, color: Colors.accent, fontWeight: "700" },

  overviewGrid: { flexWrap: "wrap", gap: Spacing.sm, marginBottom: Spacing.lg },
  overviewCard: {
    flexBasis: "47%", flexGrow: 1,
    borderRadius: BorderRadius.lg, borderWidth: 1,
    padding: Spacing.sm, gap: 2,
  },
  overviewCardIcon: { fontSize: 16 },
  overviewCardVal: { ...Typography.h1, fontSize: 26 },
  overviewCardLabel: { ...Typography.label, color: Colors.sub, fontWeight: "700" },
  overviewCardSub: { ...Typography.label, color: Colors.muted, marginTop: 1 },

  signupRow: {
    alignItems: "center", gap: Spacing.sm,
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.sm,
  },
  signupMeta: { flex: 1, gap: 3 },
  signupTopRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.xs },
  signupUsernameTxt: { flex: 1 },
  signupTime: { ...Typography.label, color: Colors.muted },
  signupBottomRow: { alignItems: "center", gap: Spacing.xs },
  signupLevelTxt: { ...Typography.label, color: Colors.sub, fontWeight: "600" },
  signupBadge: { borderRadius: BorderRadius.sm, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1 },
  signupBadgeAnswered: { backgroundColor: Colors.green + "22", borderColor: Colors.green },
  signupBadgeUnanswered: { backgroundColor: Colors.surfaceHigh, borderColor: Colors.border },
  signupBadgeTxt: { ...Typography.label, fontWeight: "700" },
  signupBadgeTxtAnswered: { color: Colors.green },
  signupBadgeTxtUnanswered: { color: Colors.muted },

  pushLogRow: {
    gap: 4,
    backgroundColor: Colors.surface, borderRadius: BorderRadius.lg,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.sm,
  },
  pushLogTopRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.xs },
  pushLogUserRow: { alignItems: "center", gap: Spacing.xs, flex: 1 },
  pushLogTime: { ...Typography.label, color: Colors.muted },
  pushLogBadge: { borderRadius: BorderRadius.sm, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1, alignSelf: "flex-start" },
  pushLogBadgeTxt: { ...Typography.label, fontWeight: "700" },
  pushLogPlatformTxt: { ...Typography.label, color: Colors.sub, fontWeight: "600" },
  pushLogErrorTxt: { ...Typography.label, color: Colors.muted, marginTop: 2 },

  dailyCard: {
    backgroundColor: Colors.accentDim,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.accent + "55",
    padding: Spacing.md,
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  dailyHeader: { alignItems: "center", gap: Spacing.xs },
  dailyIcon: { fontSize: 18 },
  dailyTitle: { ...Typography.h3, color: Colors.text },
  dailySlotCard: { gap: Spacing.sm },
  dailySlotCardDivider: { paddingTop: Spacing.md, marginTop: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.accent + "33" },
  dailySlotLabelRow: { alignItems: "center", gap: Spacing.xs },
  dailySlotLabel: { ...Typography.label, color: Colors.accent, fontWeight: "800", textTransform: "uppercase", letterSpacing: 1 },
  autoBadge: { backgroundColor: Colors.amber + "33", borderColor: Colors.amber, borderWidth: 1, borderRadius: BorderRadius.sm, paddingHorizontal: 6, paddingVertical: 1 },
  autoBadgeTxt: { ...Typography.label, color: Colors.amber, fontWeight: "700", fontSize: 10 },
  currentTag: { backgroundColor: Colors.redDim, borderColor: Colors.red, borderWidth: 1, borderRadius: BorderRadius.sm, paddingHorizontal: 6, paddingVertical: 1 },
  currentTagTxt: { ...Typography.label, color: Colors.text, fontWeight: "800" },
  slotModeWrap: { gap: Spacing.xs, marginBottom: Spacing.sm },
  slotModeRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  slotModeLabel: { ...Typography.caption, color: Colors.sub, fontWeight: "800", flexShrink: 1 },
  slotModeSeg: { borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.full, overflow: "hidden" },
  slotModeBtn: { paddingHorizontal: Spacing.md, minHeight: 36, justifyContent: "center" },
  slotModeBtnOn: { backgroundColor: Colors.gold },
  slotModeBtnTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "800" },
  slotModeBtnTxtOn: { color: TextOnGold, fontWeight: "900" },
  slotModeHint: { ...Typography.label, color: Colors.muted },
  dailyActions: { gap: Spacing.sm, marginTop: Spacing.xs },
  pickDailyBtn: { flex: 1, backgroundColor: Colors.accent, borderRadius: BorderRadius.md, paddingVertical: 10, alignItems: "center" },
  pickDailyBtnTxt: { ...Typography.button, color: "#fff" },
  browseDailyBtn: { flex: 1, backgroundColor: Colors.surfaceHigh, borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.md, paddingVertical: 10, alignItems: "center" },
  browseDailyBtnTxt: { ...Typography.caption, color: Colors.text, fontWeight: "700" },

  dailyConfirmRow: { gap: Spacing.sm, marginTop: Spacing.md, paddingTop: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.accent + "33" },
  dailyConfirmStatusTxt: { ...Typography.caption, color: Colors.muted, fontWeight: "600" },
  dailyConfirmStatusTxtOn: { color: Colors.accent, fontWeight: "800" },
  confirmDailyBtn: { backgroundColor: Colors.accent, borderRadius: BorderRadius.md, paddingVertical: 12, alignItems: "center" },
  confirmDailyBtnDisabled: { backgroundColor: Colors.border },
  confirmDailyBtnTxt: { ...Typography.button, color: "#fff", fontWeight: "800" },

  resetDailyRow: { gap: Spacing.xs, marginTop: Spacing.sm },
  resetDailyBtn: { backgroundColor: Colors.accentDim, borderRadius: BorderRadius.md, paddingVertical: 10, alignItems: "center", borderWidth: 1, borderColor: Colors.accent + "55" },
  resetDailyBtnDisabled: { opacity: 0.4 },
  resetDailyBtnTxt: { ...Typography.button, color: Colors.accent },

  submissionsCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  submissionsHeader: { alignItems: "center", justifyContent: "space-between", gap: Spacing.xs },
  submissionsBadge: {
    minWidth: 22, height: 22, borderRadius: BorderRadius.full,
    backgroundColor: Colors.red, alignItems: "center", justifyContent: "center", paddingHorizontal: 6,
  },
  submissionsBadgeTxt: { fontSize: 11, fontWeight: "800", color: "#fff" },
  submissionCard: {
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.sm,
    gap: 6,
  },
  submissionSubmitterRow: { alignItems: "center", gap: Spacing.xs },
  submissionUsername: { ...Typography.caption, color: Colors.text, fontWeight: "700", flex: 1 },
  submissionCompanionWrap: { width: 26, height: 26 },
  submissionReasonLabel: { ...Typography.label, color: Colors.muted, textTransform: "uppercase", letterSpacing: 1, marginTop: 2 },
  submissionReasonTxt: { ...Typography.caption, color: Colors.sub, lineHeight: 17 },
  submissionDate: { ...Typography.label, color: Colors.muted, marginTop: 2 },
  submissionActionRow: { gap: Spacing.sm, marginTop: 4 },
  approveBtn: { flex: 1, backgroundColor: Colors.green, borderRadius: BorderRadius.md, paddingVertical: 10, alignItems: "center" },
  approveBtnTxt: { ...Typography.caption, color: "#fff", fontWeight: "800" },
  rejectBtn: { flex: 1, backgroundColor: Colors.redDim, borderWidth: 1, borderColor: Colors.red + "66", borderRadius: BorderRadius.md, paddingVertical: 10, alignItems: "center" },
  rejectBtnTxt: { ...Typography.caption, color: Colors.red, fontWeight: "800" },

  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", alignItems: "center", justifyContent: "center", padding: Spacing.lg },
  modalCard: { width: "100%", maxWidth: 400, backgroundColor: Colors.bg, borderRadius: BorderRadius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.lg, gap: Spacing.md },
  modalTitle: { ...Typography.h3, color: Colors.text, flexShrink: 1 },
  modalHeaderRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  modalCloseBtn: {
    width: 28, height: 28, borderRadius: BorderRadius.full, backgroundColor: Colors.surface,
    borderWidth: 1, borderColor: Colors.border, alignItems: "center", justifyContent: "center",
  },
  modalCloseTxt: { color: Colors.text, fontSize: 13, fontWeight: "700" },

  pickerModalCard: {
    width: "100%", maxWidth: 420, maxHeight: "80%",
    backgroundColor: Colors.bg, borderRadius: BorderRadius.xl,
    borderWidth: 1, borderColor: Colors.border, padding: Spacing.lg, gap: Spacing.sm,
  },
  pickerList: { marginTop: Spacing.xs },
  pickerRow: {
    flexDirection: "row", alignItems: "center", gap: Spacing.sm,
    backgroundColor: Colors.surface, borderRadius: BorderRadius.md,
    borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.sm, marginBottom: Spacing.xs,
  },
  pickerRowText: { flex: 1, gap: 2 },
  pickerRowTxt: { ...Typography.caption, color: Colors.text },
  pickerSelectTxt: { ...Typography.caption, color: Colors.accent, fontWeight: "800" },
  modalBtnRow: { gap: Spacing.sm, marginTop: Spacing.xs },
  modalCancelBtn: { flex: 1, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: BorderRadius.md, paddingVertical: 10, alignItems: "center" },
  modalCancelTxt: { ...Typography.caption, color: Colors.sub, fontWeight: "700" },
  toggleRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.md },
  toggleLabel: { ...Typography.body, color: Colors.text, fontWeight: "600", flex: 1 },

  input: {
    ...Typography.body,
    color: Colors.text,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
  },

  reviewStatsRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm, marginTop: Spacing.sm },
  reviewStatsTxt: { ...Typography.label, color: Colors.sub, flex: 1 },
  reviewFilterChip: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  reviewFilterChipOn: { borderColor: Colors.green, backgroundColor: Colors.greenDim },
  reviewFilterChipTxt: { ...Typography.label, color: Colors.sub, fontWeight: "600" },
  reviewFilterChipTxtOn: { color: Colors.green, fontWeight: "700" },

  searchRow: { gap: Spacing.sm },
  searchTextInput: { flex: 2 },
  searchNumberInput: { flex: 1 },

  sortRow: { alignItems: "center", gap: Spacing.xs, marginTop: Spacing.sm, flexWrap: "wrap" },
  sortLabel: { ...Typography.label, color: Colors.muted },
  sortChip: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  sortChipOn: { borderColor: Colors.accent, backgroundColor: Colors.accentDim },
  sortChipTxt: { ...Typography.label, color: Colors.sub, fontWeight: "600" },
  sortChipTxtOn: { color: Colors.accent, fontWeight: "700" },

  chipRow: { gap: Spacing.sm, paddingVertical: Spacing.xs, paddingHorizontal: 2, marginTop: Spacing.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    borderWidth: 1.5,
    backgroundColor: Colors.surface,
  },
  chipEmoji: { fontSize: 14 },
  chipTxt: { ...Typography.label, color: Colors.text, fontWeight: "600" },

  categoryTag: { borderRadius: BorderRadius.sm, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2 },
  categoryTagTxt: { ...Typography.label, fontWeight: "700" },
  inactiveTag: { backgroundColor: Colors.surfaceHigh, borderRadius: BorderRadius.sm, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1, borderColor: Colors.border },
  inactiveTagTxt: { ...Typography.label, color: Colors.muted, fontWeight: "700" },
  reviewedTag: { backgroundColor: Colors.greenDim, borderRadius: BorderRadius.sm, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1, borderColor: Colors.green + "55" },
  reviewedTagTxt: { ...Typography.label, color: Colors.green, fontWeight: "700" },

  spinner: { marginTop: Spacing.lg },
  emptyTxt: { ...Typography.body, color: Colors.muted, textAlign: "center", marginTop: Spacing.lg },

  list: { gap: Spacing.sm, marginTop: Spacing.md },

  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  // The number-search result reuses this exact card — highlighted so it
  // reads as "the match", not just the first row of the normal list.
  cardHighlighted: { borderColor: Colors.accent, borderWidth: 1.5 },
  cardHeaderRow: { alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  numberBadge: {
    alignSelf: "flex-start",
    backgroundColor: Colors.surfaceHigh,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  numberBadgeTxt: { ...Typography.label, color: Colors.sub, fontWeight: "800" },
  updatedAtTxt: { ...Typography.label, color: Colors.muted, flexShrink: 1 },
  cardTop: { gap: Spacing.sm, alignItems: "flex-start" },
  cardBody: { flex: 1, gap: Spacing.xs },
  cardTxt: { ...Typography.body, color: Colors.text, lineHeight: 20 },
  selfCountLabel: { ...Typography.caption, color: Colors.muted, fontWeight: "700" },

  langStack: { gap: 3 },
  langRow: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  // Independent of the app's own UI language (isRtl) — text_ar is always
  // RTL content, so its row is always mirrored (flag stays on the reading
  // start side) regardless of whether the admin is using the DE/EN/AR UI.
  langRowRtl: { flexDirection: "row-reverse" },
  langFlag: { fontSize: 13, lineHeight: 18 },
  langTxt: { fontSize: 13, lineHeight: 18, color: Colors.text, flex: 1 },
  langTxtMuted: { color: Colors.muted, fontStyle: "italic" },

  tagRow: { gap: Spacing.xs, flexWrap: "wrap" },
  tag: { backgroundColor: Colors.surfaceHigh, borderRadius: BorderRadius.sm, paddingHorizontal: 8, paddingVertical: 2 },
  tagTxt: { ...Typography.label, color: Colors.sub },
  // question_type tag — distinct from the plain category-less `tag` above
  // via a subtle accent tint, same idea as categoryTag but flat (no
  // per-type color table like ARENAS has).
  typeTag: { backgroundColor: Colors.accentDim, borderRadius: BorderRadius.sm, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1, borderColor: Colors.accent + "40" },
  typeTagTxt: { ...Typography.label, color: Colors.accent, fontWeight: "600" },

  cardActions: { gap: Spacing.xs },
  editBtn: { backgroundColor: Colors.accentDim, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.md, paddingVertical: 8, minWidth: 72, alignItems: "center", borderWidth: 1, borderColor: Colors.accent + "55" },
  editBtnTxt: { ...Typography.caption, fontWeight: "700", color: Colors.accent },
  markReviewedBtn: { backgroundColor: Colors.greenDim, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.md, paddingVertical: 8, minWidth: 72, alignItems: "center", borderWidth: 1, borderColor: Colors.green + "55" },
  markReviewedBtnTxt: { ...Typography.caption, fontWeight: "700", color: Colors.green },

  deleteBtn: { backgroundColor: Colors.red, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.md, paddingVertical: 8, minWidth: 72, alignItems: "center" },
  deleteBtnTxt: { ...Typography.caption, fontWeight: "700", color: "#fff" },

  editForm: {
    gap: Spacing.xs,
    marginTop: Spacing.sm,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  editLabel: { ...Typography.label, color: Colors.muted, fontWeight: "700", marginTop: Spacing.xs },
  editTextArea: { minHeight: 56, textAlignVertical: "top" },

  tierRow: { gap: Spacing.sm },
  tierChip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceHigh,
  },
  tierChipOn: { backgroundColor: Colors.accentDim, borderColor: Colors.accent },
  tierChipTxt: { ...Typography.caption, fontWeight: "600", color: Colors.sub },
  tierChipTxtOn: { color: Colors.accent, fontWeight: "700" },

  editActions: { gap: Spacing.sm, marginTop: Spacing.sm },
  editCancelBtn: { flex: 1 },
  saveBtn: { flex: 1, backgroundColor: Colors.accent, borderRadius: BorderRadius.md, paddingVertical: 10, alignItems: "center" },
  saveBtnTxt: { ...Typography.button, color: "#fff" },

  loadMoreBtn: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 12,
    alignItems: "center",
  },
  loadMoreBtnTxt: { ...Typography.button, color: Colors.accent },

  userRow: {
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.sm,
  },
  userRowOn: { borderColor: Colors.accent },
  username: { ...Typography.body, fontWeight: "700", color: Colors.text },

  statsCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.md,
    marginTop: Spacing.md,
  },
  statsHeader: { alignItems: "center", gap: Spacing.sm },
  statsGrid: { gap: Spacing.sm },
  statBox: { flex: 1, alignItems: "center", backgroundColor: Colors.surfaceHigh, borderRadius: BorderRadius.md, paddingVertical: Spacing.sm },
  statVal: { ...Typography.h2, color: Colors.accent },
  statLabel: { ...Typography.label, color: Colors.muted, marginTop: 2 },

  secondaryBtn: { backgroundColor: Colors.accentDim, borderRadius: BorderRadius.md, paddingVertical: 10, alignItems: "center", borderWidth: 1, borderColor: Colors.accent + "55" },
  secondaryBtnDisabled: { opacity: 0.4 },
  secondaryBtnTxt: { ...Typography.button, color: Colors.accent },
  hint: { ...Typography.label, color: Colors.muted, textAlign: "center", marginTop: -Spacing.sm },

  dangerBtn: { backgroundColor: Colors.red, borderRadius: BorderRadius.md, paddingVertical: 12, alignItems: "center" },
  dangerBtnTxt: { ...Typography.button, color: "#fff" },

  rtl: { textAlign: "right", writingDirection: "rtl" },
});
