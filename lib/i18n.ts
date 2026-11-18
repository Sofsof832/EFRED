import { joinUrl } from "./links";

export type Lang = "DE" | "AR" | "EN";
export const LANGS: Lang[] = ["EN", "DE", "AR"];

type StyleKey = "funny" | "honest" | "brave" | "empathy";
type ReportReasonKey = "spam" | "offensive" | "harassment" | "inappropriate" | "other";

export interface Translations {
  common: {
    // "cheeky" is the reaction-only fifth style (😈 → Fanak) — style pickers
    // keep listing the original four themselves, so it never shows up there.
    styles: Record<StyleKey | "cheeky", string>;
    ownTag: string;
    yourPick: string;
    voteHint: string;
    noAnswer: string;
    chooseStyle: string;
    voteForBest: string;
    skipVoting: string;
    // Voting phase, own answer already submitted but no other real answers
    // exist yet for this question (nobody else has answered it). Shown in
    // place of the vote list — see app/(tabs)/index.tsx's voting-phase
    // render.
    noOtherAnswersYet: string;
    followers: string;
    submitAnswer: string;
    nearMiss: (n: number) => string;
    comboBadge: (n: number) => string;
    // Generic ✕ close/dismiss accessibility label — currently just the
    // "answer first" hint (home.answerFirstHintTitle/Msg), reused wherever
    // else a dismissible ✕ needs one.
    dismiss: string;
    // P1.10 — confirm dialog shown when the HOST taps GameHUD's exit
    // button, since that ends the room for every other participant, not
    // just this client (room-actions/index.ts's end_room). Shared across
    // all five multiplayer game screens (party/couple/whosaidit/impostor/
    // guessme) rather than duplicated per-screen namespace.
    endRoomConfirmTitle: string;
    endRoomConfirmMsg: string;
    endRoomConfirmYes: string;
    endRoomConfirmCancel: string;
  };
  tabs: {
    heute: string;
    feed: string;
    party: string;
    community: string;
    profil: string;
    admin: string;
  };
  // New bottom tab (QA fix, 2026-09-22) — reuses profileQuestion (the
  // "Frag die Community" flow) as its central CTA for signed-in players;
  // this section only holds the guest-only card's copy (guestTitle reuses
  // profileQuestion.emptyTitle's exact wording at the call site rather
  // than duplicating it here — only guestSubtitle is new). See
  // app/(tabs)/community.tsx.
  community: {
    guestSubtitle: string;
    // "Bühne" pass (UX, 2026-09-23) — the small eyebrow label + one-line
    // emotional tagline on the dominant hero at the top of the screen.
    // Everything else on that hero (the question itself, the answer CTA,
    // participant activity) already comes from components/
    // ProfileQuestionSection.tsx unchanged — these two strings are the
    // only new copy this pass needed.
    stageEyebrow: string;
    stageTagline: string;
  };
  // App Store readiness (2026-10-04) — UGC safety, support, consent.
  // Server error -> message mapping lives in lib/ugcErrors.ts.
  safety: {
    disallowedContentMsg: string;
    interactionBlockedMsg: string;
    accountSuspendedMsg: string;
    blockUserBtn: string;
    unblockBtn: string;
    unblockedToast: string;
    unblockFailedMsg: string;
    supportRowLabel: string;
    supportFallbackTitle: string;
    supportFallbackMsg: (email: string) => string;
    consentBefore: string;
    consentAfter: string;
    consentRequiredMsg: string;
    adminSuspendBtn: string;
    adminSuspendConfirmTitle: string;
    adminSuspendConfirmMsg: string;
    adminSuspendedToast: string;
    adminSuspendNotPossibleMsg: string;
    adminSuspendFailedMsg: string;
    // ⋯ action menu (answer cards, player profile)
    moreActionsLabel: string;
    reportAction: string;
    cancelAction: string;
    // Block confirmation — names who is blocked and what it means
    blockConfirmTitle: (name: string) => string;
    blockConfirmMsg: string;
    blockedToastNamed: (name: string) => string;
    blockFailedMsg: string;
    someUser: string;
    // Admin: suspended users panel
    adminSuspensionsTitle: string;
    adminSearchPlaceholder: string;
    adminSearchNoResults: string;
    adminNoSuspensions: string;
    adminSuspendUserBtn: string;
    adminUnsuspendBtn: string;
    adminUserSuspendedToast: (name: string) => string;
    adminUserUnsuspendedToast: (name: string) => string;
    adminLoadFailedMsg: string;
  };
  onboarding: {
    skip: string;
    card1Title: string;
    card1Subtitle: string;
    card2Title: string;
    card2Subtitle: string;
    card3Title: string;
    card3Subtitle: string;
    chooseLanguage: string;
    // P1.8 — short line under chooseLanguage so the language picker reads
    // as the onboarding's finale ("pick, then you're in") rather than a
    // settings screen. No confirmation step added — selecting still
    // navigates immediately, this is just framing.
    chooseLanguageSubtitle: string;
  };
  home: {
    slogan: string;
    question: string;
    dailyProgress: (current: number, total: number) => string;
    nextQuestionBtn: string;
    // Kartentisch pass — the daily question as a playing card.
    deckLabel: (n: number, total: number) => string;
    playCardBtn: string;
    discardCardBtn: string;
    peekCardsBtn: string;
    nextCardBtn: string;
    othersCardsTitle: string;
    trumpLabel: string;
    trumpStamp: string;
    playedStamp: string;
    emptyTable: string;
    worldPulseShort: (count: string) => string;
    dayDoneTitle: string;
    // Phase 10 P1 — end-of-day "go see the community Feed" row
    // (FeedDiscoverCard, app/(tabs)/index.tsx). Authenticated only.
    discoverFeedCta: string;
    placeholder: string;
    worldMood: string;
    allAnswers: string;
    editAnswer: string;
    profileMsg: string;
    profileCta: string;
    liveBadge: string;
    worldPulseTeaser: (count: string) => string;
    dailyNotConfiguredMsg: string;
    // Count = today's cards (3, or 5 on the 5-card day).
    dailyDoneMsg: (cards: number) => string;
    skipQuestionBtn: string;
    skippedToast: string;
    // Shown on the skip button once today's one skip is already used —
    // the button stays visible (disabled) rather than disappearing, so
    // Q2/Q3 don't look like skipping was never an option. See
    // handleSkipQuestion / canSkipToday in app/(tabs)/index.tsx.
    skipUsedHint: string;
    // Small-caps section labels on the restructured Heute layout — see
    // components/TimeCapsuleCard.tsx / components/JourneyCard.tsx (tiles
    // under discoverSectionTitle) and the moved answerOfTheDay card (under
    // communitySectionTitle).
    discoverSectionTitle: string;
    communitySectionTitle: string;
    // Question-type pill badge on the daily question card (2026-08 "bring
    // color back" pass) — distinct, friendlier wording than admin's own
    // questionTypeLabel/typeX set (that one's editorial-tool phrasing;
    // this is the user-facing label). Same 10 questions.question_type enum
    // values (supabase/sql/question_types.sql +
    // question_types_v2_enum.sql), mapped 1:1.
    typeHypothetical: string;
    typeConfession: string;
    typeMemory: string;
    typeDilemma: string;
    typeHotTake: string;
    typePrediction: string;
    typePersuade: string;
    typeSuperlative: string;
    typeJudgment: string;
    typePerspective: string;
    // Sell-focused prompt for guests, shown at first engagement with an
    // answer — style pick or input focus, whichever comes first (see
    // lib/signupNudge.ts) — once per app session. The same copy is reused
    // as an unauthenticated safety-net fallback at submit time in case a
    // guest reaches send without ever triggering the early prompt; that
    // submit-time path still requires an account (answers_insert_own's
    // RLS needs auth.uid() = user_id for room_id IS NULL rows — see
    // daily_answers_require_account.sql; party-room answers are
    // unaffected) and still preserves typed text via
    // useAuthStore.pendingAnswerDraft. Question/styles stay visible to
    // anyone regardless — this is a nudge, never a wall.
    answerRequiresAccountTitle: string;
    answerRequiresAccountMsg: string;
    // Primary button on the prompt above — "account", not "profile", to
    // match the copy's framing (what you get, not what's missing).
    createAccountCta: string;
    // Phase 9 — shown when a signed-in player's answer fails to actually
    // save (syncAnswerToBackend's real persistence catch, app/(tabs)/
    // index.tsx). Generic on purpose: never repeats the raw backend
    // error, same restraint as share.shareFailed below.
    answerSaveFailedMsg: string;
    // "👀 See what others answered" — lets anyone, guest or signed-in,
    // peek at this question's real answers before writing their own (see
    // peekAnswers, app/(tabs)/index.tsx). Viewing is fully open.
    peekAnswersBtn: string;
    // "✍️ Antworten" — the way back from peeking to actually answering
    // THIS question (handleAnswerNow). Shown in the results phase
    // whenever hasAnsweredCurrent is false.
    answerNowBtn: string;
    // Shown when "Nächste Frage" is tapped from an unanswered peek and
    // today's one skip (handleSkipQuestion's "Überspringen") is already
    // used — see handleNextDaily's guard. Advancing past an unanswered
    // question now always costs that same daily skip, however it's
    // reached, so this is the same cap's message.
    skipLimitReachedMsg: string;
    // "❤️ N Reaktionen" — the results winner card's reaction-count line
    // (Phase 2's replacement for solo.votes, which stays reserved for
    // Solo/Party/Starduell's own vote-based flows).
    reactionsCount: (n: number) => string;
    // Near-miss badge on results, reaction-count phrasing — Phase 2's
    // replacement for common.nearMiss (same reservation as above).
    nearMissReactions: (n: number) => string;
    // Block 2B — per question_type placeholder + optional sentence starters
    // for the Heute input (lib/answerStarters.ts). Keyed by
    // questions.question_type; a missing type falls back to `placeholder`.
    answerPrompts: Record<string, { placeholder: string; starters: string[] }>;
    starterChipA11y: (starter: string) => string;
    // Soft limit: the time is over, nothing was sent, the draft stays
    // editable and is only sent by an explicit tap. Takes the seconds so the
    // copy always matches ANSWER_TIME (lib/dailyTimer.ts).
    timeUpDraftKept: (seconds: number) => string;
    timeUpEmpty: (seconds: number) => string;
    // One daily answer per account (lib/dailyAnswerGuard.ts): shown instead
    // of a success moment when this account already answered the question.
    alreadyAnsweredMsg: string;
    // Block 2B — results: the player's own answer card + reaction wording.
    yourAnswerTitle: string;
    ownNoReactionsYet: string;
    resultsSortedHint: string;
    worldMoodHint: string;
    // Block 2B — secondary zone (Antwort/Kommentar des Tages, Wochenarchiv)
    // collapse toggle.
    moreCommunityShow: string;
    moreCommunityHide: string;
  };
  // Same sell-not-block nudge as home.answerRequiresAccountTitle/Msg
  // (lib/signupNudge.ts, t.home.createAccountCta as the button, once per
  // session), reused for every other guest-blocked action — reacting,
  // commenting, following, reporting/blocking — each with a one-line
  // message naming what that action unlocks instead of the answer-specific
  // copy. Report and block deliberately share reportTitle/reportMsg: both
  // are moderation actions ("helping keep it clean").
  signupNudge: {
    conversationTitle: string;
    conversationMsg: string;
    followTitle: string;
    followMsg: string;
    reportTitle: string;
    reportMsg: string;
  };
  progress: {
    xpGained: (n: number) => string;
    levelUp: (n: number) => string;
    // Prefix on Profile's level badge (CompanionXPRing) — marks that ring
    // as player level, not companion progress.
    levelShort: string;
    // Profile, under the rank line — XP left to the next level.
    xpToNextLevel: (xp: number, nextLevel: number) => string;
    streakBrokenTitle: string;
    streakBrokenMsg: string;
    streakBrokenCta: string;
    // Phase 12 — the positive counterpart to streakBroken*, shown as a
    // brief toast (same shape as home.skippedToast, not a modal) when
    // recordAnswerSubmitted() (store/index.ts) reports a genuinely
    // extended streak (changed:true, days>=2) — see
    // app/(tabs)/index.tsx's triggerStreakCelebration.
    streakExtended: (n: number) => string;
    cliffhangerTitle: string;
    cliffhangerLockedHint: string;
    cliffhangerCountdownSuffix: string;
    remindMe: string;
    reminderOn: string;
  };
  solo: {
    question: string;
    roundLabel: string;
    timer45: string;
    changeStyle: string;
    placeholder: string;
    submit: string;
    bestAnswer: string;
    votes: string;
    allResults: string;
    playAgain: string;
  };
  // EFRED Plus + ads (app/plus.tsx, app/plus-look.tsx, app/plus-stats.tsx,
  // components/PlusEntry.tsx, components/AdBanner.tsx).
  plus: {
    name: string;
    badge: string;
    founderBadge: string;
    tagline: string;
    benefitTitle: { noAds: string; looks: string; decks: string; streak: string; room: string; stats: string; badge: string; founder: string };
    benefitBody: { noAds: string; looks: string; decks: string; streak: string; room: string; stats: string; badge: string; founder: string };
    streakSaveReady: string;
    streakSaveUsed: (date: string) => string;
    openRoom: string;
    roomTitle: string;
    roomIntro: string;
    roomTheme: string;
    roomGreeting: string;
    roomGreetingPlaceholder: string;
    roomPreviewTitle: (host: string) => string;
    roomDisallowed: string;
    monthly: string;
    annual: string;
    perMonth: string;
    perYear: string;
    save: (pct: number) => string;
    trial: (days: number) => string;
    cta: string;
    ctaTrial: (days: number) => string;
    restore: string;
    restoreNone: string;
    legal: string;
    terms: string;
    privacy: string;
    soon: string;
    signInFirst: string;
    purchaseFailed: string;
    welcomeTitle: string;
    welcomeBody: string;
    memberTitle: string;
    memberFounder: string;
    renews: (date: string) => string;
    ends: (date: string) => string;
    manage: string;
    openLooks: string;
    openStats: string;
    entryTitle: string;
    entrySub: string;
    entryMemberSub: string;
    adFree: string;
    adLabel: string;
    removeAds: string;
    skin: string;
    skinOriginal: string;
    sourceGift: string;
    sourceAdmin: string;
    adminTitle: string;
    adminIntro: string;
    adminSearch: string;
    adminPaying: (n: number) => string;
    adminGrant: (days: number | null) => string;
    adminRevoke: string;
    adminGifts: string;
    adminNoGifts: string;
    adminUntil: (date: string) => string;
    adminForever: string;
    adminExpired: string;
    adminHasStore: string;
    adminIsAdmin: string;
    adminHasGift: string;
    adminFailed: string;
    adminEntry: string;
    looksTitle: string;
    looksIntro: string;
    aura: string;
    emblem: string;
    frame: string;
    none: string;
    save_: string;
    saved: string;
    saveFailed: string;
    lockedHint: string;
    tryFree: string;
    tryFreeSub: string;
    trialActive: (hours: number) => string;
    trialTooSoon: string;
    adUnavailable: string;
    statsTitle: string;
    statsLocked: string;
    statAnswers: string;
    statActiveDays: string;
    statLongestStreak: string;
    statWins: string;
    statVotes: string;
    statReactions: string;
    statBestHour: string;
    statPercentile: (pct: number) => string;
    statWeeks: string;
    statWeekdays: string;
    weekdayShort: [string, string, string, string, string, string, string];
    statCategories: string;
    statTopReactions: string;
    statTopAnswer: string;
    statLanguages: string;
    statsEmpty: string;
    hourLabel: (h: number) => string;
  };
  // Creator-Bühne (app/stage/host.tsx, app/stage/[code].tsx).
  stage: {
    title: string;
    liveWith: (host: string) => string;
    namePlaceholder: string;
    answerPlaceholder: string;
    send: string;
    sent: (host: string) => string;
    answersCount: (n: number) => string;
    shownTitle: string;
    noneShown: string;
    winner: string;
    closed: string;
    notFound: string;
    loading: string;
    errRateLimited: string;
    errDisallowed: string;
    errFull: string;
    errDuplicate: string;
    errFailed: string;
    hostIntro: string;
    questionPlaceholder: string;
    open: string;
    linkLabel: string;
    copyLink: string;
    copied: string;
    shareLink: string;
    shareMessage: (question: string, url: string) => string;
    pending: string;
    shownTab: string;
    hiddenTab: string;
    show: string;
    hide: string;
    pickWinner: string;
    empty: string;
    counts: (total: number, pending: number) => string;
    closeRound: string;
    newRound: string;
    roundClosed: string;
    notCreator: string;
    profileEntry: string;
    profileEntrySub: string;
    bigView: string;
    listView: string;
  };
  // Language comparison on answers (lib/answerLanguage.ts).
  worldAnswers: {
    compareTitle: string;
    all: string;
    langName: { de: string; ar: string; en: string };
  };
  // Links from outside (lib/links.ts): /join/<CODE> landing, the web
  // build's "get the app" banner.
  webLinks: {
    joinLoading: string;
    joinNotFound: string;
    goHome: string;
    getAppTitle: string;
    getAppBody: string;
    appStore: string;
    playStore: string;
    dismiss: string;
  };
  party: {
    question: string;
    playWithFriends: string;
    playerCount: string;
    // Top-level room-size picker (entry phase, step 1) — group/big each
    // pick a max_players and advance to the existing category/arena
    // picker (freePlayTitle/arenaCardSubtitle below, step 2) before the
    // room is actually created. See PARTY_ROOM_MODES in party.tsx. Used
    // to also have a "duel" entry (2 players, creatable without an
    // account) — removed as redundant with group (2-8 players).
    roomModes: {
      // badge: short pill label on the entry-phase mode card (party.tsx's
      // entryModeCardBadge) — distinct from subtitle, which doubles as the
      // step-2 header line under "Kategorie wählen".
      group: { title: string; subtitle: string; badge: string };
      big: { title: string; subtitle: string; badge: string };
    };
    // Section label (SectionHeaderLine, same pattern as home.discoverSectionTitle)
    // above the quiet Whosaidit/Impostor/Guessme row on the entry screen —
    // added for the "primary modes vs. more ways to play" hierarchy pass.
    moreWaysToPlayTitle: string;
    pickCategoryTitle: string;
    backToModes: string;
    freePlayTitle: string;
    freePlaySubtitle: string;
    arenaCardSubtitle: (arenaName: string) => string;
    orJoin: string;
    // Label above the code input in the entry phase's dashed-border
    // "join by code" card.
    inviteLabel: string;
    guestNamePlaceholder: string;
    codePlaceholder: string;
    join: string;
    invalidCodeTitle: string;
    invalidCodeMsg: string;
    wrongModeCoupleMsg: string;
    wrongModeUnknownMsg: string;
    roomCodeLabel: string;
    shareCode: string;
    copyCode: string;
    copiedConfirm: string;
    shareInvite: string;
    shareMessage: (code: string) => string;
    playersReady: (n: number) => string;
    startGame: string;
    hostHint: string;
    partyRound: string;
    skipQuestionBtn: string;
    placeholder: string;
    submit: string;
    playerLabel: (n: number) => string;
    guestLabel: string;
    // Shown instead of guestLabel when user_id is null AND guest_name is
    // also null — that combination is only reachable via account
    // deletion's ON DELETE SET NULL (room_participants/rooms always
    // require a non-empty guest_name for a genuine guest, enforced
    // server-side in room-actions/index.ts's join_room/create_room), so
    // it's a reliable "this was a real account, now deleted" signal for
    // these two tables specifically. Not safe to reuse for answers/votes —
    // see account_deletion_fk_hardening.sql's follow-up notes.
    deletedUserLabel: string;
    scoreboard: string;
    leaveLobby: string;
    notLoggedInTitle: string;
    notLoggedInMsg: string;
    createNotLoggedInMsg: string;
    createFailedTitle: string;
    createFailedMsg: string;
    nextRoundBtn: string;
    endVotingBtn: string;
    continueBtn: string;
    gameOverTitle: string;
    waitingForHost: string;
    tieTitle: string;
    tieMsg: string;
    tieXpToast: string;
    // Bug #6: heading on the non-winner's own persistent result card at
    // finale/done, shown alongside the winner card(s).
    yourResultLabel: string;
    // Shown to every OTHER participant when the host ends the room early
    // (handleLeave -> end_room) — see room.phase === 'closed' handling.
    // Distinct from a natural game-over ('ended'), which has its own
    // scoreboard/reveal instead of this toast.
    roomClosedTitle: string;
    roomClosedMsg: string;
  };
  fanstage: {
    subLabel: string;
    placeholder: string;
    submit: string;
    pickedLabel: string;
    answersToday: string;
    fanAnswers: string;
    nextQuestion: string;
    hostLabel: string;
    submitted: string;
    yourAnswer: string;
    emptyFeed: string;
    hostOnly: string;
    questionCounter: (n: number) => string;
    fanLabel: (n: number) => string;
  };
  starduell: {
    duelLabel: string;
    leading: string;
  };
  profile: {
    confirmTitle: string;
    confirmMsg: (email: string) => string;
    backToLogin: string;
    spamHint: string;
    forgotPasswordLink: string;
    forgotTitle: string;
    forgotSubtitle: string;
    forgotSubmitBtn: string;
    forgotSentTitle: string;
    forgotSentMsg: (email: string) => string;
    forgotFailedMsg: string;
    logoSubSignup: string;
    logoSubLogin: string;
    loginTab: string;
    signupTab: string;
    usernameLabel: string;
    usernamePlaceholder: string;
    bioLabel: string;
    bioPlaceholder: string;
    bioSaveBtn: string;
    bioSaveFailedMsg: string;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    submitLogin: string;
    submitSignup: string;
    emailTakenMsg: string;
    usernameTakenMsg: string;
    birthYearLabel: string;
    birthYearPlaceholder: string;
    birthYearInvalidMsg: string;
    tooYoungMsg: (minAge: number) => string;
    legalTextBefore: string;
    legalTextTerms: string;
    legalTextBetween: string;
    legalTextPrivacy: string;
    legalTextAfter: string;
    xpHint: (rem: number, lvl: number) => string;
    streakSingular: string;
    streakPlural: string;
    answersLabel: string;
    winsLabel: string;
    logout: string;
    totalScore: string;
    historyTitle: string;
    historyEmpty: string;
    // UX pass, 2026-09-23 — profile.tsx's history section collapsed from
    // a full inline list to a compact summary card (historyCount, plus an
    // optional 1-answer preview reusing historyTitle/historyEmpty as
    // before) that opens app/my-answers.tsx (historyAllTitle) for the
    // full paginated list.
    historyCount: (n: number) => string;
    historyAllTitle: string;
    wonBadge: string;
    avatarUploadFailedMsg: string;
    deleteAccountBtn: string;
    deleteAccountConfirmTitle: string;
    deleteAccountConfirmMsg: string;
    deleteAccountConfirmBtn: string;
    deleteAccountCancelBtn: string;
    deleteAccountFailedMsg: string;
    settingsSectionTitle: string;
    sammlungSectionTitle: string;
  };
  player: {
    levelLabel: string;
    streakSingular: string;
    streakPlural: string;
    xpLabel: string;
    identityTitle: string;
    identityEmpty: string;
    historyTitle: string;
    historyEmpty: string;
    wonBadge: string;
    notFoundTitle: string;
    notFoundMsg: string;
    followersLabel: string;
    followingLabel: string;
    followBtn: string;
    followingBtn: string;
  };
  // Profile Daily Question (profile_daily_question.sql,
  // app/player/[id].tsx) — one public question per user per UTC day.
  profileQuestion: {
    sectionTitle: string;
    askCta: string;
    // "Klarer Empty State" title for the own-profile no-question-yet
    // state (components/ProfileQuestionSection.tsx) — shown above askCta.
    emptyTitle: string;
    composerPlaceholder: string;
    answerPlaceholder: string;
    publishBtn: string;
    // Short status-pill labels (Profile hierarchy pass) — replace
    // closedMsg's long sentence as the primary "is this open" signal,
    // per "kleine Statuslabels statt langer Erklärtexte". closedMsg
    // itself is kept defined (no longer rendered) rather than removed —
    // an unused translation costs nothing, deleting it risks nothing
    // gained.
    statusActive: string;
    statusClosed: string;
    closedMsg: string;
    noAnswersYet: string;
    publishFailedMsg: string;
    answerFailedMsg: string;
    // Own-profile layout (ProfileQuestionSection): "+ new question" CTA on
    // top, "your question today" below, an older closed question only as
    // read-only history underneath — never in place of today's slot.
    newQuestionBtn: string;
    todayTitle: string;
    todayEmpty: string;
    lastQuestionTitle: string;
    nextQuestionHint: string;
  };
  resetPassword: {
    title: string;
    subtitle: string;
    newPasswordLabel: string;
    newPasswordPlaceholder: string;
    confirmPasswordLabel: string;
    confirmPasswordPlaceholder: string;
    submitBtn: string;
    successMsg: string;
    failedMsg: string;
    mismatchMsg: string;
    tooShortMsg: string;
    invalidLinkTitle: string;
    invalidLinkMsg: string;
  };
  feed: {
    // Phase 4 — the For You / Following tab switcher and For You's own
    // empty state.
    // Kartentisch pass — Feed is "the world's table", reached from Heute.
    tableTitle: string;
    backToToday: string;
    forYouTab: string;
    followingTab: string;
    emptyForYouTitle: string;
    emptyForYou: string;
    // Phase 10 P0 — the previously-identical empty-list causes, now told
    // apart (app/(tabs)/feed.tsx's renderEmptyState). guestCta reuses
    // home.createAccountCta rather than a new key — same button copy as
    // every other guest-gated action in the app.
    guestTitle: string;
    guestMsg: string;
    noFollowsTitle: string;
    noFollowsMsg: string;
    discoverCta: string;
    // P0.6 — small secondary link on the Following-empty state, switching
    // to the already-existing For You tab (no new navigation/logic).
    tryForYouCta: string;
    errorTitle: string;
    errorMsg: string;
    retryCta: string;
    // Phase 10 P1 — the "unanswered Daily Question" link above the list
    // (app/(tabs)/feed.tsx's checkDailyStatus/renderHeader).
    dailyQuestionCta: string;
  };
  companion: {
    eggHint: string;
    mysteryHint: string;
    stageLine: (name: string, stage: number) => string;
    // Brief toast after the player's own Daily Question answer. Must never
    // imply the answer itself grew the companion — only other people's
    // reactions to it do (get_style_counts counts received reactions).
    answerToast: (name: string) => string;
    // Which reaction emoji feeds which companion — CompanionShowcase's
    // detail view (grid shows the emoji itself next to each companion).
    fedBy: (emoji: string, name: string) => string;
    showcaseBtn: string;
    showcaseTitle: string;
    // Plain (no emoji) short label for the SAMMLUNG tile row on
    // app/(tabs)/profile.tsx — the tile itself renders its own big emoji
    // icon above this text, so this string stays icon-free.
    tileLabel: string;
    answersCount: (n: number) => string;
    locked: string;
    progressLabel: (count: number, threshold: number, nextStage: number) => string;
    maxStageLabel: string;
    loadingProgress: string;
    // Companion UX pass — the one short sentence explaining the core
    // mechanic ("other people shape your companion"), reused verbatim
    // wherever a brief explainer is warranted (Profile's new prominent
    // companion card, CompanionShowcase's grid). Deliberately one line,
    // not a paragraph.
    growthHint: string;
    // Small badge on whichever companion is currently dominant
    // (CompanionShowcase's grid) — makes "which one is active" explicit
    // instead of relying on the border highlight alone.
    currentBadge: string;
    // components/CompanionEvolutionOverlay.tsx (QA pass, 2026-09-22) — the
    // big-reveal headline for a real companion swap (Fall B). A same-
    // companion stage-up (Fall A) reuses the existing companionCardRef
    // triggerReaction("evolve") animation on app/(tabs)/profile.tsx's own
    // companion card with no separate text — that card's name/stage label
    // is already live-derived, so it reads the new stage the instant it
    // changes. The exact "Dein Begleiter hat sich verändert" framing this
    // task's spec asked for, parameterized by the new companion's name.
    evolvedNewCompanion: (name: string) => string;
    // Strategic realignment Block 1 — the "still forming" state for a
    // player with no received reactions yet (useOwnCompanion returns
    // companion === null). Purely copy: no companion logic depends on it.
    stillFormingTitle: string;
    // Post-answer toast variant for that state (app/(tabs)/index.tsx) —
    // previously a brand-new player got no companion message at all,
    // because the toast only rendered once a companion existed.
    stillFormingToast: string;
    // "Lebendige Begleiter" — what the player's companion says in its
    // speech bubble on Heute (components/CompanionBubble.tsx): `greet` when
    // a question opens, `urgent` in the last 10 seconds. One voice per
    // companion, plus the egg for players whose companion is still forming.
    // Like answerToast, never implies that answering itself grows it.
    voice: Record<"anka" | "dschinn" | "saqr" | "layla" | "fanak" | "egg", { greet: string; urgent: string }>;
    // Small badge on the newest companion's card in the showcase grid
    // (Fanak, 😈 pass) while it's still locked.
    newBadge: string;
  };
  // Strategic realignment Block 1 — components/SocialPayoffCard.tsx, shown
  // in Heute's results phase right after answering while the player's
  // companion is still forming or right after the first answer.
  socialPayoff: {
    liveTitle: string;
    body: string;
    // The four reaction emojis are rendered separately; this is the line
    // under them ("each reaction shapes your companion").
    reactionLegend: string;
    seeAnswerCta: string;
    exploreFeedCta: string;
  };
  // Strategic realignment Block 1 — components/PartyDailyHandoff.tsx, the
  // game-over card in all five room modes.
  partyHandoff: {
    title: string;
    body: string;
    dailyCta: string;
    connectTitle: string;
  };
  // "Party entspannt & stabil" — shared by all five Party modes: the
  // relaxed/timed switch, "wartet noch auf …", taking over a room whose
  // host is gone, "Zurück ins Spiel", plain-words room errors and the
  // card-style game picker on the Party tab (see lib/partyFlow.ts).
  partyFlow: {
    waitingTitle: string;
    allDone: string;
    awayLabel: string;
    doneCount: (done: number, total: number) => string;
    hostMoveOnBtn: string;
    relaxedBadge: string;
    // Reveal screens of the round-based modes: the next round starts by itself.
    autoNextIn: (seconds: number) => string;
    autoEndIn: (seconds: number) => string;
    autoNextNow: string;
    timerOff: string;
    timerOn: (seconds: number) => string;
    timerHostHint: string;
    timerInfo: (seconds: number | null) => string;
    timerUnavailable: string;
    timeUpMoveOn: string;
    retryBtn: string;
    hostGoneTitle: string;
    hostGoneMsg: (name: string) => string;
    claimHostBtn: string;
    claimHostDone: string;
    claimHostTooEarly: string;
    claimHostFailed: string;
    resumeTitle: string;
    resumeSub: (mode: string, code: string) => string;
    resumeBtn: string;
    resumeDismiss: string;
    resumeGone: string;
    errors: {
      rateLimited: string;
      accountRequired: string;
      notFound: string;
      full: string;
      modeMismatch: string;
      alreadyStarted: string;
      minPlayers: (n: number | null) => string;
      network: string;
    };
    hub: {
      title: string;
      howMany: string;
      countAll: string;
      countMany: string;
      fitsBadge: string;
      notYet: (min: number) => string;
      relaxedNote: string;
      modes: {
        crew: { title: string; pitch: string; players: string };
        whosaidit: { title: string; pitch: string; players: string };
        impostor: { title: string; pitch: string; players: string };
        guessme: { title: string; pitch: string; players: string };
        couple: { title: string; pitch: string; players: string };
        big: { title: string; pitch: string; players: string };
      };
    };
  };
  // 5-card day (lib/dailyFive.ts, components/TodayCardExtras.tsx,
  // app/(tabs)/index.tsx): card names, topics, opinion chips, the split and
  // "the other side".
  today5: {
    laneWorld: string;
    laneSport: string;
    laneAi: string;
    opinion: string;
    story: string;
    topics: Record<"world" | "politics" | "war_peace" | "economy" | "climate" | "society" | "health"
      | "sport" | "stars" | "culture" | "internet" | "ai" | "tech" | "future" | "story", string>;
    currentBadge: string;
    contextToggle: string;
    contextHide: string;
    sourceLabel: (name: string) => string;
    pickSideHint: string;
    pickSideDone: string;
    choiceChipA11y: (label: string) => string;
    whyPlaceholder: string;
    storyPlaceholder: (max: number) => string;
    splitTitle: string;
    splitVotes: (n: number) => string;
    splitYou: string;
    splitEmpty: string;
    otherSideTitle: string;
    otherSideHint: string;
  };
  // Admin panel: the 3/5 cards switch, slot names, KI-Vorschläge review
  // (components/AdminWorldDrafts.tsx).
  adminFive: {
    slotName: (slot: number) => string;
    modeTitle: string;
    modeHint: string;
    modeThree: string;
    modeFive: string;
    modeConfirmTitle: (n: number) => string;
    modeConfirmMsgFive: string;
    modeConfirmMsgThree: string;
    modeChanged: (n: number) => string;
    modeFailed: string;
    draftsTitle: string;
    draftsIntro: string;
    draftsCount: (n: number) => string;
    draftsEmpty: string;
    fetchBtn: string;
    fetching: string;
    fetchResult: (n: number) => string;
    fetchCooldown: string;
    fetchNoHeadlines: string;
    fetchNoKey: string;
    fetchFailed: string;
    fetchDailyCap: string;
    fetchForceBtn: string;
    approveBtn: string;
    rejectBtn: string;
    editBtn: string;
    saveApproveBtn: string;
    cancelBtn: string;
    approved: (date: string) => string;
    rejected: string;
    reviewFailed: string;
    sensitivity: { low: string; medium: string; high: string };
    window: (from: string, until: string) => string;
    headline: string;
    context: string;
    options: string;
    noOptions: string;
    why: string;
    startToday: string;
    createTitle: string;
    createHint: string;
    fieldTopic: string;
    fieldQuestion: (lang: string) => string;
    fieldContext: (lang: string) => string;
    fieldSource: string;
    fieldSourceUrl: string;
    fieldOptions: string;
    createBtn: string;
    created: string;
    createFailed: string;
    optionsInvalid: string;
    urlInvalid: string;
    notInstalled: string;
    loadFailed: string;
  };
  // "Dein Charakter" (app/character.tsx, components/CharacterCard.tsx) —
  // stats from get_my_character_stats (supabase/sql/ai_character.sql).
  character: {
    title: string;
    privateNote: string;
    cardTeaser: string;
    open: string;
    numbersTitle: string;
    statAnswers: string;
    statDays: string;
    statStories: string;
    statAvgLength: string;
    statReactions: string;
    statStreak: string;
    majorityTitle: string;
    majorityLabel: (pct: number) => string;
    majorityKinds: { team: string; own: string; rebel: string };
    majorityTooFew: string;
    topicsTitle: string;
    favTypesTitle: string;
    loadFailed: string;
    notAvailable: string;
  };
  // KI-Zwilling (private, opt-in) — supabase/functions/twin.
  twin: {
    title: string;
    intro: string;
    activateBtn: string;
    consentTitle: string;
    consentPoints: string[];
    sensitiveToggle: string;
    privacyLink: string;
    agreeBtn: string;
    cancelBtn: string;
    consentFailed: string;
    buildBtn: string;
    rebuildBtn: string;
    building: string;
    needMore: (have: number, need: number) => string;
    portraitTitle: string;
    portraitMeta: (answers: number, date: string) => string;
    confidence: { low: string; medium: string; high: string };
    traitsTitle: string;
    traits: Record<"head_heart" | "careful_bold" | "tradition_new" | "me_we" | "serious_playful" | "calm_fiery", [string, string]>;
    valuesTitle: string;
    styleTitle: string;
    knowsTitle: string;
    knowsHint: string;
    accuracy: (hits: number, guesses: number) => string;
    chatTitle: string;
    chatHint: string;
    chatPlaceholder: string;
    send: string;
    thinking: string;
    suggestions: string[];
    clearChat: string;
    clearChatConfirm: string;
    you: string;
    twinName: string;
    settingsTitle: string;
    turnOff: string;
    turnOffConfirmTitle: string;
    turnOffConfirmMsg: string;
    turnOffBtn: string;
    errors: { rate_limited: string; model_failed: string; unavailable: string; not_enough: string; failed: string; offline: string };
    guessLoading: string;
    guessLine: (label: string) => string;
    guessHit: string;
    guessMiss: string;
    cardTwinOn: string;
    cardTwinNew: string;
    paused: string;
  };
  // Admin panel: the KI-Zwilling switch (components/AdminTwinPanel.tsx).
  adminTwin: {
    title: string;
    hint: string;
    modes: { off: string; admins: string; all: string };
    overview: (consents: number, personas: number, messages7d: number) => string;
    accuracy: (hits: number, guesses: number) => string;
    changed: (mode: string) => string;
    failed: string;
    confirmAllTitle: string;
    confirmAllMsg: string;
    confirmBtn: string;
    cancelBtn: string;
  };
  share: {
    shareBtn: string;
    dialogTitle: string;
    shareFailed: string;
    wonBadge: string;
    winningAnswerLabel: string;
    levelBadge: (level: number) => string;
    hookLine: string;
    // Phase 10 P0 — small label above the deep-link line printed on the
    // shared card (ShareCard.tsx/DailySummaryShareCard.tsx's `shareLink`
    // prop) — the return path back into EFRED. Not shown when shareLink
    // is undefined (e.g. the answer hasn't synced to the backend yet).
    linkHint: string;
    shareAllBtn: string;
    shareAllDialogTitle: string;
    shareAllSubhead: string;
  };
  // Feature #3: first-time tutorial overlay (components/TutorialOverlay.tsx),
  // shown once per device after login — see TUTORIAL_KEY there. Fixed 5
  // slides, tuple arrays (not a per-slide sub-object) matching the existing
  // couple.levelNames precedent for a fixed-length translated list.
  tutorial: {
    skipBtn: string;
    nextBtn: string;
    doneBtn: string;
    slideTitles: [string, string, string, string, string];
    slideBodies: [string, string, string, string, string];
  };
  notifications: {
    prePromptMsg: string;
    prePromptYes: string;
    prePromptLater: string;
    dailyReminderBody: string;
    streakGuardBody: (days: number) => string;
    settingsLabel: string;
    settingsHint: string;
    permissionDeniedMsg: string;
    engagementSettingsLabel: string;
    engagementSettingsHint: string;
    // Local notification scheduled at sealed_until when a Zeitkapsel entry
    // is created — see lib/notifications.ts's scheduleTimeCapsuleNotification.
    timeCapsuleReadyBody: string;
  };
  // In-app notification center (bell in the Feed header) — distinct from
  // `notifications` above, which is push/local-reminder settings copy.
  notificationCenter: {
    title: string;
    emptyMsg: string;
    followText: (name: string) => string;
    commentText: (name: string) => string;
    reactionText: (name: string) => string;
    // New (QA pass, 2026-09-22): commentReactionText/evolutionText are new
    // types (supabase/sql/engagement_notifications_v2.sql).
    // profileQuestionAnswerText fixes a pre-existing gap — that type was
    // already live on the DB (profile_daily_question.sql) but had no
    // client-side text, so it silently fell through to reactionText.
    commentReactionText: (name: string) => string;
    profileQuestionAnswerText: (name: string) => string;
    evolutionText: string;
    // content_removed_notifications.sql / profile_question_published_notify.sql
    answerRemovedText: string;
    commentRemovedText: string;
    profileQuestionPublishedText: (name: string) => string;
    // "Alle" | "Für dich" (friends' answers to today's cards)
    allTab: string;
    forYouTab: string;
    forYouEmpty: string;
    forYouNoFollows: string;
    forYouFindFriends: string;
    justNowLabel: string;
    minutesAgoLabel: (n: number) => string;
    hoursAgoLabel: (n: number) => string;
    daysAgoLabel: (n: number) => string;
    loadFailedMsg: string;
  };
  // app/answer/[id].tsx — the standalone single-answer view a comment/
  // reaction notification tap lands on.
  answerDetail: {
    notFoundMsg: string;
  };
  // app/question/[id].tsx — all-answers view for one question (Letzte
  // Woche's tap-through destination), distinct from answerDetail above.
  questionDetail: {
    emptyMsg: string;
  };
  sound: {
    settingsLabel: string;
    settingsHint: string;
  };
  // app/settings.tsx — dedicated settings screen reached from profile.tsx's
  // "Einstellungen" row; the individual toggles/buttons it hosts keep their
  // copy in `notifications`/`sound`/`profile` above, this section only holds
  // strings that belong to the screen itself (title, language row label).
  settings: {
    screenTitle: string;
    languageLabel: string;
    legalSectionTitle: string;
    privacyPolicyLabel: string;
    termsOfServiceLabel: string;
  };
  ranks: {
    titles: [string, string, string, string, string];
  };
  leaderboard: {
    entryPoint: string;
    title: string;
    totalHeader: string;
    totalXpLabel: string;
    emptyMsg: string;
    loadFailed: string;
    // app/leaderboard.tsx's two tabs — global (get_global_leaderboard,
    // top 100 worldwide) vs friends (get_friends_leaderboard, existing).
    globalTab: string;
    friendsTab: string;
    // Shown as a separate card at the bottom of the global tab when the
    // caller doesn't appear in the top 100 — see get_my_global_rank.
    myRankLabel: (rank: number) => string;
    // Plain (no emoji) short label for the SAMMLUNG tile row on
    // app/(tabs)/profile.tsx — see companion.tileLabel above.
    tileLabel: string;
  };
  answerOfTheDay: {
    title: string;
    subtitle: string;
  };
  // Feature #4 — "Kommentar des Tages" compact card, shown below Antwort
  // des Tages in the same Community section (app/(tabs)/index.tsx). Only
  // a title is needed — the comment text/question/author come from the
  // server data itself, not translated copy.
  commentOfTheDay: {
    title: string;
  };
  // "Letzte Woche" — collapsible archive of the past 7 days' daily
  // questions, below the Community section (app/(tabs)/index.tsx). Date
  // group headers ("Montag, 28. Juli") are formatted via
  // Date#toLocaleDateString with the active language's locale, not a
  // translation key — see the section's render code.
  weeklyArchive: {
    sectionTitle: string;
    statsLine: (totalAnswers: number, totalQuestions: number) => string;
    openPill: (n: number) => string;
    // Weekday abbreviations for the day-strip tiles, indexed by
    // Date#getDay() (0 = Sunday … 6 = Saturday).
    weekdayAbbr: string[];
    topAnswerLabel: (n: number) => string;
    answeredBadge: string;
    footerStats: (answers: number, comments: number) => string;
    viewAllCta: string;
    waitingLabel: (n: number) => string;
    catchUpCta: string;
    emptyMsg: string;
    modalTitle: string;
    xpHint: (n: number) => string;
    submitFailedMsg: string;
  };
  search: {
    placeholder: string;
    prompt: string;
    noResults: string;
  };
  // Follower/following list screen (app/followers.tsx) — reached by tapping
  // the follower/following count on profile.tsx or player/[id].tsx.
  followList: {
    followersTitle: string;
    followingTitle: string;
    followersEmpty: string;
    followingEmpty: string;
  };
  couple: {
    cardTitle: string;
    cardSubtitle: string;
    // Pill badge on the entry-phase mode card (party.tsx), matching the 3
    // room-size cards' roomModes.*.badge.
    badgeLabel: string;
    // "Erstes Kapitel" (new couples) / "Tiefe Verbindung" (long-term
    // couples) — the two sub-mode cards that replaced the single Paar card
    // on the Party screen (see party.tsx's coupleModeCards). Same
    // title/subtitle/badge shape as cardTitle/cardSubtitle/badgeLabel
    // above, just one pair per sub-mode instead of one for the whole mode.
    newModeCardTitle: string;
    // Emoji-free sibling of newModeCardTitle/deepModeCardTitle — same text,
    // no leading emoji, for renderers that show the icon and label as
    // separate elements (party.tsx's coupleSubRow pills) instead of parsing
    // it back out of the emoji-prefixed string.
    newModeLabel: string;
    newModeCardSubtitle: string;
    newModeBadgeLabel: string;
    deepModeCardTitle: string;
    deepModeLabel: string;
    deepModeCardSubtitle: string;
    deepModeBadgeLabel: string;
    entryTitle: string;
    entrySub: string;
    nextLevelHint: string;
    // count: how many sub-levels THIS room's path covers — 8 for a plain
    // "Zu zweit" room, 4 for "Erstes Kapitel"/"Tiefe Verbindung" (see
    // couple.tsx's entryPreviewRange).
    levelPathCaption: (count: number) => string;
    createRoom: string;
    youBecomeHost: string;
    orJoin: string;
    guestNamePlaceholder: string;
    codePlaceholder: string;
    join: string;
    invalidCodeTitle: string;
    invalidCodeMsg: string;
    wrongModeNotCoupleMsg: string;
    notLoggedInTitle: string;
    notLoggedInMsg: string;
    createFailedTitle: string;
    createFailedMsg: string;
    roomCodeLabel: string;
    shareCode: string;
    copyCode: string;
    copiedConfirm: string;
    shareInvite: string;
    shareMessage: (code: string) => string;
    waitingForPartner: string;
    levelNames: [string, string, string, string, string, string, string, string];
    levelUpTitle: (levelIndex: number) => string;
    levelUpSubtitle: (levelIndex: number) => string;
    levelUpContinue: string;
    roundLabel: (n: number, total: number) => string;
    placeholder: string;
    submit: string;
    waitingForYou: string;
    bothAnswered: string;
    yourAnswer: string;
    partnerAnswer: string;
    agreeButton: string;
    disagreeButton: string;
    waitingForPartnerChoice: string;
    matchedToast: string;
    nextQuestion: string;
    compatTitleNew: string;
    compatTitleDeep: string;
    compatLabelNew: (percentage: number) => string;
    compatLabelDeep: (percentage: number) => string;
    questionsAgreedLabel: (agreed: number, total: number) => string;
    shareCompatButton: string;
    leaveLobby: string;
  };
  // "Wer hat das gesagt?" — a Party variant reached via its own card on
  // app/(tabs)/play/party.tsx (like couple's card), but played on its own
  // screen (app/(tabs)/play/whosaidit.tsx): same answer-submission step as
  // Party, then every player guesses who wrote each anonymous answer
  // instead of voting for the best one.
  whosaidit: {
    cardTitle: string;
    cardSubtitle: string;
    badgeLabel: string;
    entryTitle: string;
    entrySub: string;
    pickCategoryTitle: string;
    freePlayTitle: string;
    freePlaySubtitle: string;
    arenaCardSubtitle: (arenaName: string) => string;
    createRoom: string;
    youBecomeHost: string;
    orJoin: string;
    codePlaceholder: string;
    join: string;
    invalidCodeTitle: string;
    invalidCodeMsg: string;
    wrongModeMsg: string;
    notLoggedInTitle: string;
    notLoggedInMsg: string;
    createFailedTitle: string;
    createFailedMsg: string;
    roomCodeLabel: string;
    shareCode: string;
    copyCode: string;
    copiedConfirm: string;
    shareInvite: string;
    shareMessage: (code: string) => string;
    playersReady: (n: number) => string;
    startGame: string;
    hostHint: string;
    // Shown under the disabled Start button whenever the lobby has fewer
    // than 3 players — see room-actions/index.ts's start_game min-3 check.
    minPlayersHint: (current: number) => string;
    leaveLobby: string;
    roundLabel: (n: number, total: number) => string;
    placeholder: string;
    submit: string;
    waitingForOthers: string;
    startGuessingBtn: string;
    guessingTitle: string;
    yourAnswerLabel: string;
    progressLabel: (assigned: number, total: number) => string;
    submitGuessesBtn: string;
    guessesSubmittedWaiting: string;
    closeGuessingBtn: string;
    revealTitle: string;
    realAuthorLabel: (name: string) => string;
    correctBadge: string;
    wrongBadge: string;
    noOneGuessed: string;
    roundScoreLabel: (correct: number, fooled: number, xp: number) => string;
    scoreboardTitle: string;
    continueBtn: string;
    gameOverTitle: string;
    waitingForHost: string;
  };
  // "Der Hochstapler" — hidden-role deduction Party variant reached via
  // its own card on app/(tabs)/play/party.tsx (like couple/whosaidit), own
  // screen (app/(tabs)/play/impostor.tsx): every player answers their own
  // assigned question variant (never told which), then everyone sees
  // every answer with its author's name and votes for who they suspect
  // got the odd one out.
  impostor: {
    cardTitle: string;
    cardSubtitle: string;
    badgeLabel: string;
    entryTitle: string;
    entrySub: string;
    pickCategoryTitle: string;
    freePlayTitle: string;
    freePlaySubtitle: string;
    arenaCardSubtitle: (arenaName: string) => string;
    orJoin: string;
    codePlaceholder: string;
    join: string;
    invalidCodeTitle: string;
    invalidCodeMsg: string;
    wrongModeMsg: string;
    notLoggedInTitle: string;
    notLoggedInMsg: string;
    createFailedTitle: string;
    createFailedMsg: string;
    roomCodeLabel: string;
    shareCode: string;
    copyCode: string;
    copiedConfirm: string;
    shareInvite: string;
    shareMessage: (code: string) => string;
    playersReady: (n: number) => string;
    startGame: string;
    hostHint: string;
    // Shown under the disabled Start button whenever the lobby has fewer
    // than 4 players — see room-actions/index.ts's start_game min-4 check.
    minPlayersHint: (current: number) => string;
    leaveLobby: string;
    roundLabel: (n: number, total: number) => string;
    placeholder: string;
    submit: string;
    waitingForOthers: string;
    startAccusingBtn: string;
    accusingTitle: string;
    accusingSub: string;
    yourAnswerLabel: string;
    voteConfirmedLabel: (name: string) => string;
    voteSubmittedWaiting: string;
    closeAccusingBtn: string;
    revealTitle: string;
    variantALabel: string;
    variantBLabel: string;
    impostorRevealLabel: (name: string) => string;
    survivedLabel: string;
    caughtLabel: string;
    // Shown instead of survivedLabel/caughtLabel when the impostor's
    // account was deleted before this reveal was (re)viewed — votes
    // against them can no longer be counted (impostor_rounds.
    // impostor_user_id is null), so asserting either outcome, including
    // survivedLabel's "+15 XP" text, would state something we can't
    // verify. The XP itself was already correctly awarded server-side at
    // round-close time (see close_impostor_round) — this is purely about
    // not re-asserting an unverifiable outcome on a later redisplay.
    unknownOutcomeLabel: string;
    correctVoteBadge: string;
    wrongVoteBadge: string;
    votedForLabel: (suspect: string) => string;
    didNotVoteLabel: string;
    roundScoreLabel: (xp: number) => string;
    scoreboardTitle: string;
    continueBtn: string;
    gameOverTitle: string;
    waitingForHost: string;
  };
  guessme: {
    cardTitle: string;
    cardSubtitle: string;
    badgeLabel: string;
    entryTitle: string;
    entrySub: string;
    pickCategoryTitle: string;
    freePlayTitle: string;
    freePlaySubtitle: string;
    arenaCardSubtitle: (arenaName: string) => string;
    orJoin: string;
    codePlaceholder: string;
    join: string;
    invalidCodeTitle: string;
    invalidCodeMsg: string;
    wrongModeMsg: string;
    notLoggedInTitle: string;
    notLoggedInMsg: string;
    createFailedTitle: string;
    createFailedMsg: string;
    roomCodeLabel: string;
    shareCode: string;
    copyCode: string;
    copiedConfirm: string;
    shareInvite: string;
    shareMessage: (code: string) => string;
    playersReady: (n: number) => string;
    startGame: string;
    hostHint: string;
    // Shown under the disabled Start button whenever the lobby has fewer
    // than 3 players — see room-actions/index.ts's start_game min-3 check.
    minPlayersHint: (current: number) => string;
    leaveLobby: string;
    roundLabel: (n: number, total: number) => string;
    placeholder: string;
    submit: string;
    // Non-target's waiting screen while the target answers.
    waitingForTargetLabel: (name: string) => string;
    yourTurnLabel: string;
    predictTitle: string;
    predictSub: (name: string) => string;
    predictPlaceholder: string;
    submitPredictionBtn: string;
    predictionSubmittedWaiting: string;
    waitingForPredictions: string;
    startJudgingBtn: string;
    judgingTitle: string;
    judgingSub: string;
    yourAnswerLabel: string;
    hitLabel: string;
    missLabel: string;
    judgingDoneBtn: string;
    waitingForJudging: string;
    // Host force-advance (see MULTIPLAYER_EDGE_CASES.md §4 and the brief
    // that scoped this) — only ever shown to the host, after a 30s delay,
    // when whoever was supposed to act (the round's target) isn't around.
    forceSkipBtn: string;
    forceSkipWarning: string;
    forceCloseBtn: string;
    forceCloseWarning: string;
    revealTitle: string;
    realAnswerLabel: string;
    correctBadge: string;
    wrongBadge: string;
    predictorXpLabel: (xp: number) => string;
    targetXpLabel: (xp: number) => string;
    scoreboardTitle: string;
    continueBtn: string;
    gameOverTitle: string;
    waitingForHost: string;
  };
  admin: {
    title: string;
    statsTab: string;
    questionsTab: string;
    usersTab: string;
    selfTab: string;
    reportsTab: string;
    // "📊 Übersicht" — stat-card grid + "Neue Registrierungen" list. See
    // get_admin_stats/get_recent_signups in supabase/sql/admin_stats.sql.
    statsSectionTitle: string;
    refreshBtn: string;
    statsLoadFailedMsg: string;
    statTotalUsers: string;
    statNewUsers24h: string;
    statNewUsers7d: string;
    statActiveUsers24h: string;
    statAnswersToday: string;
    statAnswersTodayBreakdown: (daily: number, party: number) => string;
    statActiveRooms: string;
    statActiveRoomsPlayers: (n: number) => string;
    signupsTitle: string;
    signupsEmpty: string;
    signupsLoadFailedMsg: string;
    signupAnsweredBadge: string;
    signupNotAnsweredBadge: string;
    // "📡 Push-Registrierung" diagnostic list — see
    // get_recent_push_registration_log in supabase/sql/
    // push_registration_log.sql.
    pushLogSectionTitle: string;
    pushLogEmpty: string;
    pushLogOutcomeGrantedTokenSaved: string;
    pushLogOutcomePermissionDenied: string;
    pushLogOutcomePermissionDismissed: string;
    pushLogOutcomeTokenCallThrew: string;
    pushLogOutcomeDbWriteFailed: string;
    pushLogOutcomeUnsupportedPlatform: string;
    searchQuestionsPlaceholder: string;
    searchByNumberPlaceholder: string;
    numberResultLabel: (n: number) => string;
    numberNotFoundMsg: (n: number) => string;
    sortByLabel: string;
    sortByUpdated: string;
    sortByCategory: string;
    sortByCreated: string;
    updatedAtLabel: (date: string) => string;
    noQuestions: string;
    deleteBtn: string;
    deleteQuestionConfirmTitle: string;
    deleteQuestionConfirmMsg: (text: string) => string;
    deleteQuestionFailed: string;
    allCategory: string;
    coupleModeCategory: string;
    communityCategory: string;
    inactiveBadge: string;
    reviewedBadge: string;
    reviewedCountLabel: (reviewed: number, total: number, pct: number) => string;
    onlyUnreviewedFilter: string;
    markReviewedBtn: string;
    markReviewedFailed: string;
    loadMoreQuestions: string;
    editBtn: string;
    saveBtn: string;
    textDeLabel: string;
    textArLabel: string;
    textEnLabel: string;
    categoryLabel: string;
    tierLabel: string;
    tierJunior: string;
    tierStandard: string;
    tierAdult: string;
    updateQuestionFailed: string;
    // question_type picker (inline editor) + filter chip row ("Alle
    // Fragen") + the small label shown on question rows — see
    // supabase/sql/question_types.sql + question_types_v2_enum.sql.
    // allTypes is the filter row's "no filter" chip, same role as
    // allCategory above.
    questionTypeLabel: string;
    allTypes: string;
    typeHypothetical: string;
    typeConfession: string;
    typeMemory: string;
    typeDilemma: string;
    typeHotTake: string;
    typePrediction: string;
    typePersuade: string;
    typeSuperlative: string;
    typeJudgment: string;
    typePerspective: string;
    dailyQuestionTitle: string;
    dailySlotLabel: (slot: number) => string;
    dailyAutoBadge: string;
    noDailyQuestion: string;
    pickNewDailyBtn: string;
    setDailyQuestionFailed: string;
    noCandidateQuestions: string;
    browseQuestionsBtn: string;
    pickerModalTitle: (slot: number) => string;
    pickerSelectBtn: string;
    pickerSettingFailedMsg: string;
    confirmDailyBtn: string;
    confirmDailyHint: string;
    confirmDailySuccessMsg: string;
    confirmDailyFailedMsg: string;
    confirmedForDate: (date: string) => string;
    notConfirmedYet: string;
    resetDailyBtn: string;
    resetDailyDisabledHint: string;
    resetDailyConfirmTitle: string;
    resetDailyConfirmMsg: string;
    resetDailySuccessMsg: string;
    resetDailyFailedMsg: string;
    searchUserPlaceholder: string;
    noUsers: string;
    statXp: string;
    statLevel: string;
    statAnswers: string;
    statWins: string;
    clearLocalBtn: string;
    deleteDbBtn: string;
    deleteAnswersConfirmTitle: string;
    deleteAnswersConfirmMsg: (username: string) => string;
    deleteAnswersFailed: string;
    deleteDone: string;
    resetPasswordBtn: string;
    resetPasswordConfirmTitle: string;
    resetPasswordConfirmMsg: (email: string) => string;
    resetPasswordSuccessMsg: (email: string) => string;
    resetPasswordFailedMsg: string;
    resetPasswordLookupFailedMsg: string;
    selfIntro: string;
    answeredCountLabel: (n: number) => string;
    selfDeleteBtn: string;
    selfDeleteConfirmMsg: string;
    cancel: string;
    localOnlyHint: string;
    submissionsTitle: string;
    submissionsEmpty: string;
    submissionReasonLabel: string;
    submissionSubmittedLabel: (date: string) => string;
    approveBtn: string;
    rejectBtn: string;
    approveConfirmTitle: string;
    approveShowAuthorLabel: string;
    approveConfirmBtn: string;
    approveFailedMsg: string;
    rejectPromptTitle: string;
    rejectNotePlaceholder: string;
    rejectConfirmBtn: string;
    rejectFailedMsg: string;
    reportsTitle: string;
    reportsEmpty: string;
    reportsQuestionLabel: string;
    reportsAnswerLabel: string;
    reportsNoteLabel: string;
    reportsReportedBy: (username: string) => string;
    // report_answer() requires auth.uid() (see reports.sql) — a guest can
    // never file a report, so a null reporter_username here can only mean
    // the reporting account was later deleted (reports.reporter_id is
    // ON DELETE SET NULL — account_deletion_fk_hardening.sql), never "a
    // guest reported this". Renamed from reportsReportedByGuest, which
    // was actively misleading once that constraint could fire.
    reportsReportedByDeleted: string;
    reportsCountLabel: (n: number) => string;
    reportsDismissBtn: string;
    reportsRemoveBtn: string;
    reportsDismissFailedMsg: string;
    reportsRemoveFailedMsg: string;
  };
  report: {
    flagLabel: string;
    modalTitle: string;
    reasons: Record<ReportReasonKey, string>;
    notePlaceholder: string;
    submitBtn: string;
    cancelBtn: string;
    thanksMsg: string;
    failedMsg: string;
    alreadyReportedHint: string;
  };
  comments: {
    sectionTitle: (n: number) => string;
    placeholder: string;
    postBtn: string;
    emptyMsg: string;
    charCounter: (used: number, max: number) => string;
    postFailedMsg: string;
    rateLimitMsg: string;
    profanityMsg: string;
    menuLabel: string;
    reportBtn: string;
    blockBtn: string;
    blockConfirmTitle: string;
    blockConfirmMsg: string;
    blockConfirmBtn: string;
    cancelBtn: string;
    blockedToast: string;
    blockFailedMsg: string;
  };
  submitQuestion: {
    title: string;
    mainLangLabel: string;
    textDeLabel: string;
    textDePlaceholder: string;
    textArLabel: string;
    textArPlaceholder: string;
    textEnLabel: string;
    textEnPlaceholder: string;
    optionalTag: string;
    categoryLabel: string;
    reasonLabel: string;
    reasonPlaceholder: string;
    showAuthorLabel: string;
    // Short line beneath the toggle above, explaining what the unchecked
    // state actually looks like once the question goes live — see
    // questionCredit.anonymous, same wording.
    showAuthorHint: string;
    submitBtn: string;
    successTitle: string;
    successHint: string;
    doneBtn: string;
    limitReachedMsg: string;
    submitFailedMsg: string;
    notLoggedInMsg: string;
    // components/SubmitQuestionTile.tsx's full-width "MEHR ENTDECKEN" tile
    // — tileLabel mirrors `title` above (icon rendered separately by the
    // tile, same convention as timeCapsule.tileLabel/journeys.tileLabel).
    // tileStatusDefault/SubmittedToday/LimitReached are the three status
    // states (see hasSubmittedToday/getMyPendingCount in lib/supabase.ts).
    tileLabel: string;
    tileStatusDefault: string;
    tileStatusSubmittedToday: string;
    tileStatusLimitReached: string;
    // components/SubmitQuestionPrompt.tsx — the end-of-day card shown once
    // all three daily questions are answered (app/(tabs)/index.tsx's
    // !hasMoreDaily block, alongside CliffhangerCard). Same three states as
    // the tile above; promptLimitTitle pairs with the existing
    // limitReachedMsg as its body rather than a new duplicate string.
    promptTitle: string;
    promptBody: string;
    promptBtn: string;
    promptSubmittedTitle: string;
    promptSubmittedBody: string;
    promptLimitTitle: string;
  };
  // components/QuestionAttribution.tsx's three states.
  questionCredit: {
    by: (username: string) => string;
    anonymous: string;
    ownQuestion: string;
  };
  // app/(tabs)/index.tsx's Zeitkapsel card — solo mode, seal an answer for
  // 6 months, reveal it alongside a fresh one. See components/TimeCapsuleCard.tsx.
  timeCapsule: {
    modalPlaceholder: string;
    charCounter: (used: number, max: number) => string;
    sealBtn: string;
    sealedConfirmTitle: string;
    sealedConfirmMsg: (date: string) => string;
    sealedConfirmDoneBtn: string;
    pastAnswerLabel: string;
    reflectPrompt: string;
    reflectPlaceholder: string;
    reflectSubmitBtn: string;
    comparisonPastLabel: string;
    comparisonNowLabel: string;
    doneBtn: string;
    loadFailedMsg: string;
    submitFailedMsg: string;
    revealFailedMsg: string;
    noQuestionMsg: string;
    // submit_time_capsule_entry's MONTHLY_LIMIT_REACHED — one new capsule
    // per calendar month (supabase/sql/time_capsule.sql). Realistically
    // only a race (e.g. same account on two devices), since the write
    // flow already isn't reachable once this month's slot is used.
    monthlyLimitMsg: string;
    // Plain (no emoji) short label + one-word status line for the compact
    // "MEHR ENTDECKEN" tile on app/(tabs)/index.tsx — the tile renders its
    // own icon above these, so tileLabel stays icon-free (see
    // profile.tsx's companion.tileLabel for the same pattern).
    tileLabel: string;
    tileStatusReady: string;
    tileStatusLocked: string;
    tileStatusWrite: string;
  };
  // app/(tabs)/index.tsx's "Kategorie-Reisen" section (components/JourneyCard.tsx)
  // and the profile badges section (app/(tabs)/profile.tsx).
  journeys: {
    sectionTitle: string;
    progressLabel: (current: number, total: number) => string;
    completedLabel: string;
    startBtn: string;
    continueBtn: string;
    questionCounter: (current: number, total: number) => string;
    placeholder: string;
    charCounter: (used: number, max: number) => string;
    submitBtn: string;
    completionTitle: string;
    completionXpMsg: (n: number) => string;
    completionBadgeMsg: string;
    completionDoneBtn: string;
    loadFailedMsg: string;
    submitFailedMsg: string;
    // Plain (no emoji) short label + status for the compact "MEHR
    // ENTDECKEN" tile on app/(tabs)/index.tsx — see timeCapsule.tileLabel
    // above for the same pattern.
    tileLabel: string;
    tileActiveStatus: (n: number) => string;
    tileDiscoverStatus: string;
  };
  badges: {
    sectionTitle: string;
    tileLabel: string;
    emptyMsg: string;
  };
}

export const translations: Record<Lang, Translations> = {
  DE: {
    common: {
      styles: { funny: "Witzig", honest: "Ehrlich", brave: "Mutig", empathy: "Empathie", cheeky: "Frech" },
      ownTag:      "Du",
      yourPick:    "Deine Wahl",
      voteHint:    "❤ wählen",
      noAnswer:    "(keine Antwort)",
      chooseStyle: "Wähle deinen Stil",
      voteForBest: "Stimme für die beste Antwort",
      skipVoting:  "Weiter",
      noOtherAnswersYet: "Noch hat niemand sonst geantwortet. Schau später wieder vorbei!",
      followers:   "Follower",
      submitAnswer:"Antwort senden",
      nearMiss:    (n) => `Nur ${n} Stimme${n === 1 ? "" : "n"} gefehlt! 😤`,
      comboBadge:  (n) => `🔥 ${n}x COMBO`,
      dismiss: "Schließen",
      endRoomConfirmTitle: "Raum verlassen?",
      endRoomConfirmMsg: "Als Host beendest du damit den Raum für alle Mitspieler.",
      endRoomConfirmYes: "Raum beenden",
      endRoomConfirmCancel: "Abbrechen",
    },
    tabs: {
      heute:     "Heute",
      feed:      "Feed",
      party:     "Party",
      community: "Community",
      profil:    "Ich",
      admin:     "Admin",
    },
    community: {
      guestSubtitle: "Melde dich an, um eine eigene Frage zu stellen oder zu antworten.",
      stageEyebrow: "COMMUNITY",
      stageTagline: "Stell eine Frage. Hör zu. Sei ehrlich.",
    },
    safety: {
      disallowedContentMsg: "Deine Antwort enthält unangemessene Sprache und wurde nicht veröffentlicht.",
      interactionBlockedMsg: "Das ist nicht möglich – einer von euch hat den anderen blockiert.",
      accountSuspendedMsg: "Dein Konto wurde wegen Verstößen gegen die Nutzungsbedingungen gesperrt. Bei Fragen wende dich an den Support.",
      blockUserBtn: "Nutzer blockieren",
      unblockBtn: "Blockierung aufheben",
      unblockedToast: "Blockierung aufgehoben.",
      unblockFailedMsg: "Aufheben fehlgeschlagen. Bitte versuch es erneut.",
      supportRowLabel: "Support & Kontakt",
      supportFallbackTitle: "Support",
      supportFallbackMsg: (email) => `Schreib uns an: ${email}`,
      consentBefore: "Ich akzeptiere die ",
      consentAfter: ". Beleidigende oder missbräuchliche Inhalte sind nicht erlaubt.",
      consentRequiredMsg: "Bitte akzeptiere die Nutzungsbedingungen und die Datenschutzerklärung.",
      adminSuspendBtn: "Autor sperren",
      adminSuspendConfirmTitle: "Autor sperren?",
      adminSuspendConfirmMsg: "Der Autor kann danach nichts mehr posten, kommentieren, reagieren oder folgen.",
      adminSuspendedToast: "Autor gesperrt.",
      adminSuspendNotPossibleMsg: "Diese Antwort hat keinen Account-Autor (Gast oder gelöscht).",
      adminSuspendFailedMsg: "Sperren fehlgeschlagen.",
      moreActionsLabel: "Weitere Optionen",
      reportAction: "Melden",
      cancelAction: "Abbrechen",
      blockConfirmTitle: (name) => `${name} blockieren?`,
      blockConfirmMsg: "Diese Person kann dir dann nicht mehr folgen, deine Beiträge nicht kommentieren oder darauf reagieren und dir keine Benachrichtigungen mehr auslösen. Du siehst ihre Inhalte nicht mehr. Du kannst das jederzeit in ihrem Profil aufheben.",
      blockedToastNamed: (name) => `${name} ist blockiert.`,
      blockFailedMsg: "Blockieren fehlgeschlagen. Bitte versuch es erneut.",
      someUser: "Diese Person",
      adminSuspensionsTitle: "Gesperrte Nutzer",
      adminSearchPlaceholder: "Benutzername suchen …",
      adminSearchNoResults: "Keine Nutzer gefunden.",
      adminNoSuspensions: "Keine gesperrten Nutzer.",
      adminSuspendUserBtn: "Sperren",
      adminUnsuspendBtn: "Entsperren",
      adminUserSuspendedToast: (name) => `${name} wurde gesperrt.`,
      adminUserUnsuspendedToast: (name) => `${name} wurde entsperrt.`,
      adminLoadFailedMsg: "Laden fehlgeschlagen.",
    },
    onboarding: {
      skip:           "Überspringen",
      card1Title:     "Was wäre wenn?",
      card1Subtitle:  "Beantworte jeden Tag eine neue hypothetische Frage — ganz in deinem Stil.",
      card2Title:     "Wie sehen dich andere?",
      card2Subtitle:  "Andere reagieren auf deine Antworten — und du auf ihre.",
      card3Title:     "Dein Begleiter",
      card3Subtitle:  "Wie andere auf dich reagieren, formt deinen Begleiter. Am Anfang ist er noch im Entstehen.",
      chooseLanguage: "Wähle deine Sprache",
      chooseLanguageSubtitle: "Danach geht's direkt los.",
    },
    home: {
      slogan:        "Was denkt die Welt gerade?",
      question:      "Was wäre wenn du dein Lebensziel heute erreichst?",
      dailyProgress: (current, total) => `Frage ${current} von ${total}`,
      nextQuestionBtn: "Nächste Frage",
      deckLabel: (n, total) => `Karte ${n} von ${total}`,
      playCardBtn: "Karte ausspielen",
      discardCardBtn: "Karte abwerfen ⏭️",
      peekCardsBtn: "Karten der anderen",
      nextCardBtn: "Nächste Karte ziehen 🃏",
      othersCardsTitle: "Die Karten der anderen",
      trumpLabel: "Trumpf · die meisten Reaktionen",
      trumpStamp: "👑 Trumpf",
      playedStamp: "Gespielt ✓",
      emptyTable: "Noch liegt keine andere Karte auf dem Tisch – du bist früh dran.",
      worldPulseShort: (count) => `🌍 ${count} haben heute gespielt`,
      dayDoneTitle: "Alle Karten gespielt",
      discoverFeedCta: "Weiter zum Tisch der Welt",
      placeholder:   "Deine Antwort… (max. 150 Zeichen)",
      worldMood:     "Weltstimmung heute",
      allAnswers:    "Alle Antworten",
      editAnswer:    "Antwort ändern",
      profileMsg:    "Erstelle ein Profil — speichere deine Antworten, sammle XP und schalte mehr frei!",
      profileCta:    "Profil erstellen",
      liveBadge:       "🌍 HEUTE",
      worldPulseTeaser: (count) => `${count} Menschen haben heute schon geantwortet`,
      dailyNotConfiguredMsg: "Die heutigen Fragen kommen bald…",
      dailyDoneMsg: (cards) => `Komm morgen wieder – dann liegen ${cards} neue Karten auf dem Tisch.`,
      skipQuestionBtn: "Überspringen ⏭️",
      skippedToast: "Übersprungen",
      skipUsedHint: "Heute bereits übersprungen",
      discoverSectionTitle: "Mehr entdecken",
      communitySectionTitle: "Community",
      typeHypothetical: "Was wäre wenn",
      typeConfession:   "Geständnis",
      typeMemory:       "Erinnerung",
      typeDilemma:      "Zwickmühle",
      typeHotTake:      "Steile These",
      typePrediction:   "Vorhersage",
      typePersuade:     "Überzeuge mich",
      typeSuperlative:  "Superlativ",
      typeJudgment:     "Ist das okay?",
      typePerspective:  "Perspektive",
      answerRequiresAccountTitle: "Speichere deinen Fortschritt",
      answerRequiresAccountMsg:   "Speichere deine Antworten, sammle XP und Streak und lass deinen Begleiter wachsen. Erstelle ein Konto, um das freizuschalten — und sieh, wie alle anderen geantwortet haben.",
      answerSaveFailedMsg: "Deine Antwort konnte nicht gespeichert werden. Bitte versuche es erneut.",
      createAccountCta: "Konto erstellen",
      peekAnswersBtn: "Antworten der Community ansehen",
      answerNowBtn: "Antworten",
      skipLimitReachedMsg: "Du hast dein tägliches Überspringen schon genutzt — beantworte diese Frage, um weiterzugehen.",
      reactionsCount: (n) => `${n} Reaktion${n === 1 ? "" : "en"}`,
      nearMissReactions: (n) => `Nur ${n} Reaktion${n === 1 ? "" : "en"} gefehlt! 😤`,
      answerPrompts: {
        hypothetical: { placeholder: "Stell dir vor … was würdest du tun?", starters: ["Ich würde", "Als Erstes würde ich"] },
        confession:   { placeholder: "Sei ehrlich – hier urteilt niemand.", starters: ["Ehrlich gesagt", "Ich gebe zu"] },
        memory:       { placeholder: "Welcher Moment fällt dir zuerst ein?", starters: ["Ich erinnere mich an", "Einmal habe ich"] },
        dilemma:      { placeholder: "Wofür entscheidest du dich – und warum?", starters: ["Ich wähle", "Für mich ganz klar"] },
        hot_take:     { placeholder: "Deine ehrliche Meinung in einem Satz.", starters: ["Meiner Meinung nach", "Ganz ehrlich:"] },
        prediction:   { placeholder: "Was glaubst du, wird passieren?", starters: ["Ich glaube, dass", "In ein paar Jahren"] },
        persuade:     { placeholder: "Überzeug uns in einem Satz.", starters: ["Du solltest", "Stell dir vor"] },
        superlative:  { placeholder: "Wer oder was ist es für dich?", starters: ["Für mich ist es", "Ganz klar:"] },
        judgment:     { placeholder: "Richtig oder falsch – was denkst du?", starters: ["Ich finde das", "Es kommt darauf an:"] },
        perspective:  { placeholder: "Wie siehst du das aus deiner Sicht?", starters: ["Aus meiner Sicht", "Ich kann verstehen, dass"] },
      },
      starterChipA11y: (s) => `Satzanfang einfügen: ${s}`,
      timeUpDraftKept: (s) => `⏰ Die ${s} Sekunden sind vorbei – schreiben geht nicht mehr. Spiel jetzt aus, was du geschrieben hast.`,
      timeUpEmpty: (s) => `⏰ Die ${s} Sekunden sind vorbei – diese Karte ist verfallen. Schau dir die Antworten an oder nimm die nächste Karte.`,
      alreadyAnsweredMsg: "Du hast diese Frage mit deinem Konto schon beantwortet. Hier ist deine gespeicherte Antwort – eine zweite Antwort ist nicht möglich.",
      yourAnswerTitle: "Deine Antwort",
      ownNoReactionsYet: "Noch keine Reaktionen – die anderen sehen deine Antwort jetzt.",
      resultsSortedHint: "Sortiert nach Reaktionen – je mehr Leute reagieren, desto weiter oben.",
      worldMoodHint: "Anteil aller heutigen Reaktionen nach Stil",
      moreCommunityShow: "Mehr aus der Community anzeigen",
      moreCommunityHide: "Weniger anzeigen",
    },
    signupNudge: {
      conversationTitle: "Sei Teil der Unterhaltung",
      conversationMsg:   "Erstelle ein Konto, um auf Antworten zu reagieren und zu kommentieren.",
      followTitle: "Bleib auf dem Laufenden",
      followMsg:   "Erstelle ein Konto, um Spielern zu folgen und ihre Beiträge zu sehen.",
      reportTitle: "Hilf mit, es sauber zu halten",
      reportMsg:   "Erstelle ein Konto, um Inhalte zu melden oder zu blockieren, die gegen die Regeln verstoßen.",
    },
    progress: {
      xpGained:                (n) => `+${n} XP`,
      levelUp:                 (n) => `Level ${n}!`,
      levelShort:              "Lv",
      xpToNextLevel:           (xp, next) => `Noch ${xp} XP bis Level ${next}`,
      streakBrokenTitle:       "Streak unterbrochen",
      streakBrokenMsg:         "Du hast mehr als einen Tag ausgesetzt — dein Streak wurde zurückgesetzt. Neue Runde, neuer Anfang!",
      streakBrokenCta:         "Weiter",
      streakExtended:          (n) => `🔥 ${n} Tage in Folge!`,
      cliffhangerTitle:        "Morgen: Was wäre wenn…",
      cliffhangerLockedHint:   "Freigeschaltet um Mitternacht",
      cliffhangerCountdownSuffix: "bis zur neuen Frage",
      remindMe:                "Erinnere mich",
      reminderOn:              "Erinnerung aktiv ✓",
    },
    solo: {
      question:    "Was wäre wenn du morgen alles vergisst was du gelernt hast?",
      roundLabel:  "Solo-Runde",
      timer45:     "45s Timer",
      changeStyle: "ändern",
      placeholder: "Deine Antwort… (max. 80 Zeichen)",
      submit:      "Antwort senden",
      bestAnswer:  "🏆 Beste Antwort",
      votes:       "Votes",
      allResults:  "Alle Ergebnisse",
      playAgain:   "↺  Neue Runde",
    },
    plus: {
      name:         "EFRED Plus",
      badge:        "PLUS",
      founderBadge: "GRÜNDER",
      tagline:      "Dein EFRED. Ohne Werbung, mit deinem Look.",
      benefitTitle: { noAds: "Keine Werbung", looks: "Begleiter-Skins", decks: "Exklusive Decks", streak: "Streak-Schutz", room: "Dein Raum-Design", stats: "Deine Statistiken", badge: "Plus-Abzeichen", founder: "Gründer-Status" },
      streakSaveReady: "🛡️ Streak-Schutz bereit: Ein verpasster Tag pro Monat kostet dich nicht deine Serie.",
      streakSaveUsed:  (d) => `🛡️ Streak-Schutz diesen Monat genutzt (${d}). Nächsten Monat ist er wieder da.`,
      openRoom:        "Raum-Design",
      roomTitle:       "Raum-Design",
      roomIntro:       "So begrüßt dein Raum alle, die beitreten.",
      roomTheme:       "Farbe",
      roomGreeting:    "Begrüßung",
      roomGreetingPlaceholder: "z. B. Willkommen in meiner Runde!",
      roomPreviewTitle: (h) => `👑 Raum von @${h}`,
      roomDisallowed:  "Diese Begrüßung können wir so nicht annehmen.",
      benefitBody:  {
        noAds:   "Nie wieder Anzeigen – nicht nach Runden, nicht im Profil.",
        looks:   "Verwandle deinen Begleiter komplett: Goldkönig, Kosmos, Neon, Eiskristall und mehr – mit eigenem Leuchten und Effekten. Dazu Krone, Zylinder oder Sonnenbrille. Alle sehen es auf deinem Profil.",
        decks:   "Jeden Monat ein neues Kartendeck zuerst für Plus. Als Gastgeber schaltest du es für deine ganze Runde frei.",
        streak:  "Einmal im Monat darfst du einen Tag verpassen, ohne deine Serie zu verlieren.",
        room:    "Deine Räume begrüßen alle mit deiner Farbe und deinem Spruch.",
        stats:   "Beste Uhrzeit, stärkste Antwort, längste Serie, Reaktionen und dein Platz in der Community.",
        badge:   "Die Krone neben deinem Namen zeigt allen: Du gehörst dazu.",
        founder: "Wer jetzt dabei ist, bleibt Gründer-Mitglied – das Abzeichen gibt es später nicht mehr.",
      },
      monthly:      "Monatlich",
      annual:       "Jährlich",
      perMonth:     "pro Monat",
      perYear:      "pro Jahr",
      save:         (p) => `${p} % sparen`,
      trial:        (d) => `${d} Tage gratis testen`,
      cta:          "Plus holen",
      ctaTrial:     (d) => `${d} Tage gratis starten`,
      restore:      "Käufe wiederherstellen",
      restoreNone:  "Kein aktives Abo gefunden.",
      legal:        "Das Abo verlängert sich automatisch zum angezeigten Preis, bis du es kündigst. Kündigen kannst du jederzeit in den Einstellungen deines Stores, spätestens 24 Stunden vor Ablauf.",
      terms:        "Nutzungsbedingungen",
      privacy:      "Datenschutz",
      soon:         "EFRED Plus startet bald.",
      signInFirst:  "Melde dich an, um EFRED Plus zu holen.",
      purchaseFailed: "Der Kauf hat nicht geklappt. Es wurde nichts abgebucht.",
      welcomeTitle: "Willkommen bei EFRED Plus 👑",
      welcomeBody:  "Schön, dass du dabei bist. Die Werbung ist weg – jetzt gib deinem Begleiter seinen Look.",
      memberTitle:  "Du bist Plus-Mitglied",
      memberFounder: "Gründer-Mitglied",
      renews:       (d) => `Verlängert sich am ${d}`,
      ends:         (d) => `Läuft bis ${d}`,
      manage:       "Abo verwalten",
      openLooks:    "Begleiter-Look",
      openStats:    "Meine Statistiken",
      entryTitle:   "✨ EFRED Plus",
      entrySub:     "Keine Werbung, eigener Look, Statistiken",
      entryMemberSub: "Look, Statistiken, Abo",
      adFree:       "Werbefrei mit Plus",
      adLabel:      "Anzeige",
      removeAds:    "Werbung entfernen",
      skin:         "Skin",
      skinOriginal: "Original",
      sourceGift:   "Dein Plus ist ein Geschenk von EFRED.",
      sourceAdmin:  "Als Admin hast du Plus automatisch.",
      adminTitle:   "Plus verwalten",
      adminIntro:   "Schalte Plus für Spieler frei – für Creator, Freunde oder Tester. Admins haben Plus automatisch.",
      adminSearch:  "Benutzername suchen …",
      adminPaying:  (n) => `${n} zahlende Mitglieder`,
      adminGrant:   (d) => d === null ? "Dauerhaft" : d >= 365 ? "1 Jahr" : `${d} Tage`,
      adminRevoke:  "Entziehen",
      adminGifts:   "Freigeschaltet",
      adminNoGifts: "Noch niemand freigeschaltet.",
      adminUntil:   (d) => `bis ${d}`,
      adminForever: "dauerhaft",
      adminExpired: "abgelaufen",
      adminHasStore: "zahlt selbst",
      adminIsAdmin: "Admin",
      adminHasGift: "freigeschaltet",
      adminFailed:  "Das hat nicht geklappt.",
      adminEntry:   "👑 Plus verwalten",
      looksTitle:   "Begleiter-Look",
      looksIntro:   "So sehen dich alle auf deinem Profil.",
      aura:         "Aura",
      emblem:       "Outfit",
      frame:        "Namensfarbe",
      none:         "Ohne",
      save_:        "Look speichern",
      saved:        "Gespeichert ✓",
      saveFailed:   "Speichern hat nicht geklappt.",
      lockedHint:   "Looks gehören zu EFRED Plus.",
      tryFree:      "24 Stunden gratis ausprobieren",
      tryFreeSub:   "Schau ein kurzes Video",
      trialActive:  (h) => `Looks noch ${h} Std. freigeschaltet`,
      trialTooSoon: "Das geht einmal am Tag. Morgen wieder!",
      adUnavailable: "Gerade ist kein Video verfügbar. Versuch es später.",
      statsTitle:   "Meine Statistiken",
      statsLocked:  "Die Statistiken gehören zu EFRED Plus.",
      statAnswers:  "Antworten",
      statActiveDays: "Aktive Tage",
      statLongestStreak: "Längste Serie",
      statWins:     "Siege",
      statVotes:    "Stimmen",
      statReactions: "Reaktionen",
      statBestHour: "Deine beste Uhrzeit",
      statPercentile: (p) => `Mehr XP als ${p} % aller Spieler`,
      statWeeks:    "Letzte 12 Wochen",
      statWeekdays: "Deine Wochentage",
      weekdayShort: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"],
      statCategories: "Lieblingskategorien",
      statTopReactions: "So reagieren andere auf dich",
      statTopAnswer: "Deine stärkste Antwort",
      statLanguages: "Deine Sprachen",
      statsEmpty:   "Noch keine Daten – beantworte ein paar Fragen.",
      hourLabel:    (h) => `${h} Uhr`,
    },
    stage: {
      title:             "Creator-Bühne",
      liveWith:          (h) => `Live mit @${h}`,
      namePlaceholder:   "Dein Name",
      answerPlaceholder: "Deine Antwort …",
      send:              "Senden",
      sent:              (h) => `Angekommen! @${h} sieht deine Antwort zuerst und entscheidet, ob sie gezeigt wird.`,
      answersCount:      (n) => n === 1 ? "1 Antwort" : `${n} Antworten`,
      shownTitle:        "Gerade auf der Bühne",
      noneShown:         "Noch keine Antwort auf der Bühne.",
      winner:            "🏆 Gewinner",
      closed:            "Diese Runde ist vorbei. Danke fürs Mitmachen!",
      notFound:          "Diese Bühne gibt es nicht. Prüf den Link.",
      loading:           "Bühne wird geladen …",
      errRateLimited:    "Kurz durchatmen – gleich kannst du wieder senden.",
      errDisallowed:     "Diese Antwort können wir so nicht annehmen.",
      errFull:           "Du hast für diese Runde schon genug Antworten geschickt.",
      errDuplicate:      "Diese Antwort hast du schon geschickt.",
      errFailed:         "Senden hat nicht geklappt. Versuch es nochmal.",
      hostIntro:         "Stell deinen Live-Zuschauern eine Frage. Sie antworten im Browser ohne App – du siehst alles zuerst und entscheidest, was gezeigt wird.",
      questionPlaceholder: "Deine Frage an die Zuschauer …",
      open:              "Bühne öffnen",
      linkLabel:         "Link für deine Zuschauer",
      copyLink:          "Link kopieren",
      copied:            "Kopiert ✓",
      shareLink:         "Teilen",
      shareMessage:      (q, url) => `${q}\nAntworte hier, ohne App: ${url}`,
      pending:           "Neu",
      shownTab:          "Gezeigt",
      hiddenTab:         "Ausgeblendet",
      show:              "Zeigen",
      hide:              "Ausblenden",
      pickWinner:        "Gewinner",
      empty:             "Noch keine Antworten. Teile den Link im Live.",
      counts:            (t, p) => `${t} Antworten · ${p} neu`,
      closeRound:        "Runde beenden",
      newRound:          "Neue Runde",
      roundClosed:       "Runde beendet.",
      notCreator:        "Die Creator-Bühne ist nur für freigeschaltete Creator.",
      profileEntry:      "🎤 Creator-Bühne",
      profileEntrySub:   "Frag deine Live-Zuschauer",
      bigView:           "Bühnen-Ansicht",
      listView:          "Liste",
    },
    worldAnswers: {
      compareTitle:   "So antwortet die Welt",
      all:            "Alle",
      langName:       { de: "Deutsch", ar: "Arabisch", en: "Englisch" },
    },
    webLinks: {
      joinLoading:  "Raum wird gesucht …",
      joinNotFound: "Diesen Raum gibt es nicht mehr. Vielleicht ist das Spiel schon vorbei.",
      goHome:       "Zur Startseite",
      getAppTitle:  "EFRED als App",
      getAppBody:   "Tägliche Karten, Begleiter und Benachrichtigungen gibt es in der App.",
      appStore:     "App Store",
      playStore:    "Google Play",
      dismiss:      "Schließen",
    },
    party: {
      question:         "Was wäre wenn du für einen Monat kein Internet hättest?",
      playWithFriends:  "Spiele mit Freunden",
      playerCount:      "Wähle deinen Spielmodus",
      roomModes: {
        group: { title: "Crew",     subtitle: "Kleine Gruppe · bis zu 8 Spieler", badge: "Team-Vibes" },
        big:   { title: "Big Party", subtitle: "Große Runde · bis zu 100 Spieler", badge: "Mega-Runde" },
      },
      moreWaysToPlayTitle: "Weitere Spielarten",
      pickCategoryTitle: "Kategorie wählen",
      backToModes:       "Zurück",
      freePlayTitle:    "Freies Spiel",
      freePlaySubtitle: "Zufällige Fragen aus allen Kategorien",
      arenaCardSubtitle: (name) => `Fragen aus dem Bereich ${name}`,
      orJoin:           "oder",
      inviteLabel:      "Einladung bekommen?",
      guestNamePlaceholder: "Dein Spitzname",
      codePlaceholder:  "6-stelliger Code",
      join:             "Los",
      invalidCodeTitle: "Ungültiger Code",
      invalidCodeMsg:   "Bitte gib einen 6-stelligen Code ein.",
      wrongModeCoupleMsg: "Das ist ein Paar-Modus-Raum 💜 — nutze den „Zu zweit“ Bereich",
      wrongModeUnknownMsg: "Dieser Code gehört zu einem anderen Spielmodus.",
      roomCodeLabel:    "Raum-Code",
      shareCode:        "Teile diesen Code mit deinen Freunden",
      copyCode:         "📋 Code kopieren",
      copiedConfirm:    "Kopiert!",
      shareInvite:      "📤 Teilen",
      shareMessage:     (code) => `Spiel mit mir bei EFRED! 🎮 Code: ${code} — tritt hier bei, auch ohne App: ${joinUrl(code)}`,
      playersReady:     (n) => `${n} Spieler bereit`,
      startGame:        "Spiel starten",
      hostHint:         "Nur der Host kann das Spiel starten",
      partyRound:       "Party-Runde",
      skipQuestionBtn:  "⏭️ Frage überspringen",
      placeholder:      "Deine Antwort… (max. 80 Zeichen)",
      submit:           "Antwort senden",
      playerLabel:      (n) => `Spieler ${n}`,
      guestLabel:       "Gast",
      deletedUserLabel: "Gelöschter Nutzer",
      scoreboard:       "🏆 Bestenliste",
      leaveLobby:       "Lobby verlassen",
      notLoggedInTitle: "Anmeldung erforderlich",
      notLoggedInMsg:   "Melde dich an, um den Party-Modus zu spielen.",
      createNotLoggedInMsg: "Du musst eingeloggt sein um einen Raum zu erstellen.",
      createFailedTitle:    "Raum konnte nicht erstellt werden",
      createFailedMsg:      "Bitte versuche es erneut.",
      nextRoundBtn:     "Runde beenden",
      endVotingBtn:     "Abstimmung beenden",
      continueBtn:      "Neue Runde",
      gameOverTitle:    "🏁 Spiel beendet",
      waitingForHost:   "Warte auf den Host …",
      tieTitle:         "Unentschieden! 🤝",
      tieMsg:           "Gleichstand — alle gewinnen!",
      tieXpToast:       "+50 XP alle",
      yourResultLabel:  "Deine Antwort",
      roomClosedTitle: "Raum geschlossen",
      roomClosedMsg:   "Der Gastgeber hat das Spiel beendet.",
    },
    fanstage: {
      subLabel:        "Frage von Sara Talks",
      placeholder:     "Deine Antwort… (max. 100 Zeichen)",
      submit:          "Antwort senden",
      pickedLabel:     "Vom Influencer ausgewählt",
      answersToday:    "Antworten heute",
      fanAnswers:      "Fan-Antworten",
      nextQuestion:    "Nächste Frage",
      hostLabel:       "Influencer-Ansicht",
      submitted:       "Deine Antwort wurde gesendet!",
      yourAnswer:      "Deine Antwort",
      emptyFeed:       "Noch keine Antworten — sei der Erste!",
      hostOnly:        "Nur für den Influencer sichtbar",
      questionCounter: (n) => `Frage ${n}`,
      fanLabel:        (n) => `Fan ${n}`,
    },
    starduell: {
      duelLabel: "Live-Duell",
      leading:   "Führt",
    },
    profile: {
      confirmTitle:        "Fast fertig!",
      confirmMsg:          (email) => `Bestätige deine E-Mail — Wir haben dir einen Link an ${email} geschickt.`,
      backToLogin:         "Zurück zum Login",
      spamHint:            "Kein Link angekommen? Prüfe deinen Spam-Ordner.",
      forgotPasswordLink:  "Passwort vergessen?",
      forgotTitle:         "Passwort vergessen",
      forgotSubtitle:      "Gib deine E-Mail-Adresse ein — wir schicken dir einen Link zum Zurücksetzen.",
      forgotSubmitBtn:     "Link senden",
      forgotSentTitle:     "E-Mail unterwegs",
      forgotSentMsg:       (email) => `Wir haben einen Link zum Zurücksetzen an ${email} geschickt.`,
      forgotFailedMsg:     "Link konnte nicht gesendet werden. Bitte versuch es erneut.",
      logoSubSignup:       "Erstelle dein Profil und sammel XP",
      logoSubLogin:        "Willkommen zurück",
      loginTab:            "Einloggen",
      signupTab:           "Registrieren",
      usernameLabel:       "Benutzername",
      usernamePlaceholder: "dein_username",
      bioLabel:            "Bio",
      bioPlaceholder:      "Erzähl etwas über dich...",
      bioSaveBtn:          "Speichern",
      bioSaveFailedMsg:    "Bio konnte nicht gespeichert werden.",
      emailLabel:          "E-Mail",
      emailPlaceholder:    "deine@email.de",
      passwordLabel:       "Passwort",
      submitLogin:         "Einloggen",
      submitSignup:        "Profil erstellen",
      emailTakenMsg:       "Mit dieser E-Mail gibt es schon ein Konto. Melde dich bitte an.",
      usernameTakenMsg:    "Dieser Benutzername ist schon vergeben. Bitte wähle einen anderen.",
      birthYearLabel:      "Geburtsjahr",
      birthYearPlaceholder: "z. B. 1998",
      birthYearInvalidMsg: "Bitte gib dein Geburtsjahr mit vier Ziffern ein.",
      tooYoungMsg:         (minAge) => `efred ist ab ${minAge} Jahren. Ein Konto kannst du leider noch nicht anlegen.`,
      legalTextBefore:     "Mit der Registrierung stimmst du unseren ",
      legalTextTerms:      "Nutzungsbedingungen",
      legalTextBetween:    " und der ",
      legalTextPrivacy:    "Datenschutzerklärung",
      legalTextAfter:      " zu.",
      xpHint:              (rem, lvl) => `Noch ${rem.toLocaleString()} XP bis Level ${lvl}`,
      streakSingular:      "Tag Streak",
      streakPlural:        "Tage Streak",
      answersLabel:        "Antworten",
      winsLabel:           "Wins",
      logout:              "Ausloggen",
      totalScore:          "Punkte",
      historyTitle:        "Meine Antworten",
      historyEmpty:        "Noch keine Antworten — spiel deine erste Runde!",
      historyCount:        (n) => `${n} Antwort${n === 1 ? "" : "en"}`,
      historyAllTitle:     "Alle meine Antworten",
      wonBadge:            "Gewonnen",
      avatarUploadFailedMsg:     "Foto konnte nicht hochgeladen werden.",
      deleteAccountBtn:          "Konto löschen",
      deleteAccountConfirmTitle: "Bist du sicher?",
      deleteAccountConfirmMsg:   "Dies löscht dein Konto und alle deine Daten dauerhaft.",
      deleteAccountConfirmBtn:   "Löschen",
      deleteAccountCancelBtn:    "Abbrechen",
      deleteAccountFailedMsg:    "Konto konnte nicht gelöscht werden. Bitte versuch es erneut.",
      settingsSectionTitle:      "⚙️ Einstellungen",
      sammlungSectionTitle:      "Sammlung",
    },
    player: {
      levelLabel:    "Level",
      streakSingular:"Tag Streak",
      streakPlural:  "Tage Streak",
      xpLabel:       "Gesamt-XP",
      identityTitle: "Antwortstil",
      identityEmpty: "Noch nicht genug Antworten für ein Stilprofil.",
      historyTitle:  "Öffentliche Antworten",
      historyEmpty:  "Noch keine öffentlichen Antworten.",
      wonBadge:      "Gewonnen",
      notFoundTitle: "Profil nicht gefunden",
      notFoundMsg:   "Dieses Profil existiert nicht oder ist nicht öffentlich.",
      followersLabel:"Follower",
      followingLabel:"Gefolgt",
      followBtn:     "Folgen",
      followingBtn:  "Folgt ✓",
    },
    profileQuestion: {
      sectionTitle:        "Frage des Tages",
      askCta:              "Stelle die heutige Frage",
      emptyTitle:          "Frag heute deine Community",
      composerPlaceholder: "Deine Frage… (max. 150 Zeichen)",
      answerPlaceholder:   "Deine Antwort… (max. 150 Zeichen)",
      publishBtn:          "Veröffentlichen",
      statusActive:        "Heutige Frage",
      statusClosed:        "Abgeschlossen",
      closedMsg:           "Diese Frage ist geschlossen — es können keine neuen Antworten mehr abgegeben werden.",
      noAnswersYet:        "Noch keine Antworten.",
      publishFailedMsg:    "Frage konnte nicht veröffentlicht werden.",
      answerFailedMsg:     "Antwort konnte nicht gespeichert werden.",
      newQuestionBtn:      "+ Neue Frage stellen",
      todayTitle:          "Deine heutige Frage",
      todayEmpty:          "Stell deiner Community eine Frage",
      lastQuestionTitle:   "Deine letzte Frage",
      nextQuestionHint:    "Nächste Frage ab 00:00 UTC möglich",
    },
    resetPassword: {
      title:                    "Neues Passwort festlegen",
      subtitle:                 "Wähle ein neues Passwort für dein Konto.",
      newPasswordLabel:         "Neues Passwort",
      newPasswordPlaceholder:   "••••••••",
      confirmPasswordLabel:     "Passwort bestätigen",
      confirmPasswordPlaceholder: "••••••••",
      submitBtn:                "Passwort speichern",
      successMsg:               "Dein Passwort wurde geändert.",
      failedMsg:                "Passwort konnte nicht geändert werden. Bitte versuch es erneut.",
      mismatchMsg:               "Die Passwörter stimmen nicht überein.",
      tooShortMsg:               "Das Passwort muss mindestens 6 Zeichen lang sein.",
      invalidLinkTitle:          "Link ungültig",
      invalidLinkMsg:            "Dieser Link ist ungültig oder abgelaufen. Fordere einen neuen an.",
    },
    feed: {
      tableTitle:  "🌍 Tisch der Welt",
      backToToday: "Zurück zu Heute",
      forYouTab:   "Für dich",
      followingTab:"Folgend",
      emptyForYouTitle: "Noch nichts hier",
      emptyForYou: "Noch keine Inhalte für dich. Schau später wieder vorbei!",
      guestTitle:     "Dein Feed wartet auf dich",
      guestMsg:       "Erstelle ein Konto, um Antworten von anderen zu sehen und zu folgen.",
      noFollowsTitle: "Du folgst noch niemandem",
      noFollowsMsg:   "Folge anderen Spielern, damit ihre Antworten hier erscheinen.",
      discoverCta:    "Leute entdecken",
      tryForYouCta:   "Für dich ausprobieren",
      errorTitle:     "Feed konnte nicht geladen werden",
      errorMsg:       "Etwas ist schiefgelaufen. Bitte versuche es erneut.",
      retryCta:       "Erneut versuchen",
      dailyQuestionCta: "Du hast noch eine Karte auf der Hand",
    },
    companion: {
      eggHint:     "Noch im Entstehen — Reaktionen formen ihn",
      mysteryHint: "Begleiter noch im Entstehen.",
      stageLine:   (name, stage) => `${name} · Stufe ${stage}`,
      answerToast: (name) => `Antwort ist raus! Wenn andere reagieren, wächst ${name}.`,
      fedBy:       (emoji, name) => `Jede ${emoji}-Reaktion auf deine Antworten lässt ${name} wachsen.`,
      showcaseBtn:   "Meine Begleiter",
      showcaseTitle: "Begleiter-Sammlung",
      tileLabel:     "Begleiter",
      answersCount:  (n) => `${n} Antwort${n === 1 ? "" : "en"}`,
      locked:        "Gesperrt",
      // Fixed (Companion UX pass) — this counts RECEIVED REACTIONS on the
      // player's answers (get_style_counts, supabase/sql/
      // reaction_companion_migration.sql), never how many times they
      // answered. Said "Antworten" (answers) before, which actively
      // mislabeled the real mechanic — the whole point of this pass is
      // "other people shape your companion," and the old copy implied
      // the opposite (self-driven, by answering). No calculation changed,
      // only the word.
      progressLabel: (count, threshold, nextStage) => `${count}/${threshold} Reaktionen bis Stufe ${nextStage}`,
      maxStageLabel: "Maximale Stufe erreicht",
      loadingProgress: "Fortschritt wird geladen …",
      growthHint:   "Dein Begleiter wächst durch die Reaktionen anderer auf deine Antworten.",
      currentBadge: "Aktueller Begleiter",
      evolvedNewCompanion:  (name) => `Dein Begleiter hat sich verändert: Jetzt ${name}!`,
      stillFormingTitle: "Noch im Entstehen",
      stillFormingToast: "Antwort ist raus! Dein Begleiter entsteht noch — wie andere auf dich reagieren, formt ihn.",
      voice: {
        anka:    { greet: "Trau dich – sag, was du wirklich denkst! 🔥", urgent: "Jetzt oder nie! 🔥" },
        dschinn: { greet: "Hehe, mach's lustig – ich zähl auf dich! ⚡", urgent: "Zack, zack – die Zeit verpufft! ⚡" },
        saqr:    { greet: "Ehrlich währt am längsten. Was denkst du? ❄️", urgent: "Klarer Kopf – schreib's jetzt! ❄️" },
        layla:   { greet: "Ich hör dir zu. Was fühlst du dabei? 🦋", urgent: "Tief durchatmen – du schaffst das! 🦋" },
        fanak:   { greet: "Na? Sag's ruhig ein bisschen frecher. 😈", urgent: "Tick, tack … ich hätt' da 'ne fiese Idee! 😈" },
        egg:     { greet: "Psst … ich bin noch im Ei. Was sagst du dazu? 🥚", urgent: "Schnell, ich will's wissen! 🥚" },
      },
      newBadge: "Neu",
    },
    socialPayoff: {
      liveTitle:        "Deine Antwort ist live 🌍",
      body:             "Alle, die diese Frage beantworten, sehen deine Antwort und können jetzt darauf reagieren.",
      reactionLegend:   "Jede Reaktion formt deinen Begleiter.",
      seeAnswerCta:     "Deine Antwort ansehen",
      exploreFeedCta:   "Auf andere reagieren",
    },
    partyHandoff: {
      title:        "Sieh morgen, was deine Freunde denken.",
      body:         "Jeden Tag wartet eine neue Frage — antworte und finde heraus, wie andere dich sehen.",
      dailyCta:     "Zur Frage des Tages",
      connectTitle: "Bleibt in Verbindung",
    },
    partyFlow: {
      waitingTitle:       "Wartet noch auf",
      allDone:            "Alle fertig ✓ — gleich geht's weiter",
      awayLabel:          "gerade weg",
      doneCount:          (done, total) => `${done}/${total} fertig`,
      hostMoveOnBtn:      "Nicht mehr warten — weiter",
      relaxedBadge:       "😌 Entspannt · kein Zeitdruck",
      autoNextIn:         (s) => `⏭ Nächste Runde in ${s} s`,
      autoEndIn:          (s) => `🏁 Endstand in ${s} s`,
      autoNextNow:        "Jetzt weiter",
      timerOff:           "😌 Ohne Zeitdruck",
      timerOn:            (s) => `⏱ Mit Zeitdruck · ${s} s`,
      timerHostHint:      "Tippen zum Umschalten",
      timerInfo:          (s) => (s ? `⏱ ${s} Sekunden pro Antwort` : "😌 Ohne Zeitdruck — jeder in seinem Tempo"),
      timerUnavailable:   "Zeitdruck ist erst nach dem Server-Update verfügbar. Ihr spielt entspannt.",
      timeUpMoveOn:       "Zeit ist um — es geht weiter",
      retryBtn:           "Nochmal versuchen",
      hostGoneTitle:      "Die Spielleitung ist weg",
      hostGoneMsg:        (name) => `${name} ist seit einer Weile nicht mehr da. Übernimm, damit es weitergeht.`,
      claimHostBtn:       "👑 Spielleitung übernehmen",
      claimHostDone:      "Du leitest jetzt das Spiel 👑",
      claimHostTooEarly:  "Die Spielleitung ist doch noch da.",
      claimHostFailed:    "Hat nicht geklappt — versuch's gleich nochmal.",
      resumeTitle:        "🃏 Zurück ins Spiel",
      resumeSub:          (mode, code) => `${mode} · Code ${code}`,
      resumeBtn:          "Weiterspielen",
      resumeDismiss:      "Nein danke",
      resumeGone:         "Dieses Spiel ist schon vorbei.",
      errors: {
        rateLimited:      "Ihr wart fleißig! Zu viele Räume in kurzer Zeit — warte kurz und versuch's dann nochmal.",
        accountRequired:  "Für diesen Modus brauchst du ein Konto — melde dich an, dann geht's los.",
        notFound:         "Diesen Raum gibt es nicht (mehr). Prüf den Code oder lass dir einen neuen schicken.",
        full:             "Der Raum ist schon voll.",
        modeMismatch:     "Dieser Code gehört zu einem anderen Spiel.",
        alreadyStarted:   "Das Spiel läuft schon.",
        minPlayers:       (n) => (n ? `Ihr braucht mindestens ${n} Spieler.` : "Ihr braucht noch mehr Spieler."),
        network:          "Keine Verbindung — prüf dein Internet und versuch's nochmal.",
      },
      hub: {
        title:            "Wählt euer Spiel",
        howMany:          "Wie viele seid ihr?",
        countAll:         "Alle",
        countMany:        "Viele",
        fitsBadge:        "passt",
        notYet:           (min) => `ab ${min}`,
        relaxedNote:      "Alle Spiele laufen entspannt — ohne Zeitdruck. Wer will, schaltet ihn in der Lobby an.",
        modes: {
          crew:      { title: "Crew",                  pitch: "Alle antworten, ihr kürt die beste Antwort.",          players: "2–8" },
          whosaidit: { title: "Wer hat das gesagt?",   pitch: "Anonyme Antworten — ratet, wer was geschrieben hat.",  players: "3–8" },
          impostor:  { title: "Der Hochstapler",       pitch: "Einer hat eine andere Frage. Findet ihn!",             players: "3–8" },
          guessme:   { title: "Errate meine Antwort",  pitch: "Einer antwortet, die anderen raten seine Antwort.",    players: "2–8" },
          couple:    { title: "Zu zweit",              pitch: "Wie gut kennt ihr euch wirklich?",                    players: "2" },
          big:       { title: "Big Party",             pitch: "Für große Runden — bis 100 Leute.",                   players: "bis 100" },
        },
      },
    },
    today5: {
      laneWorld: "Welt heute",
      laneSport: "Sport & Stars",
      laneAi: "KI & Zukunft",
      opinion: "Deine Meinung",
      story: "Deine Geschichte",
      topics: {
        world: "Weltgeschehen", politics: "Politik", war_peace: "Krieg & Frieden", economy: "Wirtschaft",
        climate: "Klima", society: "Gesellschaft", health: "Gesundheit", sport: "Sport", stars: "Stars",
        culture: "Kultur", internet: "Netz", ai: "KI", tech: "Technik", future: "Zukunft", story: "Geschichte",
      },
      currentBadge: "Aktuell",
      contextToggle: "ⓘ Worum geht's?",
      contextHide: "Weniger anzeigen",
      sourceLabel: (name) => `Quelle: ${name} ↗`,
      pickSideHint: "Wähl zuerst deine Seite – dann sag, warum.",
      pickSideDone: "Und warum? Schreib's auf die Karte.",
      choiceChipA11y: (label) => `Antwort wählen: ${label}`,
      whyPlaceholder: "Warum? Deine ehrliche Meinung …",
      storyPlaceholder: (max) => `Erzähl's uns … (bis zu ${max} Zeichen)`,
      splitTitle: "So sieht's die Welt",
      splitVotes: (n) => (n === 1 ? "1 Stimme" : `${n} Stimmen`),
      splitYou: "du",
      splitEmpty: "Du bist eine der ersten Stimmen – schau später noch mal rein.",
      otherSideTitle: "Die andere Seite",
      otherSideHint: "Sieht es anders als du. Antworte mit Respekt – frag nach, statt zu streiten.",
    },
    adminFive: {
      slotName: (slot) => ["", "🌍 Welt heute", "⚽ Sport & Stars", "🤖 KI & Zukunft", "🔥 Deine Meinung", "📖 Deine Geschichte"][slot] ?? `Frage ${slot}`,
      modeTitle: "Karten pro Tag",
      modeHint: "Erst auf 5 stellen, wenn alle Testgeräte das App-Update haben – ältere Apps zeigen sonst „Fragen kommen bald“.",
      modeThree: "3 Karten",
      modeFive: "5 Karten",
      modeConfirmTitle: (n) => `Auf ${n} Karten umstellen?`,
      modeConfirmMsgFive: "Die heutigen Fragen bleiben und rücken auf die Plätze 3–5. Welt heute und Sport & Stars werden sofort gefüllt.",
      modeConfirmMsgThree: "Welt heute und Sport & Stars verschwinden für heute, die anderen drei Fragen bleiben.",
      modeChanged: (n) => `Ab jetzt ${n} Karten pro Tag.`,
      modeFailed: "Umstellen hat nicht geklappt. Ist daily_five.sql schon eingespielt?",
      draftsTitle: "🌍 KI-Vorschläge aus den Nachrichten",
      draftsIntro: "Jeden Abend schreibt die KI aus echten Schlagzeilen Vorschläge für morgen. Nur was du freigibst, kommt in die Heute-Rotation.",
      draftsCount: (n) => `${n} offen`,
      draftsEmpty: "Keine offenen Vorschläge.",
      fetchBtn: "🪄 Vorschläge holen",
      fetching: "Die KI liest gerade die Schlagzeilen … (ca. 1 Minute)",
      fetchResult: (n) => (n === 1 ? "1 neuer Vorschlag." : `${n} neue Vorschläge.`),
      fetchCooldown: "Gerade erst geholt – in ein paar Minuten noch mal.",
      fetchNoHeadlines: "Gerade keine frischen Schlagzeilen gefunden.",
      fetchNoKey: "Der KI-Schlüssel fehlt (Function-Secret CLAUDE_API_KEY).",
      fetchFailed: "Vorschläge holen hat nicht geklappt.",
      fetchDailyCap: "Tageslimit erreicht – für heute sind schon genug Vorschläge da.",
      fetchForceBtn: "Trotzdem neu holen",
      approveBtn: "✅ Freigeben",
      rejectBtn: "✕ Ablehnen",
      editBtn: "✏️ Bearbeiten",
      saveApproveBtn: "Speichern & freigeben",
      cancelBtn: "Abbrechen",
      approved: (date) => `Freigegeben – ab ${date} in der Rotation.`,
      rejected: "Abgelehnt.",
      reviewFailed: "Das hat nicht geklappt.",
      sensitivity: { low: "Unkritisch", medium: "Mittel", high: "Heikel – genau lesen" },
      window: (from, until) => `Zeitraum: ${from} – ${until}`,
      headline: "Schlagzeile",
      context: "Worum geht's",
      options: "Antworten",
      noOptions: "Offene Frage (ohne Antworten)",
      why: "Warum heute",
      startToday: "Schon heute möglich",
      createTitle: "✍️ Eigene aktuelle Frage",
      createHint: "Für Nachrichten, die du selbst gesehen hast. Gilt ab heute drei Tage.",
      fieldTopic: "Thema",
      fieldQuestion: (lang) => `Frage (${lang})`,
      fieldContext: (lang) => `Worum geht's (${lang}, optional)`,
      fieldSource: "Quelle (Name, optional)",
      fieldSourceUrl: "Link (https://…, optional)",
      fieldOptions: "Antworten: eine pro Zeile, z. B. „👍 Ja | إي | Yes“ – leer = offene Frage",
      createBtn: "Anlegen",
      created: "Angelegt – kommt in die Rotation.",
      createFailed: "Anlegen hat nicht geklappt. Alle drei Sprachen ausgefüllt?",
      optionsInvalid: "Antworten: 2–4 Zeilen im Format „Emoji Deutsch | Arabisch | Englisch“.",
      urlInvalid: "Der Link muss mit https:// beginnen.",
      notInstalled: "Noch nicht eingerichtet – supabase/sql/daily_five.sql ist noch nicht eingespielt.",
      loadFailed: "Laden hat nicht geklappt.",
    },
    character: {
      title: "Dein Charakter",
      privateNote: "🔒 Nur du siehst diese Seite.",
      cardTeaser: "Was deine Antworten über dich verraten.",
      open: "Ansehen",
      numbersTitle: "In Zahlen",
      statAnswers: "Antworten",
      statDays: "Tage dabei",
      statStories: "Geschichten",
      statAvgLength: "Zeichen pro Antwort",
      statReactions: "Reaktionen bekommen",
      statStreak: "Tage Serie",
      majorityTitle: "Mit der Mehrheit",
      majorityLabel: (pct) => `${pct} % deiner Entscheidungen`,
      majorityKinds: {
        team: "Teamplayer – du liegst oft wie die meisten.",
        own: "Eigener Kopf – mal mit, mal gegen die Mehrheit.",
        rebel: "Querdenker – du entscheidest oft anders als alle.",
      },
      majorityTooFew: "Noch zu wenig Abstimmungen – spiel ein paar Meinungskarten.",
      topicsTitle: "Deine Themen",
      favTypesTitle: "Am liebsten",
      loadFailed: "Konnte nicht geladen werden.",
      notAvailable: "Noch nicht verfügbar.",
    },
    twin: {
      title: "Dein KI-Zwilling",
      intro: "Aus deinen Antworten entsteht ein Porträt, wie du denkst – und ein Zwilling, der Fragen so beantwortet wie du. Nur für dich.",
      activateBtn: "KI-Zwilling aktivieren",
      consentTitle: "Bevor es losgeht",
      consentPoints: [
        "Deine Antworten außerhalb von Party gehen an Anthropic (Claude, USA) – ohne Benutzernamen und ohne E-Mail. Daraus entstehen dein Porträt, die Antworten deines Zwillings und seine Tipps.",
        "Porträt, Chat und Tipps speichern wir bei EFRED. Nur du kannst sie sehen.",
        "Antworten zu Politik, Krieg & Frieden und Gesundheit bleiben draußen – außer du erlaubst es unten.",
        "Du kannst jederzeit ausschalten. Dann löschen wir Porträt, Chat und Tipps sofort.",
        "Die KI kann danebenliegen. Dein Zwilling ist ein Spiel – kein Rat und keine echte Person.",
      ],
      sensitiveToggle: "Auch Antworten zu Politik, Krieg & Frieden und Gesundheit verwenden",
      privacyLink: "Datenschutzerklärung",
      agreeBtn: "Einverstanden",
      cancelBtn: "Abbrechen",
      consentFailed: "Das hat nicht geklappt. Versuch es gleich noch mal.",
      buildBtn: "Mein Porträt erstellen",
      rebuildBtn: "Neu berechnen",
      building: "Dein Zwilling liest deine Antworten … (ca. 30 Sekunden)",
      needMore: (have, need) => `Noch ${need - have} ${need - have === 1 ? "Antwort" : "Antworten"} bis zu deinem Porträt (${have}/${need}).`,
      portraitTitle: "So tickst du",
      portraitMeta: (answers, date) => `aus ${answers} Antworten · Stand ${date}`,
      confidence: { low: "Erste Skizze", medium: "Gutes Bild", high: "Ziemlich genau" },
      traitsTitle: "Deine Seiten",
      traits: {
        head_heart: ["Kopf", "Herz"],
        careful_bold: ["Vorsichtig", "Mutig"],
        tradition_new: ["Bewährtes", "Neues"],
        me_we: ["Ich", "Wir"],
        serious_playful: ["Ernst", "Verspielt"],
        calm_fiery: ["Gelassen", "Feurig"],
      },
      valuesTitle: "Was dir wichtig ist",
      styleTitle: "Wie du antwortest",
      knowsTitle: "Was die KI über dich weiß",
      knowsHint: "So beschreibt sich dein Zwilling selbst – auf Englisch, so liest die KI es am besten.",
      accuracy: (hits, guesses) => `Dein Zwilling lag ${hits} von ${guesses} Mal richtig.`,
      chatTitle: "Frag deinen Zwilling",
      chatHint: "Er antwortet so, wie du es (wahrscheinlich) tun würdest.",
      chatPlaceholder: "Frag etwas …",
      send: "Senden",
      thinking: "denkt nach …",
      suggestions: ["Was würdest du am Wochenende machen?", "Was hältst du von KI im Alltag?", "Worüber regst du dich auf?"],
      clearChat: "Chat löschen",
      clearChatConfirm: "Den ganzen Chat mit deinem Zwilling löschen?",
      you: "Du",
      twinName: "Zwilling",
      settingsTitle: "Einstellungen",
      turnOff: "KI-Zwilling ausschalten & alles löschen",
      turnOffConfirmTitle: "Wirklich ausschalten?",
      turnOffConfirmMsg: "Porträt, Chat und Tipps werden sofort gelöscht. Du kannst den Zwilling später neu aktivieren.",
      turnOffBtn: "Ausschalten",
      errors: {
        rate_limited: "Für heute ist genug – morgen geht's weiter.",
        model_failed: "Dein Zwilling hat gerade keinen Kopf dafür. Versuch es gleich noch mal.",
        unavailable: "Der KI-Zwilling ist gerade nicht verfügbar.",
        not_enough: "Noch zu wenige Antworten.",
        failed: "Das hat nicht geklappt.",
        offline: "Keine Verbindung.",
      },
      guessLoading: "🤖 Dein Zwilling tippt …",
      guessLine: (label) => `Dein Zwilling hätte „${label}“ gewählt.`,
      guessHit: "✅ Treffer – er kennt dich.",
      guessMiss: "❌ Daneben – du hast ihn überrascht.",
      cardTwinOn: "🤖 KI-Zwilling aktiv",
      cardTwinNew: "🤖 Neu: dein KI-Zwilling",
      paused: "Der KI-Zwilling ist gerade pausiert. Dein Porträt bleibt, bis du es löschst.",
    },
    adminTwin: {
      title: "🤖 KI-Zwilling",
      hint: "Erst auf „Alle“ stellen, wenn die Datenschutzerklärung Anthropic für den Zwilling nennt (docs/legal/AI_CHARACTER_PRIVACY.md). „Nur Admins“ zum Testen.",
      modes: { off: "Aus", admins: "Nur Admins", all: "Alle" },
      overview: (consents, personas, messages7d) => `${consents} Zustimmungen · ${personas} Porträts · ${messages7d} Fragen (7 Tage)`,
      accuracy: (hits, guesses) => `Trefferquote der Zwillinge: ${hits}/${guesses}`,
      changed: (mode) => `KI-Zwilling: ${mode}`,
      failed: "Umstellen hat nicht geklappt. Ist ai_character.sql schon eingespielt?",
      confirmAllTitle: "Für alle einschalten?",
      confirmAllMsg: "Nur wenn die Datenschutzerklärung schon aktualisiert ist – sonst erst „Nur Admins“.",
      confirmBtn: "Einschalten",
      cancelBtn: "Abbrechen",
    },
    share: {
      shareBtn:     "Teilen",
      dialogTitle:  "Antwort teilen",
      shareFailed:  "Teilen fehlgeschlagen. Bitte versuche es erneut.",
      wonBadge:     "Gewonnen!",
      winningAnswerLabel: "Gewinner-Antwort",
      levelBadge:   (level) => `Level ${level}`,
      hookLine:     "Was hättest du geantwortet? 👀 efred.app",
      linkHint:     "Öffnen in efred:",
      shareAllBtn:         "Alle teilen",
      shareAllDialogTitle: "Alle Antworten teilen",
      shareAllSubhead:     "Meine Antworten von heute",
    },
    tutorial: {
      skipBtn: "Überspringen",
      nextBtn: "Weiter",
      doneBtn: "Los geht's! 🚀",
      slideTitles: [
        "Tagesfragen",
        "Feed",
        "Dein Begleiter",
        "Party-Modi",
        "Deine Profilfrage",
      ],
      slideBodies: [
        "Jeden Tag warten neue Fragen auf dich. Einfach lesen und antworten — mehr braucht's nicht.",
        "Sieh im Feed, was andere geantwortet haben.",
        "Dein Begleiter wächst mit dir — geformt von den Reaktionen anderer.",
        "Spiel mit Freunden: Crew, Zu zweit, Der Hochstapler, Wer hat das gesagt? und mehr.",
        "Stelle deine eigene Frage auf deinem Profil — andere antworten dir direkt.",
      ],
    },
    notifications: {
      prePromptMsg:        "🌍 Sollen wir dir Bescheid geben, wenn jemand auf deine Antwort reagiert — und wenn eine neue Frage wartet?",
      prePromptYes:        "Ja, erinnere mich",
      prePromptLater:      "Später",
      dailyReminderBody:   "🌍 Die Welt denkt heute über etwas Neues nach...",
      streakGuardBody:     (days) => `🔥 Dein Streak von ${days} ${days === 1 ? "Tag" : "Tagen"} endet heute Nacht. Eine Karte reicht, um ihn zu halten.`,
      timeCapsuleReadyBody: "📬 Eine Nachricht von dir wartet!",
      settingsLabel:       "Tägliche Erinnerung",
      settingsHint:        "Erinnert dich um 19 Uhr, falls du die Tagesfragen noch nicht beantwortet hast.",
      permissionDeniedMsg: "Benachrichtigungen sind deaktiviert. Aktiviere sie in den Systemeinstellungen.",
      engagementSettingsLabel: "Benachrichtigungen bei Kommentaren & Reaktionen",
      engagementSettingsHint:  "Wir benachrichtigen dich, wenn jemand auf deine Antworten reagiert oder kommentiert.",
    },
    notificationCenter: {
      title:           "Benachrichtigungen",
      emptyMsg:        "Noch keine Benachrichtigungen.",
      followText:      (name) => `${name} folgt dir jetzt`,
      commentText:     (name) => `${name} hat auf deine Antwort geantwortet`,
      reactionText:    (name) => `${name} hat auf deine Antwort reagiert`,
      commentReactionText:       (name) => `${name} hat auf deinen Kommentar reagiert`,
      profileQuestionAnswerText: (name) => `${name} hat deine Frage beantwortet`,
      evolutionText:   "Dein Begleiter hat sich weiterentwickelt!",
      answerRemovedText:  "Deine Antwort wurde entfernt.",
      commentRemovedText: "Dein Kommentar wurde entfernt.",
      profileQuestionPublishedText: (name) => `${name} hat eine neue Frage veröffentlicht`,
      allTab:          "Alle",
      forYouTab:       "Für dich",
      forYouEmpty:     "Von deinen Freunden hat heute noch niemand gespielt. Schau später nochmal rein.",
      forYouNoFollows: "Folge Freunden – dann siehst du hier, was sie heute auf die Karten geantwortet haben.",
      forYouFindFriends: "Freunde finden",
      justNowLabel:    "Gerade eben",
      minutesAgoLabel: (n) => `vor ${n} Min.`,
      hoursAgoLabel:   (n) => `vor ${n} Std.`,
      daysAgoLabel:    (n) => `vor ${n} Tag${n === 1 ? "" : "en"}`,
      loadFailedMsg:   "Benachrichtigungen konnten nicht geladen werden.",
    },
    answerDetail: {
      notFoundMsg: "Diese Antwort existiert nicht mehr.",
    },
    questionDetail: {
      emptyMsg: "Noch keine Antworten zu dieser Frage.",
    },
    sound: {
      settingsLabel: "Soundeffekte",
      settingsHint:  "Kurze Sounds bei Antworten, Votes, Siegen und Levelaufstiegen.",
    },
    settings: {
      screenTitle:        "Einstellungen",
      languageLabel:      "Sprache",
      legalSectionTitle:  "Rechtliches",
      privacyPolicyLabel: "Datenschutzerklärung",
      termsOfServiceLabel: "Nutzungsbedingungen",
    },
    ranks: {
      titles: ["Neuling", "Denker", "Visionär", "Meister", "Legende"],
    },
    leaderboard: {
      entryPoint:    "🏆 Rangliste",
      title:         "Rangliste",
      totalHeader:   "Gesamt",
      totalXpLabel:  "Gesamt-XP",
      emptyMsg:      "Folge Freunden, um euch zu messen!",
      loadFailed:    "Rangliste konnte nicht geladen werden.",
      globalTab:     "🌍 Global",
      friendsTab:    "👥 Freunde",
      myRankLabel:   (rank) => `Dein Rang: #${rank}`,
      tileLabel:     "Rangliste",
    },
    answerOfTheDay: {
      title:    "🏆 Antwort des Tages",
      subtitle: "Die meistgewählte Antwort von gestern",
    },
    commentOfTheDay: {
      title: "Kommentar des Tages",
    },
    weeklyArchive: {
      sectionTitle:   "Letzte Woche",
      statsLine:      (a, q) => `${a} Antwort${a === 1 ? "" : "en"} · ${q} Frage${q === 1 ? "" : "n"}`,
      openPill:       (n) => `${n} offen`,
      weekdayAbbr:    ["SO", "MO", "DI", "MI", "DO", "FR", "SA"],
      topAnswerLabel: (n) => `🏆 Top-Antwort · ${n} Stimme${n === 1 ? "" : "n"}`,
      answeredBadge:  "✓ dabei",
      footerStats:    (a, c) => `👥 ${a} Antwort${a === 1 ? "" : "en"} · ${c} Kommentar${c === 1 ? "" : "e"}`,
      viewAllCta:     "Alle ansehen →",
      waitingLabel:   (n) => `👥 ${n} Antwort${n === 1 ? "" : "en"} warten auf dich`,
      catchUpCta:     "Jetzt nachholen",
      emptyMsg:       "Noch kein Archiv verfügbar.",
      modalTitle:     "Verpasste Frage nachholen",
      xpHint:         (n) => `+${n} XP (Nachhol-Bonus)`,
      submitFailedMsg: "Antwort konnte nicht gesendet werden. Bitte versuch es erneut.",
    },
    search: {
      placeholder: "Nach Nutzername suchen…",
      prompt:      "Suche nach anderen Spielern",
      noResults:   "Keine Spieler gefunden",
    },
    followList: {
      followersTitle: "Follower",
      followingTitle: "Gefolgt",
      followersEmpty: "Noch keine Follower.",
      followingEmpty: "Folgt noch niemandem.",
    },
    couple: {
      cardTitle:            "💜 Zu zweit",
      cardSubtitle:         "Fragen für euch beide",
      badgeLabel:           "Nur ihr zwei",
      newModeCardTitle:     "💫 Erstes Kapitel",
      newModeLabel:         "Erstes Kapitel",
      newModeCardSubtitle:  "Leichte Fragen zum Kennenlernen",
      newModeBadgeLabel:    "Gerade verliebt",
      deepModeCardTitle:    "🔥 Tiefe Verbindung",
      deepModeLabel:        "Tiefe Verbindung",
      deepModeCardSubtitle: "Ehrliche Fragen für eingespielte Paare",
      deepModeBadgeLabel:   "Seit Jahren zusammen",
      entryTitle:           "Zu zweit",
      entrySub:             "Für Paare · 2 Spieler",
      nextLevelHint:        "Der nächste Level…",
      levelPathCaption:     (count) => `${count} Stufen · werden Stufe für Stufe entdeckt`,
      createRoom:           "Raum erstellen",
      youBecomeHost:        "Teile den Code mit deinem Partner",
      orJoin:               "oder beitreten",
      guestNamePlaceholder: "Dein Name",
      codePlaceholder:      "CODE",
      join:                 "Beitreten",
      invalidCodeTitle:     "Ungültiger Code",
      invalidCodeMsg:       "Bitte überprüfe den Code und versuche es erneut.",
      wrongModeNotCoupleMsg: "Das ist kein Paar-Modus-Raum",
      notLoggedInTitle:     "Nicht angemeldet",
      notLoggedInMsg:       "Dieser Modus braucht ein Konto — melde dich an, um mitzuspielen.",
      createFailedTitle:    "Fehler",
      createFailedMsg:      "Der Raum konnte nicht erstellt werden.",
      roomCodeLabel:        "Euer Code",
      shareCode:            "Teile diesen Code mit deinem Partner",
      copyCode:             "📋 Code kopieren",
      copiedConfirm:        "Kopiert!",
      shareInvite:          "📤 Teilen",
      shareMessage:         (code) => `Lass uns bei EFRED spielen 💜 Code: ${code} — ${joinUrl(code)}`,
      waitingForPartner:    "Warte auf deinen Partner…",
      levelNames:           ["Erster Blick", "Schmetterlinge", "Funkenflug", "Verlangen", "Echte Worte", "Angekommen", "Ungeschützt", "Seelenbund"],
      levelUpTitle:    (i) => ([
        "Stufe 1: Eisbrecher I 💜", "Stufe 2: Eisbrecher II 💜",
        "Stufe 3: Flirt I 🔥", "Stufe 4: Flirt II 🔥",
        "Stufe 5: Näher kommen I 💫", "Stufe 6: Näher kommen II 💫",
        "Stufe 7: Tiefe I 🌙", "Stufe 8: Tiefe II 🌙",
      ] as const)[i],
      levelUpSubtitle: (i) => ([
        "Lernt euch neu kennen…", "noch mehr Eisbrecher…",
        "es wird persönlicher…", "es wird noch persönlicher…",
        "es wird ehrlicher…", "es wird noch ehrlicher…",
        "es wird tief und intim…", "es wird noch tiefer…",
      ] as const)[i],
      levelUpContinue:      "Weiter",
      roundLabel:      (n, total) => `Frage ${n} von ${total}`,
      placeholder:          "Deine Antwort…",
      submit:               "Antworten",
      waitingForYou:        "Dein Partner wartet auf deine Antwort…",
      bothAnswered:         "Ihr habt beide geantwortet! 💜",
      yourAnswer:           "Deine Antwort",
      partnerAnswer:        "Antwort deines Partners",
      agreeButton:          "❤️ Wir stimmen überein",
      disagreeButton:       "💔 Wir sehen es anders",
      waitingForPartnerChoice: "Warte auf deinen Partner…",
      matchedToast:         "Ihr stimmt überein! +5 XP 💜",
      nextQuestion:         "Weiter",
      compatTitleNew:       "Wie ähnlich seid ihr?",
      compatTitleDeep:      "Wie gut kennt ihr euch?",
      compatLabelNew: (p) =>
        p >= 80 ? "Ihr denkt erstaunlich ähnlich 🌟" :
        p >= 60 ? "Viel gemeinsam 😊" :
        p >= 40 ? "Interessante Unterschiede 🤔" :
        p >= 20 ? "Sehr verschieden — spannend! ⚡" :
        "Gegensätze ziehen sich an 💫",
      compatLabelDeep: (p) =>
        p >= 80 ? "Seelenverwandte 💫" :
        p >= 60 ? "Tiefe Verbindung 🔥" :
        p >= 40 ? "Gutes Team 🤝" :
        p >= 20 ? "Ihr wachst noch zusammen 🌱" :
        "Noch viel zu entdecken 🗺️",
      questionsAgreedLabel: (agreed, total) => `${agreed} von ${total} Fragen übereinstimmend`,
      shareCompatButton:    "📤 Teilen",
      leaveLobby:           "Verlassen",
    },
    whosaidit: {
      cardTitle:            "🕵️ Wer hat das gesagt?",
      cardSubtitle:         "Rate, wer welche Antwort geschrieben hat",
      badgeLabel:           "3–8 Spieler",
      entryTitle:           "Wer hat das gesagt?",
      entrySub:             "Anonyme Antworten · errate die Autoren",
      pickCategoryTitle:    "Kategorie wählen",
      freePlayTitle:        "Freies Spiel",
      freePlaySubtitle:     "Zufällige Fragen aus allen Kategorien",
      arenaCardSubtitle:    (name) => `Fragen aus dem Bereich ${name}`,
      createRoom:           "Raum erstellen",
      youBecomeHost:        "Du wirst Host",
      orJoin:               "oder",
      codePlaceholder:      "6-stelliger Code",
      join:                 "Los",
      invalidCodeTitle:     "Ungültiger Code",
      invalidCodeMsg:       "Bitte gib einen 6-stelligen Code ein.",
      wrongModeMsg:         "Das ist kein „Wer hat das gesagt?“-Raum.",
      notLoggedInTitle:     "Anmeldung erforderlich",
      notLoggedInMsg:       "Dieser Modus braucht ein Konto — melde dich an, um mitzuspielen.",
      createFailedTitle:    "Raum konnte nicht erstellt werden",
      createFailedMsg:      "Bitte versuche es erneut.",
      roomCodeLabel:        "Raum-Code",
      shareCode:            "Teile diesen Code mit deinen Freunden",
      copyCode:             "📋 Code kopieren",
      copiedConfirm:        "Kopiert!",
      shareInvite:          "📤 Teilen",
      shareMessage:         (code) => `Spiel mit mir "Wer hat das gesagt?" bei EFRED! 🕵️ Code: ${code} — tritt hier bei, auch ohne App: ${joinUrl(code)}`,
      playersReady:         (n) => `${n} Spieler bereit`,
      startGame:            "Spiel starten",
      hostHint:             "Nur der Host kann das Spiel starten",
      minPlayersHint:       (current) => `Mindestens 3 Spieler nötig (aktuell ${current})`,
      leaveLobby:           "Lobby verlassen",
      roundLabel:           (n, total) => `Runde ${n} von ${total}`,
      placeholder:          "Deine Antwort… (max. 80 Zeichen)",
      submit:               "Antwort senden",
      waitingForOthers:     "Warte auf die anderen Spieler …",
      startGuessingBtn:     "🔍 Ratephase starten",
      guessingTitle:        "Wer hat das gesagt?",
      yourAnswerLabel:      "Deine Antwort",
      progressLabel:        (assigned, total) => `${assigned} von ${total} zugeordnet`,
      submitGuessesBtn:     "Tipps abschicken",
      guessesSubmittedWaiting: "Warte, bis alle geraten haben …",
      closeGuessingBtn:     "🏆 Auswertung starten",
      revealTitle:          "Auflösung",
      realAuthorLabel:      (name) => `✍️ ${name}`,
      correctBadge:         "✓ richtig",
      wrongBadge:           "✗ falsch",
      noOneGuessed:         "Niemand hat getippt",
      roundScoreLabel:      (correct, fooled, xp) => `${correct} richtig · ${fooled}× getäuscht · +${xp} XP`,
      scoreboardTitle:      "🏆 Bestenliste",
      continueBtn:          "Neue Runde",
      gameOverTitle:        "🏁 Spiel beendet",
      waitingForHost:       "Warte auf den Host …",
    },
    impostor: {
      cardTitle:            "🎭 Der Hochstapler",
      cardSubtitle:         "Einer bekommt eine andere Frage — findet ihn",
      badgeLabel:           "3–8 Spieler",
      entryTitle:           "Der Hochstapler",
      entrySub:             "Einer von euch bekommt eine leicht andere Frage",
      pickCategoryTitle:    "Kategorie wählen",
      freePlayTitle:        "Freies Spiel",
      freePlaySubtitle:     "Zufällige Fragenpaare aus allen Kategorien",
      arenaCardSubtitle:    (name) => `Fragenpaare aus dem Bereich ${name}`,
      orJoin:               "oder",
      codePlaceholder:      "6-stelliger Code",
      join:                 "Los",
      invalidCodeTitle:     "Ungültiger Code",
      invalidCodeMsg:       "Bitte gib einen 6-stelligen Code ein.",
      wrongModeMsg:         "Das ist kein „Der Hochstapler“-Raum.",
      notLoggedInTitle:     "Anmeldung erforderlich",
      notLoggedInMsg:       "Dieser Modus braucht ein Konto — melde dich an, um mitzuspielen.",
      createFailedTitle:    "Raum konnte nicht erstellt werden",
      createFailedMsg:      "Bitte versuche es erneut.",
      roomCodeLabel:        "Raum-Code",
      shareCode:            "Teile diesen Code mit deinen Freunden",
      copyCode:             "📋 Code kopieren",
      copiedConfirm:        "Kopiert!",
      shareInvite:          "📤 Teilen",
      shareMessage:         (code) => `Spiel mit mir "Der Hochstapler" bei EFRED! 🎭 Code: ${code} — tritt hier bei, auch ohne App: ${joinUrl(code)}`,
      playersReady:         (n) => `${n} Spieler bereit`,
      startGame:            "Spiel starten",
      hostHint:             "Nur der Host kann das Spiel starten",
      minPlayersHint:       (current) => `Mindestens 3 Spieler nötig (aktuell ${current})`,
      leaveLobby:           "Lobby verlassen",
      roundLabel:           (n, total) => `Runde ${n} von ${total}`,
      placeholder:          "Deine Antwort… (max. 80 Zeichen)",
      submit:               "Antwort senden",
      waitingForOthers:     "Warte auf die anderen Spieler …",
      startAccusingBtn:     "🔍 Abstimmung starten",
      accusingTitle:        "Wer hat eine andere Frage bekommen?",
      accusingSub:          "Lies alle Antworten — eine Person hat auf eine leicht andere Frage geantwortet",
      yourAnswerLabel:      "Deine Antwort",
      voteConfirmedLabel:   (name) => `Du verdächtigst ${name}`,
      voteSubmittedWaiting: "Warte, bis alle abgestimmt haben …",
      closeAccusingBtn:     "🏆 Auflösung starten",
      revealTitle:          "Auflösung",
      variantALabel:        "Die Frage der Gruppe",
      variantBLabel:        "Die Frage des Hochstaplers",
      impostorRevealLabel:  (name) => `🎭 ${name} war der Hochstapler`,
      survivedLabel:        "Unentdeckt geblieben! +15 XP",
      caughtLabel:          "Erwischt!",
      unknownOutcomeLabel:  "Ausgang unbekannt — Konto gelöscht",
      correctVoteBadge:     "✓ richtig verdächtigt",
      wrongVoteBadge:       "✗ falsch verdächtigt",
      votedForLabel:        (suspect) => `verdächtigte ${suspect}`,
      didNotVoteLabel:      "hat nicht abgestimmt",
      roundScoreLabel:      (xp) => `+${xp} XP`,
      scoreboardTitle:      "🏆 Bestenliste",
      continueBtn:          "Neue Runde",
      gameOverTitle:        "🏁 Spiel beendet",
      waitingForHost:       "Warte auf den Host …",
    },
    guessme: {
      cardTitle:                  "🔮 Errate meine Antwort",
      cardSubtitle:                "Wie gut kennst du mich? Errate, was ich geschrieben habe",
      badgeLabel:                  "2–8 Spieler",
      entryTitle:                  "Errate meine Antwort",
      entrySub:                    "Einer antwortet, alle anderen raten was",
      pickCategoryTitle:           "Kategorie wählen",
      freePlayTitle:                "Freies Spiel",
      freePlaySubtitle:             "Zufällige Fragen aus allen Kategorien",
      arenaCardSubtitle:            (name) => `Fragen aus dem Bereich ${name}`,
      orJoin:                       "oder",
      codePlaceholder:              "6-stelliger Code",
      join:                         "Los",
      invalidCodeTitle:             "Ungültiger Code",
      invalidCodeMsg:               "Bitte gib einen 6-stelligen Code ein.",
      wrongModeMsg:                 "Das ist kein „Errate meine Antwort“-Raum.",
      notLoggedInTitle:             "Anmeldung erforderlich",
      notLoggedInMsg:               "Dieser Modus braucht ein Konto — melde dich an, um mitzuspielen.",
      createFailedTitle:            "Raum konnte nicht erstellt werden",
      createFailedMsg:              "Bitte versuche es erneut.",
      roomCodeLabel:                "Raum-Code",
      shareCode:                    "Teile diesen Code mit deinen Freunden",
      copyCode:                     "📋 Code kopieren",
      copiedConfirm:                "Kopiert!",
      shareInvite:                  "📤 Teilen",
      shareMessage:                 (code) => `Spiel mit mir "Errate meine Antwort" bei EFRED! 🔮 Code: ${code} — tritt hier bei, auch ohne App: ${joinUrl(code)}`,
      playersReady:                 (n) => `${n} Spieler bereit`,
      startGame:                    "Spiel starten",
      hostHint:                     "Nur der Host kann das Spiel starten",
      minPlayersHint:               (current) => `Mindestens 2 Spieler nötig (aktuell ${current})`,
      leaveLobby:                   "Lobby verlassen",
      roundLabel:                   (n, total) => `Runde ${n} von ${total}`,
      placeholder:                  "Deine Antwort… (max. 80 Zeichen)",
      submit:                       "Antwort senden",
      waitingForTargetLabel:        (name) => `${name} schreibt gerade …`,
      yourTurnLabel:                "Du bist dran! Alle anderen versuchen gleich zu erraten, was du schreibst",
      predictTitle:                 "Was hat diese Person geschrieben?",
      predictSub:                   (name) => `Versuch zu erraten, was ${name} geantwortet hat`,
      predictPlaceholder:           "Deine Vermutung… (max. 80 Zeichen)",
      submitPredictionBtn:          "Vermutung abschicken",
      predictionSubmittedWaiting:   "Warte auf die anderen Spieler …",
      waitingForPredictions:        "Warte auf die Vermutungen der anderen …",
      startJudgingBtn:              "🔍 Bewertung starten",
      judgingTitle:                 "Wer lag richtig?",
      judgingSub:                   "Tippe jede Vermutung an, um sie als richtig oder falsch zu markieren",
      yourAnswerLabel:              "Deine Antwort",
      hitLabel:                     "Richtig",
      missLabel:                    "Falsch",
      judgingDoneBtn:               "Fertig",
      waitingForJudging:            "Die Zielperson bewertet gerade die Vermutungen …",
      forceSkipBtn:                 "Runde überspringen",
      forceSkipWarning:             "Niemand bekommt Punkte für diese Runde.",
      forceCloseBtn:                "Runde beenden",
      forceCloseWarning:            "Nicht abgegebene Antworten zählen als falsch.",
      revealTitle:                  "Auflösung",
      realAnswerLabel:              "Die echte Antwort",
      correctBadge:                 "✓ richtig geraten",
      wrongBadge:                   "✗ falsch geraten",
      predictorXpLabel:             (xp) => `+${xp} XP`,
      targetXpLabel:                (xp) => `+${xp} XP`,
      scoreboardTitle:              "🏆 Bestenliste",
      continueBtn:                  "Neue Runde",
      gameOverTitle:                "🏁 Spiel beendet",
      waitingForHost:               "Warte auf den Host …",
    },
    admin: {
      title:                       "Admin",
      statsTab:                    "📊 Übersicht",
      questionsTab:                "Alle Fragen",
      usersTab:                    "Nutzer-Suche",
      selfTab:                     "Meine Antworten",
      reportsTab:                  "Meldungen",
      statsSectionTitle:           "Übersicht",
      refreshBtn:                  "Aktualisieren",
      statsLoadFailedMsg:          "Statistiken konnten nicht geladen werden.",
      statTotalUsers:              "Registrierte Nutzer",
      statNewUsers24h:             "Neu (24 Std.)",
      statNewUsers7d:              "Neu (7 Tage)",
      statActiveUsers24h:          "Aktiv (24 Std.)",
      statAnswersToday:            "Antworten heute",
      statAnswersTodayBreakdown:   (daily, party) => `${daily} Alltag · ${party} Party`,
      statActiveRooms:             "Aktive Räume",
      statActiveRoomsPlayers:      (n) => `${n} Spieler`,
      signupsTitle:                "🆕 Neue Registrierungen",
      signupsEmpty:                "Noch keine Registrierungen.",
      signupsLoadFailedMsg:        "Registrierungen konnten nicht geladen werden.",
      signupAnsweredBadge:         "Hat geantwortet",
      signupNotAnsweredBadge:      "Noch keine Antwort",
      pushLogSectionTitle:              "📡 Push-Registrierung",
      pushLogEmpty:                     "Noch keine Registrierungsversuche.",
      pushLogOutcomeGrantedTokenSaved:  "Token gespeichert",
      pushLogOutcomePermissionDenied:   "Berechtigung verweigert",
      pushLogOutcomePermissionDismissed:"Dialog verworfen",
      pushLogOutcomeTokenCallThrew:     "Token-Abruf fehlgeschlagen",
      pushLogOutcomeDbWriteFailed:      "DB-Schreibfehler",
      pushLogOutcomeUnsupportedPlatform:"Plattform nicht unterstützt",
      searchQuestionsPlaceholder:  "Fragen durchsuchen…",
      searchByNumberPlaceholder:   "# suchen",
      numberResultLabel:           (n) => `Gefunden: #${n}`,
      numberNotFoundMsg:           (n) => `Keine Frage mit der Nummer #${n} gefunden.`,
      sortByLabel:                 "Sortieren nach:",
      sortByUpdated:               "Neueste Änderung",
      sortByCategory:              "Kategorie",
      sortByCreated:               "Erstellt am",
      updatedAtLabel:              (date) => `Zuletzt geändert: ${date}`,
      noQuestions:                 "Keine Fragen gefunden.",
      deleteBtn:                   "Löschen",
      deleteQuestionConfirmTitle:  "Frage löschen?",
      deleteQuestionConfirmMsg:    (text) => `"${text}" wird aus der Rotation entfernt. Fortfahren?`,
      deleteQuestionFailed:        "Löschen fehlgeschlagen.",
      allCategory:                 "Alle",
      coupleModeCategory:          "Paar-Modus",
      communityCategory:           "Community",
      inactiveBadge:               "Inaktiv",
      reviewedBadge:               "Geprüft",
      reviewedCountLabel:          (reviewed, total, pct) => `${reviewed} von ${total} geprüft (${pct}%)`,
      onlyUnreviewedFilter:        "Nur ungeprüfte",
      markReviewedBtn:             "Als geprüft markieren",
      markReviewedFailed:          "Konnte nicht als geprüft markiert werden.",
      loadMoreQuestions:           "Mehr laden",
      editBtn:                     "Bearbeiten",
      saveBtn:                     "Speichern",
      textDeLabel:                 "Text (Deutsch)",
      textArLabel:                 "Text (Arabisch)",
      textEnLabel:                 "Text (Englisch)",
      categoryLabel:               "Kategorie",
      tierLabel:                   "Stufe",
      tierJunior:                  "Junior",
      tierStandard:                "Standard",
      tierAdult:                   "Erwachsene",
      updateQuestionFailed:        "Speichern fehlgeschlagen.",
      questionTypeLabel:           "Fragetyp",
      allTypes:                    "Alle Typen",
      typeHypothetical:            "Hypothetisch",
      typeConfession:              "Geständnis",
      typeMemory:                  "Erinnerung",
      typeDilemma:                 "Dilemma",
      typeHotTake:                 "Streitfrage",
      typePrediction:              "Vorhersage",
      typePersuade:                "Überzeugen",
      typeSuperlative:             "Superlativ",
      typeJudgment:                "Urteil",
      typePerspective:             "Perspektive",
      dailyQuestionTitle:          "Tagesfragen",
      dailySlotLabel:              (slot) => `Frage ${slot}`,
      dailyAutoBadge:              "Auto",
      noDailyQuestion:             "Keine Tagesfrage gesetzt.",
      pickNewDailyBtn:             "Neue Frage wählen",
      setDailyQuestionFailed:      "Tagesfrage konnte nicht gesetzt werden.",
      noCandidateQuestions:        "Keine passenden Fragen gefunden.",
      browseQuestionsBtn:          "🔍 Frage suchen",
      pickerModalTitle:            (slot) => `Frage für Slot ${slot} wählen`,
      pickerSelectBtn:             "Auswählen",
      pickerSettingFailedMsg:      "Frage konnte nicht gesetzt werden.",
      confirmDailyBtn:             "Heutige Fragen bestätigen",
      confirmDailyHint:            "Wähle für jeden Platz eine Frage aus, um zu bestätigen.",
      confirmDailySuccessMsg:      "Heutige Fragen sind live!",
      confirmDailyFailedMsg:       "Bestätigen fehlgeschlagen.",
      confirmedForDate:            (date) => `✅ Bestätigt für heute (${date})`,
      notConfirmedYet:             "Noch nicht bestätigt für heute.",
      resetDailyBtn:               "🔄 Neue Runde starten",
      resetDailyDisabledHint:      "Erst verfügbar, wenn die Tagesfragen für heute bestätigt sind.",
      resetDailyConfirmTitle:      "Neue Runde starten?",
      resetDailyConfirmMsg:        "Deine Antworten auf die heutigen Tagesfragen werden gelöscht (lokal und in der Datenbank), damit du sie zum Testen erneut beantworten kannst. Andere Antworten bleiben unberührt.",
      resetDailySuccessMsg:        "Neue Runde gestartet — die Tagesfragen sind wieder beantwortbar.",
      resetDailyFailedMsg:         "Neue Runde konnte nicht gestartet werden.",
      searchUserPlaceholder:       "Nutzername suchen…",
      noUsers:                     "Keine Nutzer gefunden.",
      statXp:                      "XP",
      statLevel:                   "Level",
      statAnswers:                 "Antworten",
      statWins:                    "Siege",
      clearLocalBtn:                "Antworten löschen",
      deleteDbBtn:                 "Alle Antworten löschen (DB)",
      deleteAnswersConfirmTitle:   "Antworten löschen?",
      deleteAnswersConfirmMsg:     (username) => `Alle Antworten von ${username} werden dauerhaft aus der Datenbank gelöscht. Fortfahren?`,
      deleteAnswersFailed:         "Löschen fehlgeschlagen.",
      deleteDone:                  "Erledigt.",
      resetPasswordBtn:            "Passwort zurücksetzen",
      resetPasswordConfirmTitle:   "Reset-Link senden?",
      resetPasswordConfirmMsg:     (email) => `An ${email} senden?`,
      resetPasswordSuccessMsg:     (email) => `Reset-Link an ${email} gesendet.`,
      resetPasswordFailedMsg:      "Reset-Link konnte nicht gesendet werden.",
      resetPasswordLookupFailedMsg:"E-Mail-Adresse konnte nicht ermittelt werden.",
      selfIntro:                   "Löscht deine eigenen Antworten — lokal und in der Datenbank.",
      answeredCountLabel:          (n) => `Beantwortete Fragen auf diesem Gerät: ${n}`,
      selfDeleteBtn:               "Meine Antworten löschen",
      selfDeleteConfirmMsg:        "Deine Antworten werden dauerhaft gelöscht (lokal und in der Datenbank). Fortfahren?",
      cancel:                      "Abbrechen",
      localOnlyHint:               "Wirkt nur lokal, nur für dein eigenes Konto",
      submissionsTitle:            "💡 Vorschläge",
      submissionsEmpty:            "Keine offenen Vorschläge.",
      submissionReasonLabel:       "Begründung",
      submissionSubmittedLabel:    (date) => `Eingereicht am ${date}`,
      approveBtn:                  "✅ Genehmigen",
      rejectBtn:                   "❌ Ablehnen",
      approveConfirmTitle:         "Frage genehmigen",
      approveShowAuthorLabel:      "Namen des Einreichers bei der Frage anzeigen",
      approveConfirmBtn:           "Genehmigen",
      approveFailedMsg:            "Genehmigung fehlgeschlagen. Bitte versuch es erneut.",
      rejectPromptTitle:           "Vorschlag ablehnen",
      rejectNotePlaceholder:       "Kurze Begründung (optional)",
      rejectConfirmBtn:            "Ablehnen",
      rejectFailedMsg:             "Ablehnung fehlgeschlagen. Bitte versuch es erneut.",
      reportsTitle:                "🚩 Meldungen",
      reportsEmpty:                "Keine offenen Meldungen.",
      reportsQuestionLabel:        "Frage",
      reportsAnswerLabel:          "Antwort",
      reportsNoteLabel:            "Notiz",
      reportsReportedBy:           (username) => `Gemeldet von @${username}`,
      reportsReportedByDeleted:    "Gemeldet von einem gelöschten Konto",
      reportsCountLabel:           (n) => `${n}× gemeldet`,
      reportsDismissBtn:           "Verwerfen",
      reportsRemoveBtn:            "Entfernen",
      reportsDismissFailedMsg:     "Verwerfen fehlgeschlagen. Bitte versuch es erneut.",
      reportsRemoveFailedMsg:      "Entfernen fehlgeschlagen. Bitte versuch es erneut.",
    },
    report: {
      flagLabel:            "Antwort melden",
      modalTitle:            "Antwort melden",
      reasons: {
        spam:          "Spam",
        offensive:     "Beleidigend",
        harassment:    "Belästigung",
        inappropriate: "Unangemessen",
        other:         "Sonstiges",
      },
      notePlaceholder:       "Zusätzliche Details (optional)",
      submitBtn:             "Melden",
      cancelBtn:             "Abbrechen",
      thanksMsg:             "Danke, wir prüfen das 🙏",
      failedMsg:             "Melden fehlgeschlagen. Bitte versuch es erneut.",
      alreadyReportedHint:   "Du hast diese Antwort bereits gemeldet.",
    },
    comments: {
      sectionTitle:      (n) => `💬 ${n} Kommentar${n === 1 ? "" : "e"}`,
      placeholder:       "Kommentar schreiben...",
      postBtn:           "Senden",
      emptyMsg:          "Noch keine Kommentare. Sei der Erste!",
      charCounter:       (used, max) => `${used}/${max}`,
      postFailedMsg:     "Kommentar konnte nicht gesendet werden. Bitte versuch es erneut.",
      rateLimitMsg:      "Du kommentierst gerade zu viel. Versuch es später erneut.",
      profanityMsg:      "Dieser Kommentar enthält unangemessene Sprache.",
      menuLabel:         "Weitere Optionen",
      reportBtn:         "Melden",
      blockBtn:          "Blockieren",
      blockConfirmTitle: "Nutzer blockieren?",
      blockConfirmMsg:   "Du siehst dann keine Antworten oder Kommentare mehr von diesem Nutzer.",
      blockConfirmBtn:   "Blockieren",
      cancelBtn:         "Abbrechen",
      blockedToast:      "Nutzer blockiert.",
      blockFailedMsg:    "Blockieren fehlgeschlagen. Bitte versuch es erneut.",
    },
    submitQuestion: {
      title:               "Frage vorschlagen",
      mainLangLabel:       "Ich schreibe auf:",
      textDeLabel:         "Deutsch",
      textDePlaceholder:   "z. B. Was war dein peinlichster Moment?",
      textArLabel:         "Arabisch",
      textArPlaceholder:   "الترجمة العربية",
      textEnLabel:         "Englisch",
      textEnPlaceholder:   "English translation",
      optionalTag:         "optional",
      categoryLabel:       "Kategorie",
      reasonLabel:         "Warum ist das eine gute EFRED-Frage?",
      reasonPlaceholder:   "Warum ist das eine gute EFRED-Frage? (optional)",
      showAuthorLabel:     "Meinen Namen bei der Frage anzeigen",
      showAuthorHint:      "Wenn nicht ausgewählt, erscheint sie als „Von einem Spieler“.",
      submitBtn:           "Vorschlag senden",
      successTitle:        "Danke! Dein Vorschlag wird geprüft 🙏",
      successHint:         "Wir informieren dich nicht automatisch — schau einfach ab und zu vorbei, ob deine Frage live ist.",
      doneBtn:             "Fertig",
      limitReachedMsg:     "Du hast schon 3 offene Vorschläge. Warte, bis einer davon geprüft wurde.",
      submitFailedMsg:     "Senden fehlgeschlagen. Bitte versuch es erneut.",
      notLoggedInMsg:      "Bitte melde dich an, um eine Frage vorzuschlagen.",
      tileLabel:                "Frage vorschlagen",
      tileStatusDefault:        "vorschlagen",
      tileStatusSubmittedToday: "heute erledigt ✓",
      tileStatusLimitReached:   "in Prüfung",
      promptTitle:              "Hast du eine bessere Frage? 💡",
      promptBody:               "Schlag sie vor – vielleicht spielt morgen ganz EFRED deine Frage.",
      promptBtn:                "Frage vorschlagen",
      promptSubmittedTitle:     "Danke für deine Frage! 🙏",
      promptSubmittedBody:      "Wir prüfen sie – schau bald wieder vorbei.",
      promptLimitTitle:         "Deine Ideen sind schon unterwegs 💡",
    },
    questionCredit: {
      by: (username) => `💡 von @${username}`,
      anonymous:  "💡 Von einem Spieler",
      ownQuestion:"💡 Deine Frage!",
    },
    timeCapsule: {
      modalPlaceholder:   "Deine Antwort… (max. 500 Zeichen)",
      charCounter:        (used, max) => `${used}/${max}`,
      sealBtn:             "Versiegeln 🔒",
      sealedConfirmTitle:  "Versiegelt 🔒",
      sealedConfirmMsg:    (date) => `Wird am ${date} geöffnet`,
      sealedConfirmDoneBtn:"Fertig",
      pastAnswerLabel:     "Deine Antwort von damals",
      reflectPrompt:       "Wie würdest du heute antworten?",
      reflectPlaceholder:  "Deine Antwort… (max. 500 Zeichen)",
      reflectSubmitBtn:    "Antworten",
      comparisonPastLabel: "Damals",
      comparisonNowLabel:  "Heute",
      doneBtn:             "Fertig",
      loadFailedMsg:       "Zeitkapsel konnte nicht geladen werden.",
      submitFailedMsg:     "Versiegeln fehlgeschlagen. Bitte versuch es erneut.",
      revealFailedMsg:     "Öffnen fehlgeschlagen. Bitte versuch es erneut.",
      noQuestionMsg:       "Du hast bereits alle Zeitkapsel-Fragen versiegelt.",
      monthlyLimitMsg:     "Du hast diesen Monat bereits eine Zeitkapsel versiegelt",
      tileLabel:           "Zeitkapsel",
      tileStatusReady:     "bereit!",
      tileStatusLocked:    "versiegelt",
      tileStatusWrite:     "schreiben",
    },
    journeys: {
      sectionTitle:        "🗺️ Kategorie-Reisen",
      progressLabel:       (current, total) => `${current}/${total} Fragen beantwortet`,
      completedLabel:      "Abgeschlossen ✓",
      startBtn:            "Starten",
      continueBtn:         "Weiter",
      questionCounter:     (current, total) => `Frage ${current} von ${total}`,
      placeholder:         "Deine Antwort… (max. 500 Zeichen)",
      charCounter:         (used, max) => `${used}/${max}`,
      submitBtn:           "Antworten",
      completionTitle:     "🎉 Reise abgeschlossen!",
      completionXpMsg:     (n) => `+${n} XP`,
      completionBadgeMsg:  "Abzeichen freigeschaltet! 🏅",
      completionDoneBtn:   "Fertig",
      loadFailedMsg:       "Reisen konnten nicht geladen werden.",
      submitFailedMsg:     "Antwort konnte nicht gesendet werden. Bitte versuch es erneut.",
      tileLabel:           "Reisen",
      tileActiveStatus:    (n) => `${n} aktiv`,
      tileDiscoverStatus:  "Neu entdecken",
    },
    badges: {
      sectionTitle: "🏅 Abzeichen",
      tileLabel:    "Abzeichen",
      emptyMsg:     "Noch keine Abzeichen — schließe eine Reise ab, um dein erstes freizuschalten.",
    },
  },

  AR: {
    common: {
      styles: { funny: "مضحك", honest: "صادق", brave: "شجاع", empathy: "تعاطف", cheeky: "مشاكس" },
      ownTag:      "أنت",
      yourPick:    "اخترت هذه",
      voteHint:    "❤ اختر",
      noAnswer:    "(لا إجابة)",
      chooseStyle: "اختر أسلوبك",
      voteForBest: "صوّت للإجابة الأفضل",
      skipVoting:  "التالي",
      noOtherAnswersYet: "محد جاوب لحد الحين. رجّع لاحق!",
      followers:   "متابع",
      submitAnswer:"إرسال الإجابة",
      nearMiss:    (n) => `نقصك ${n} صوت فقط! 😤`,
      comboBadge:  (n) => `🔥 ${n}x كومبو`,
      dismiss: "إغلاق",
      endRoomConfirmTitle: "تغادر الغرفة؟",
      endRoomConfirmMsg: "بما إنك المضيف، هذا بينهي الغرفة على جميع اللاعبين.",
      endRoomConfirmYes: "إنهاء الغرفة",
      endRoomConfirmCancel: "إلغاء",
    },
    tabs: {
      heute:     "اليوم",
      feed:      "المتابَعون",
      party:     "بارتي",
      community: "المجتمع",
      profil:    "أنا",
      admin:     "الإدارة",
    },
    community: {
      guestSubtitle: "سجّل الدخول لطرح سؤالك الخاص أو للإجابة.",
      stageEyebrow: "المجتمع",
      stageTagline: "اطرح سؤالاً. استمع. كن صادقًا.",
    },
    safety: {
      disallowedContentMsg: "تحتوي إجابتك على لغة غير لائقة ولم يتم نشرها.",
      interactionBlockedMsg: "هذا غير ممكن – أحدكما قام بحظر الآخر.",
      accountSuspendedMsg: "تم تعليق حسابك بسبب مخالفة شروط الاستخدام. للاستفسار تواصل مع الدعم.",
      blockUserBtn: "حظر المستخدم",
      unblockBtn: "إلغاء الحظر",
      unblockedToast: "تم إلغاء الحظر.",
      unblockFailedMsg: "فشل إلغاء الحظر. حاول مرة أخرى.",
      supportRowLabel: "الدعم والتواصل",
      supportFallbackTitle: "الدعم",
      supportFallbackMsg: (email) => `راسلنا على: ${email}`,
      consentBefore: "أوافق على ",
      consentAfter: ". المحتوى المسيء أو المؤذي غير مسموح.",
      consentRequiredMsg: "يرجى الموافقة على شروط الاستخدام وسياسة الخصوصية.",
      adminSuspendBtn: "تعليق الكاتب",
      adminSuspendConfirmTitle: "تعليق الكاتب؟",
      adminSuspendConfirmMsg: "لن يتمكن الكاتب بعد ذلك من النشر أو التعليق أو التفاعل أو المتابعة.",
      adminSuspendedToast: "تم تعليق الكاتب.",
      adminSuspendNotPossibleMsg: "هذه الإجابة ليس لها كاتب بحساب (ضيف أو محذوف).",
      adminSuspendFailedMsg: "فشل التعليق.",
      moreActionsLabel: "خيارات أخرى",
      reportAction: "إبلاغ",
      cancelAction: "إلغاء",
      blockConfirmTitle: (name) => `حظر ${name}؟`,
      blockConfirmMsg: "لن يتمكن هذا الشخص بعد ذلك من متابعتك أو التعليق على منشوراتك أو التفاعل معها أو إرسال إشعارات إليك، ولن ترى محتواه. يمكنك إلغاء ذلك في أي وقت من ملفه الشخصي.",
      blockedToastNamed: (name) => `تم حظر ${name}.`,
      blockFailedMsg: "فشل الحظر. حاول مرة أخرى.",
      someUser: "هذا الشخص",
      adminSuspensionsTitle: "المستخدمون المعلّقون",
      adminSearchPlaceholder: "ابحث عن اسم مستخدم …",
      adminSearchNoResults: "لم يتم العثور على مستخدمين.",
      adminNoSuspensions: "لا يوجد مستخدمون معلّقون.",
      adminSuspendUserBtn: "تعليق",
      adminUnsuspendBtn: "إلغاء التعليق",
      adminUserSuspendedToast: (name) => `تم تعليق ${name}.`,
      adminUserUnsuspendedToast: (name) => `تم إلغاء تعليق ${name}.`,
      adminLoadFailedMsg: "فشل التحميل.",
    },
    onboarding: {
      skip:           "تخطي",
      card1Title:     "ماذا لو؟",
      card1Subtitle:  "أجب عن سؤال افتراضي جديد كل يوم — بأسلوبك الخاص.",
      card2Title:     "كيف يراك الآخرون؟",
      card2Subtitle:  "الآخرون يتفاعلون مع إجاباتك — وأنت تتفاعل مع إجاباتهم.",
      card3Title:     "رفيقك",
      card3Subtitle:  "طريقة تفاعل الآخرين معك هي التي تشكّل رفيقك. في البداية لا يزال يتشكّل.",
      chooseLanguage: "اختر لغتك",
      chooseLanguageSubtitle: "بعدها تدخل على طول.",
    },
    home: {
      slogan:        "ماذا يفكر العالم الآن؟",
      question:      "ماذا لو حققت هدف حياتك اليوم؟",
      dailyProgress: (current, total) => `السؤال ${current} من ${total}`,
      nextQuestionBtn: "السؤال التالي",
      deckLabel: (n, total) => `البطاقة ${n} من ${total}`,
      playCardBtn: "العب بطاقتك",
      discardCardBtn: "ارمِ البطاقة ⏭️",
      peekCardsBtn: "بطاقات الآخرين",
      nextCardBtn: "اسحب البطاقة التالية 🃏",
      othersCardsTitle: "بطاقات الآخرين",
      trumpLabel: "الورقة الرابحة · أكثر تفاعلاً",
      trumpStamp: "👑 رابحة",
      playedStamp: "لُعبت ✓",
      emptyTable: "لا توجد بطاقة أخرى على الطاولة بعد – أنت مبكر.",
      worldPulseShort: (count) => `🌍 ${count} لعبوا اليوم`,
      dayDoneTitle: "لعبت كل البطاقات",
      discoverFeedCta: "تابع إلى طاولة العالم",
      placeholder:   "إجابتك… (١٥٠ حرفاً كحد أقصى)",
      worldMood:     "مزاج العالم اليوم",
      allAnswers:    "كل الإجابات",
      editAnswer:    "تعديل",
      profileMsg:    "أنشئ ملفك الشخصي — احفظ إجاباتك واجمع نقاط الخبرة واكتشف المزيد!",
      profileCta:    "إنشاء ملف شخصي",
      liveBadge:       "🌍 اليوم",
      worldPulseTeaser: (count) => `أجاب ${count} شخص اليوم بالفعل`,
      dailyNotConfiguredMsg: "أسئلة اليوم قادمة قريباً…",
      dailyDoneMsg: (cards) => `عد غداً – ستنتظرك ${cards} بطاقات جديدة على الطاولة.`,
      skipQuestionBtn: "تخطي ⏭️",
      skippedToast: "تم التخطي",
      skipUsedHint: "لقد استخدمت التخطي اليوم بالفعل",
      discoverSectionTitle: "اكتشف المزيد",
      communitySectionTitle: "المجتمع",
      typeHypothetical: "ماذا لو",
      typeConfession:   "اعتراف",
      typeMemory:       "ذكرى",
      typeDilemma:      "مأزق",
      typeHotTake:      "رأي جريء",
      typePrediction:   "توقع",
      typePersuade:     "أقنعني",
      typeSuperlative:  "الأعظم",
      typeJudgment:     "عادي؟",
      typePerspective:  "منظور",
      answerRequiresAccountTitle: "احفظ تقدمك",
      answerRequiresAccountMsg:   "احفظ إجاباتك، اجمع نقاط الخبرة وتتابعك، ونمِّ رفيقك. أنشئ حسابًا لفتح كل ذلك — وشاهد كيف أجاب الجميع.",
      answerSaveFailedMsg: "تعذّر حفظ إجابتك. حاول مرة أخرى.",
      createAccountCta: "إنشاء حساب",
      peekAnswersBtn: "شاهد إجابات المجتمع",
      answerNowBtn: "أجب الآن",
      skipLimitReachedMsg: "لقد استخدمت تخطي اليوم بالفعل — أجب عن هذا السؤال للمتابعة.",
      reactionsCount: (n) => `${n} تفاعل`,
      nearMissReactions: (n) => `نقصك ${n} تفاعل فقط! 😤`,
      answerPrompts: {
        hypothetical: { placeholder: "تخيّل ذلك… ماذا كنت ستفعل؟", starters: ["كنت سأختار", "أول شيء سأفعله هو"] },
        confession:   { placeholder: "كن صريحاً – لا أحد يحكم عليك هنا.", starters: ["بصراحة،", "أعترف أن"] },
        memory:       { placeholder: "ما أول لحظة تخطر في بالك؟", starters: ["أتذكر", "ذات مرة"] },
        dilemma:      { placeholder: "ماذا تختار – ولماذا؟", starters: ["أختار", "بالنسبة لي، بالتأكيد"] },
        hot_take:     { placeholder: "رأيك الصريح في جملة واحدة.", starters: ["في رأيي،", "بصراحة،"] },
        prediction:   { placeholder: "ماذا تتوقع أن يحدث؟", starters: ["أعتقد أن", "بعد بضع سنوات،"] },
        persuade:     { placeholder: "أقنعنا في جملة واحدة.", starters: ["يجب أن", "تخيّل"] },
        superlative:  { placeholder: "من أو ما هو بالنسبة لك؟", starters: ["بالنسبة لي هو", "بالتأكيد"] },
        judgment:     { placeholder: "صح أم خطأ – ما رأيك؟", starters: ["أرى أن هذا", "الأمر يعتمد على"] },
        perspective:  { placeholder: "كيف ترى ذلك من وجهة نظرك؟", starters: ["من وجهة نظري،", "أفهم أن"] },
      },
      starterChipA11y: (s) => `إدراج بداية الجملة: ${s}`,
      timeUpDraftKept: (s) => `⏰ انتهت الـ${s} ثانية – لم يعد بإمكانك الكتابة. العب الآن ما كتبته.`,
      timeUpEmpty: (s) => `⏰ انتهت الـ${s} ثانية – انتهت صلاحية هذه البطاقة. شاهد الإجابات أو خذ البطاقة التالية.`,
      alreadyAnsweredMsg: "لقد أجبت عن هذا السؤال بحسابك من قبل. هذه إجابتك المحفوظة – لا يمكن إرسال إجابة ثانية.",
      yourAnswerTitle: "إجابتك",
      ownNoReactionsYet: "لا توجد تفاعلات بعد – يمكن للآخرين رؤية إجابتك الآن.",
      resultsSortedHint: "مرتبة حسب التفاعلات – كلما تفاعل عدد أكبر، ارتفعت الإجابة.",
      worldMoodHint: "نسبة كل تفاعلات اليوم حسب الأسلوب",
      moreCommunityShow: "عرض المزيد من المجتمع",
      moreCommunityHide: "عرض أقل",
    },
    signupNudge: {
      conversationTitle: "انضم إلى النقاش",
      conversationMsg:   "أنشئ حسابًا للتفاعل مع الإجابات والتعليق عليها.",
      followTitle: "تابع من حولك",
      followMsg:   "أنشئ حسابًا لمتابعة اللاعبين ورؤية ما ينشرونه.",
      reportTitle: "ساعد في الحفاظ على النظافة",
      reportMsg:   "أنشئ حسابًا للإبلاغ عن المحتوى المخالف للقواعد أو حظره.",
    },
    progress: {
      xpGained:                (n) => `+${n} نقطة خبرة`,
      levelUp:                 (n) => `المستوى ${n}!`,
      levelShort:              "مستوى",
      xpToNextLevel:           (xp, next) => `باقي ${xp} نقطة خبرة للمستوى ${next}`,
      streakBrokenTitle:       "انقطع التتابع",
      streakBrokenMsg:         "لقد غبت أكثر من يوم — تم إعادة ضبط تتابعك اليومي. جولة جديدة، بداية جديدة!",
      streakBrokenCta:         "متابعة",
      streakExtended:          (n) => `🔥 ${n} أيام متتالية!`,
      cliffhangerTitle:        "غداً: ماذا لو…",
      cliffhangerLockedHint:   "يُفتح عند منتصف الليل",
      cliffhangerCountdownSuffix: "حتى السؤال الجديد",
      remindMe:                "ذكّرني",
      reminderOn:              "التذكير مفعّل ✓",
    },
    solo: {
      question:    "ماذا لو نسيت كل ما تعلمته غداً؟",
      roundLabel:  "جولة منفردة",
      timer45:     "٤٥ ث",
      changeStyle: "تغيير",
      placeholder: "إجابتك… (٨٠ حرفاً كحد أقصى)",
      submit:      "إرسال",
      bestAnswer:  "🏆 أفضل إجابة",
      votes:       "أصوات",
      allResults:  "جميع النتائج",
      playAgain:   "↺  جولة جديدة",
    },
    plus: {
      name:         "EFRED Plus",
      badge:        "PLUS",
      founderBadge: "مؤسِّس",
      tagline:      "EFRED على طريقتك. بلا إعلانات وبمظهرك الخاص.",
      benefitTitle: { noAds: "بلا إعلانات", looks: "هيئات المرافق", decks: "مجموعات حصرية", streak: "حماية السلسلة", room: "تصميم غرفتك", stats: "إحصاءاتك", badge: "شارة Plus", founder: "لقب المؤسِّس" },
      streakSaveReady: "🛡️ حماية السلسلة جاهزة: يوم واحد فائت في الشهر لا يُفقدك سلسلتك.",
      streakSaveUsed:  (d) => `🛡️ استُخدمت حماية السلسلة هذا الشهر (${d}). تعود الشهر القادم.`,
      openRoom:        "تصميم الغرفة",
      roomTitle:       "تصميم الغرفة",
      roomIntro:       "هكذا ترحّب غرفتك بكل من ينضم.",
      roomTheme:       "اللون",
      roomGreeting:    "الترحيب",
      roomGreetingPlaceholder: "مثلًا: أهلًا بكم في جلستي!",
      roomPreviewTitle: (h) => `👑 غرفة @${h}`,
      roomDisallowed:  "لا يمكننا قبول هذا الترحيب بهذا الشكل.",
      benefitBody:  {
        noAds:   "لا إعلانات بعد اليوم – لا بعد الجولات ولا في الملف الشخصي.",
        looks:   "حوّل مرافقك بالكامل: الملك الذهبي، الكون، نيون، بلّور الجليد وغيرها – بتوهّج ومؤثرات خاصة. ومعها تاج أو قبعة أو نظارة شمسية. الجميع يراه في ملفك.",
        decks:   "كل شهر مجموعة بطاقات جديدة لأعضاء Plus أولًا. وحين تستضيف، تفتحها لكل من في غرفتك.",
        streak:  "مرة في الشهر يمكنك تفويت يوم دون أن تخسر سلسلتك.",
        room:    "غرفك ترحّب بالجميع بلونك وعبارتك.",
        stats:   "أفضل ساعة لك، أقوى إجابة، أطول سلسلة، التفاعلات وترتيبك بين اللاعبين.",
        badge:   "التاج بجانب اسمك يُظهر للجميع أنك من الأعضاء.",
        founder: "من ينضم الآن يبقى عضوًا مؤسِّسًا – هذه الشارة لن تتوفر لاحقًا.",
      },
      monthly:      "شهري",
      annual:       "سنوي",
      perMonth:     "شهريًا",
      perYear:      "سنويًا",
      save:         (p) => `وفّر ${p}٪`,
      trial:        (d) => `${d} أيام تجربة مجانية`,
      cta:          "احصل على Plus",
      ctaTrial:     (d) => `ابدأ ${d} أيام مجانًا`,
      restore:      "استعادة المشتريات",
      restoreNone:  "لم نجد اشتراكًا فعّالًا.",
      legal:        "يتجدد الاشتراك تلقائيًا بالسعر المعروض حتى تلغيه. يمكنك الإلغاء في أي وقت من إعدادات المتجر، قبل 24 ساعة على الأقل من موعد التجديد.",
      terms:        "شروط الاستخدام",
      privacy:      "الخصوصية",
      soon:         "EFRED Plus قريبًا.",
      signInFirst:  "سجّل الدخول للحصول على EFRED Plus.",
      purchaseFailed: "لم تكتمل عملية الشراء. لم يُخصم أي مبلغ.",
      welcomeTitle: "أهلًا بك في EFRED Plus 👑",
      welcomeBody:  "سعداء بانضمامك. اختفت الإعلانات – والآن اختر مظهر مرافقك.",
      memberTitle:  "أنت عضو Plus",
      memberFounder: "عضو مؤسِّس",
      renews:       (d) => `يتجدد في ${d}`,
      ends:         (d) => `ينتهي في ${d}`,
      manage:       "إدارة الاشتراك",
      openLooks:    "مظهر المرافق",
      openStats:    "إحصاءاتي",
      entryTitle:   "✨ EFRED Plus",
      entrySub:     "بلا إعلانات، مظهر خاص، إحصاءات",
      entryMemberSub: "المظهر، الإحصاءات، الاشتراك",
      adFree:       "بلا إعلانات مع Plus",
      adLabel:      "إعلان",
      removeAds:    "إزالة الإعلانات",
      skin:         "الهيئة",
      skinOriginal: "الأصلي",
      sourceGift:   "اشتراكك في Plus هدية من EFRED.",
      sourceAdmin:  "بصفتك مشرفًا، لديك Plus تلقائيًا.",
      adminTitle:   "إدارة Plus",
      adminIntro:   "فعّل Plus للاعبين – لصنّاع المحتوى أو الأصدقاء أو المختبرين. المشرفون لديهم Plus تلقائيًا.",
      adminSearch:  "ابحث عن اسم المستخدم …",
      adminPaying:  (n) => `${n} أعضاء يدفعون`,
      adminGrant:   (d) => d === null ? "دائم" : d >= 365 ? "سنة" : `${d} يومًا`,
      adminRevoke:  "سحب",
      adminGifts:   "المفعَّلون",
      adminNoGifts: "لم يُفعَّل أحد بعد.",
      adminUntil:   (d) => `حتى ${d}`,
      adminForever: "دائم",
      adminExpired: "منتهٍ",
      adminHasStore: "يدفع بنفسه",
      adminIsAdmin: "مشرف",
      adminHasGift: "مفعَّل",
      adminFailed:  "تعذّر تنفيذ ذلك.",
      adminEntry:   "👑 إدارة Plus",

      looksTitle:   "مظهر المرافق",
      looksIntro:   "هكذا يراك الجميع في ملفك الشخصي.",
      aura:         "الهالة",
      emblem:       "الزيّ",
      frame:        "لون الاسم",
      none:         "بدون",
      save_:        "حفظ المظهر",
      saved:        "تم الحفظ ✓",
      saveFailed:   "تعذّر الحفظ.",
      lockedHint:   "المظاهر جزء من EFRED Plus.",
      tryFree:      "جرّبها 24 ساعة مجانًا",
      tryFreeSub:   "شاهد فيديو قصيرًا",
      trialActive:  (h) => `المظاهر متاحة لـ ${h} ساعة أخرى`,
      trialTooSoon: "هذا متاح مرة في اليوم. عُد غدًا!",
      adUnavailable: "لا يوجد فيديو متاح الآن. حاول لاحقًا.",
      statsTitle:   "إحصاءاتي",
      statsLocked:  "الإحصاءات جزء من EFRED Plus.",
      statAnswers:  "إجابات",
      statActiveDays: "أيام نشطة",
      statLongestStreak: "أطول سلسلة",
      statWins:     "انتصارات",
      statVotes:    "أصوات",
      statReactions: "تفاعلات",
      statBestHour: "أفضل ساعة لك",
      statPercentile: (p) => `نقاطك أكثر من ${p}٪ من اللاعبين`,
      statWeeks:    "آخر 12 أسبوعًا",
      statWeekdays: "أيامك في الأسبوع",
      weekdayShort: ["إث", "ثل", "أر", "خم", "جم", "سب", "أح"],
      statCategories: "فئاتك المفضلة",
      statTopReactions: "هكذا يتفاعل الآخرون معك",
      statTopAnswer: "أقوى إجابة لك",
      statLanguages: "لغاتك",
      statsEmpty:   "لا توجد بيانات بعد – أجب عن بعض الأسئلة.",
      hourLabel:    (h) => `الساعة ${h}`,
    },
    stage: {
      title:             "منصة صانع المحتوى",
      liveWith:          (h) => `بث مباشر مع @${h}`,
      namePlaceholder:   "اسمك",
      answerPlaceholder: "إجابتك …",
      send:              "إرسال",
      sent:              (h) => `وصلت! @${h} يرى إجابتك أولًا ويقرر إن كانت ستُعرض.`,
      answersCount:      (n) => n === 1 ? "إجابة واحدة" : `${n} إجابات`,
      shownTitle:        "على المنصة الآن",
      noneShown:         "لم تُعرض أي إجابة بعد.",
      winner:            "🏆 الفائز",
      closed:            "انتهت هذه الجولة. شكرًا لمشاركتك!",
      notFound:          "هذه المنصة غير موجودة. تحقق من الرابط.",
      loading:           "جارٍ تحميل المنصة …",
      errRateLimited:    "خذ نفسًا – يمكنك الإرسال بعد قليل.",
      errDisallowed:     "لا يمكننا قبول هذه الإجابة بهذا الشكل.",
      errFull:           "أرسلت ما يكفي من الإجابات لهذه الجولة.",
      errDuplicate:      "أرسلت هذه الإجابة من قبل.",
      errFailed:         "تعذّر الإرسال. حاول مرة أخرى.",
      hostIntro:         "اطرح سؤالًا على متابعيك في البث. يجيبون من المتصفح بدون تطبيق – وأنت ترى كل شيء أولًا وتقرر ما يُعرض.",
      questionPlaceholder: "سؤالك للمتابعين …",
      open:              "افتح المنصة",
      linkLabel:         "رابط لمتابعيك",
      copyLink:          "نسخ الرابط",
      copied:            "تم النسخ ✓",
      shareLink:         "مشاركة",
      shareMessage:      (q, url) => `${q}\nأجب من هنا بدون تطبيق: ${url}`,
      pending:           "جديد",
      shownTab:          "معروضة",
      hiddenTab:         "مخفية",
      show:              "اعرض",
      hide:              "أخفِ",
      pickWinner:        "الفائز",
      empty:             "لا توجد إجابات بعد. شارك الرابط في البث.",
      counts:            (t, p) => `${t} إجابة · ${p} جديدة`,
      closeRound:        "إنهاء الجولة",
      newRound:          "جولة جديدة",
      roundClosed:       "انتهت الجولة.",
      notCreator:        "منصة صانع المحتوى متاحة فقط لصنّاع المحتوى المفعّلين.",
      profileEntry:      "🎤 منصة صانع المحتوى",
      profileEntrySub:   "اسأل متابعيك في البث",
      bigView:           "عرض المنصة",
      listView:          "القائمة",
    },
    worldAnswers: {
      compareTitle:   "هكذا يجيب العالم",
      all:            "الكل",
      langName:       { de: "الألمانية", ar: "العربية", en: "الإنجليزية" },
    },
    webLinks: {
      joinLoading:  "جارٍ البحث عن الغرفة …",
      joinNotFound: "هذه الغرفة لم تعد موجودة. ربما انتهت اللعبة.",
      goHome:       "إلى الصفحة الرئيسية",
      getAppTitle:  "EFRED كتطبيق",
      getAppBody:   "البطاقات اليومية والرفاق والإشعارات متاحة في التطبيق.",
      appStore:     "App Store",
      playStore:    "Google Play",
      dismiss:      "إغلاق",
    },
    party: {
      question:         "ماذا لو لم يكن لديك إنترنت لمدة شهر؟",
      playWithFriends:  "العب مع الأصدقاء",
      playerCount:      "اختر وضع اللعب",
      roomModes: {
        group: { title: "٢-٨ لاعبين",  subtitle: "مجموعة صغيرة · حتى ٨ لاعبين", badge: "روح الفريق" },
        big:   { title: "بيغ بارتي",   subtitle: "جولة كبيرة · حتى ١٠٠ لاعب", badge: "جولة ضخمة" },
      },
      moreWaysToPlayTitle: "طرق أخرى للعب",
      pickCategoryTitle: "اختر فئة",
      backToModes:       "رجوع",
      freePlayTitle:    "لعب حر",
      freePlaySubtitle: "أسئلة عشوائية من كل الفئات",
      arenaCardSubtitle: (name) => `أسئلة من فئة ${name}`,
      orJoin:           "أو",
      inviteLabel:      "عندك دعوة؟",
      guestNamePlaceholder: "اسمك المستعار",
      codePlaceholder:  "رمز من ٦ أحرف",
      join:             "يلا",
      invalidCodeTitle: "رمز غير صالح",
      invalidCodeMsg:   "يرجى إدخال رمز من 6 أحرف.",
      wrongModeCoupleMsg: "ده أوضة وضع الأزواج 💜 — استخدم قسم «مع بعض»",
      wrongModeUnknownMsg: "هذا الكود يخص وضع لعب مختلف.",
      roomCodeLabel:    "رمز الغرفة",
      shareCode:        "شارك هذا الرمز مع أصدقائك",
      copyCode:         "📋 انسخ الكود",
      copiedConfirm:    "اتنسخ!",
      shareInvite:      "📤 شارك",
      shareMessage:     (code) => `العب معايا في EFRED! 🎮 الكود: ${code} — انضم من هنا، حتى بدون التطبيق: ${joinUrl(code)}`,
      playersReady:     (n) => `${n} لاعبون جاهزون`,
      startGame:        "ابدأ اللعبة",
      hostHint:         "فقط المضيف يمكنه بدء اللعبة",
      partyRound:       "جولة الحفلة",
      skipQuestionBtn:  "⏭️ تخطي السؤال",
      placeholder:      "إجابتك… (٨٠ حرفاً)",
      submit:           "إرسال",
      playerLabel:      (n) => `لاعب ${n}`,
      guestLabel:       "ضيف",
      deletedUserLabel: "مستخدم محذوف",
      scoreboard:       "🏆 قائمة المتصدرين",
      leaveLobby:       "مغادرة اللوبي",
      notLoggedInTitle: "تسجيل الدخول مطلوب",
      notLoggedInMsg:   "سجّل الدخول للعب وضع الحفلة.",
      createNotLoggedInMsg: "يجب تسجيل الدخول لإنشاء غرفة.",
      createFailedTitle:    "تعذّر إنشاء الغرفة",
      createFailedMsg:      "يرجى المحاولة مرة أخرى.",
      nextRoundBtn:     "إنهاء الجولة",
      endVotingBtn:     "إنهاء التصويت",
      continueBtn:      "جولة جديدة",
      gameOverTitle:    "🏁 انتهت اللعبة",
      waitingForHost:   "في انتظار المضيف …",
      tieTitle:         "تعادل! 🤝",
      tieMsg:           "تعادل — الجميع يفوز!",
      tieXpToast:       "+50 XP للجميع",
      yourResultLabel:  "إجابتك",
      roomClosedTitle: "أُغلقت الغرفة",
      roomClosedMsg:   "أنهى المضيف اللعبة.",
    },
    fanstage: {
      subLabel:        "سؤال من سارة توكس",
      placeholder:     "إجابتك… (١٠٠ حرف كحد أقصى)",
      submit:          "إرسال",
      pickedLabel:     "اختارها المؤثر",
      answersToday:    "إجابات اليوم",
      fanAnswers:      "إجابات المعجبين",
      nextQuestion:    "السؤال التالي",
      hostLabel:       "عرض المؤثر",
      submitted:       "تم إرسال إجابتك!",
      yourAnswer:      "إجابتك",
      emptyFeed:       "لا إجابات بعد — كن الأول!",
      hostOnly:        "مرئي للمؤثر فقط",
      questionCounter: (n) => `سؤال ${n}`,
      fanLabel:        (n) => `معجب ${n}`,
    },
    starduell: {
      duelLabel: "مواجهة مباشرة",
      leading:   "يتصدر",
    },
    profile: {
      confirmTitle:        "اكتمل تقريباً!",
      confirmMsg:          (email) => `أكّد بريدك الإلكتروني — لقد أرسلنا لك رابطاً إلى ${email}.`,
      backToLogin:         "العودة إلى تسجيل الدخول",
      spamHint:            "لم يصلك الرابط؟ تحقق من مجلد الرسائل غير المرغوب فيها.",
      forgotPasswordLink:  "نسيت كلمة المرور؟",
      forgotTitle:         "نسيت كلمة المرور",
      forgotSubtitle:      "أدخل بريدك الإلكتروني — سنرسل لك رابطاً لإعادة تعيين كلمة المرور.",
      forgotSubmitBtn:     "إرسال الرابط",
      forgotSentTitle:     "البريد في الطريق",
      forgotSentMsg:       (email) => `لقد أرسلنا رابط إعادة تعيين كلمة المرور إلى ${email}.`,
      forgotFailedMsg:     "تعذر إرسال الرابط. حاول مرة أخرى.",
      logoSubSignup:       "أنشئ ملفك الشخصي واجمع نقاط الخبرة",
      logoSubLogin:        "مرحباً بعودتك",
      loginTab:            "تسجيل الدخول",
      signupTab:           "إنشاء حساب",
      usernameLabel:       "اسم المستخدم",
      usernamePlaceholder: "اسم_المستخدم",
      bioLabel:            "نبذة",
      bioPlaceholder:      "أخبرنا شيئاً عنك...",
      bioSaveBtn:          "حفظ",
      bioSaveFailedMsg:    "تعذر حفظ النبذة.",
      emailLabel:          "البريد الإلكتروني",
      emailPlaceholder:    "بريدك@مثال.com",
      passwordLabel:       "كلمة المرور",
      submitLogin:         "تسجيل الدخول",
      submitSignup:        "إنشاء ملف شخصي",
      emailTakenMsg:       "يوجد حساب بهذا البريد الإلكتروني بالفعل. يرجى تسجيل الدخول.",
      usernameTakenMsg:    "اسم المستخدم هذا مستخدم بالفعل. يرجى اختيار اسم آخر.",
      birthYearLabel:      "سنة الميلاد",
      birthYearPlaceholder: "مثلاً 1998",
      birthYearInvalidMsg: "يرجى إدخال سنة ميلادك بأربعة أرقام.",
      tooYoungMsg:         (minAge) => `efred متاح لمن هم في سن ${minAge} عامًا فأكثر. لا يمكنك إنشاء حساب بعد.`,
      legalTextBefore:     "بالتسجيل، أنت توافق على ",
      legalTextTerms:      "شروط الاستخدام",
      legalTextBetween:    " و",
      legalTextPrivacy:    "سياسة الخصوصية",
      legalTextAfter:      " الخاصة بنا.",
      xpHint:              (rem, lvl) => `${rem.toLocaleString()} نقطة خبرة حتى المستوى ${lvl}`,
      streakSingular:      "يوم متواصل",
      streakPlural:        "أيام متواصلة",
      answersLabel:        "إجابات",
      winsLabel:           "فوز",
      logout:              "تسجيل الخروج",
      totalScore:          "النقاط",
      historyTitle:        "إجاباتي",
      historyEmpty:        "لا إجابات بعد — العب جولتك الأولى!",
      historyCount:        (n) => `${n} إجابة`,
      historyAllTitle:     "كل إجاباتي",
      wonBadge:            "فائز",
      avatarUploadFailedMsg:     "تعذر رفع الصورة.",
      deleteAccountBtn:          "حذف الحساب",
      deleteAccountConfirmTitle: "هل أنت متأكد؟",
      deleteAccountConfirmMsg:   "سيؤدي هذا إلى حذف حسابك وجميع بياناتك نهائياً.",
      deleteAccountConfirmBtn:   "حذف",
      deleteAccountCancelBtn:    "إلغاء",
      deleteAccountFailedMsg:    "تعذر حذف الحساب. حاول مرة أخرى.",
      settingsSectionTitle:      "⚙️ الإعدادات",
      sammlungSectionTitle:      "المقتنيات",
    },
    player: {
      levelLabel:    "المستوى",
      streakSingular:"يوم متواصل",
      streakPlural:  "أيام متواصلة",
      xpLabel:       "إجمالي نقاط الخبرة",
      identityTitle: "أسلوب الإجابات",
      identityEmpty: "لا توجد إجابات كافية بعد لعرض الأسلوب.",
      historyTitle:  "الإجابات العامة",
      historyEmpty:  "لا إجابات عامة بعد.",
      wonBadge:      "فائز",
      notFoundTitle: "الملف الشخصي غير موجود",
      notFoundMsg:   "هذا الملف الشخصي غير موجود أو غير عام.",
      followersLabel:"متابعون",
      followingLabel:"يتابع",
      followBtn:     "متابعة",
      followingBtn:  "متابَع ✓",
    },
    profileQuestion: {
      sectionTitle:        "سؤال اليوم",
      askCta:              "اطرح سؤال اليوم",
      emptyTitle:          "اسأل مجتمعك اليوم",
      composerPlaceholder: "سؤالك… (١٥٠ حرفاً كحد أقصى)",
      answerPlaceholder:   "إجابتك… (١٥٠ حرفاً كحد أقصى)",
      publishBtn:          "نشر",
      statusActive:        "سؤال اليوم",
      statusClosed:        "مغلق",
      closedMsg:           "هذا السؤال مغلق — لا يمكن إضافة إجابات جديدة.",
      noAnswersYet:        "لا توجد إجابات بعد.",
      publishFailedMsg:    "تعذّر نشر السؤال.",
      answerFailedMsg:     "تعذّر حفظ الإجابة.",
      newQuestionBtn:      "+ اطرح سؤالاً جديداً",
      todayTitle:          "سؤالك اليوم",
      todayEmpty:          "اطرح سؤالاً على مجتمعك",
      lastQuestionTitle:   "سؤالك السابق",
      nextQuestionHint:    "السؤال التالي ممكن بعد 00:00 UTC",
    },
    resetPassword: {
      title:                    "تعيين كلمة مرور جديدة",
      subtitle:                 "اختر كلمة مرور جديدة لحسابك.",
      newPasswordLabel:         "كلمة المرور الجديدة",
      newPasswordPlaceholder:   "••••••••",
      confirmPasswordLabel:     "تأكيد كلمة المرور",
      confirmPasswordPlaceholder: "••••••••",
      submitBtn:                "حفظ كلمة المرور",
      successMsg:               "تم تغيير كلمة المرور الخاصة بك.",
      failedMsg:                "تعذر تغيير كلمة المرور. حاول مرة أخرى.",
      mismatchMsg:               "كلمتا المرور غير متطابقتين.",
      tooShortMsg:               "يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.",
      invalidLinkTitle:          "رابط غير صالح",
      invalidLinkMsg:            "هذا الرابط غير صالح أو منتهي الصلاحية. اطلب رابطاً جديداً.",
    },
    feed: {
      tableTitle:  "🌍 طاولة العالم",
      backToToday: "العودة إلى اليوم",
      forYouTab:   "لك",
      followingTab:"المتابَعون",
      emptyForYouTitle: "لا شيء هنا بعد",
      emptyForYou: "لا يوجد محتوى لك بعد. تحقّق مرة أخرى لاحقاً!",
      guestTitle:     "موجزك بانتظارك",
      guestMsg:       "أنشئ حسابًا لرؤية إجابات الآخرين ومتابعتهم.",
      noFollowsTitle: "أنت لا تتابع أحدًا بعد",
      noFollowsMsg:   "تابع لاعبين آخرين حتى تظهر إجاباتهم هنا.",
      discoverCta:    "اكتشف أشخاصًا",
      tryForYouCta:   "جرّب \"لك\"",
      errorTitle:     "تعذّر تحميل الموجز",
      errorMsg:       "حدث خطأ ما. حاول مرة أخرى.",
      retryCta:       "أعد المحاولة",
      dailyQuestionCta: "لا تزال لديك بطاقة في يدك",
    },
    companion: {
      eggHint:     "لا يزال يتشكّل — التفاعلات تشكّله",
      mysteryHint: "الرفيق لا يزال يتشكّل.",
      stageLine:   (name, stage) => `${name} · المستوى ${stage}`,
      // No name here: Anka/Layla are feminine, Dschinn/Saqr masculine — "رفيقك" keeps the verb agreement right for all four.
      answerToast: () => `تم نشر إجابتك! عندما يتفاعل الآخرون معها، ينمو رفيقك.`,
      fedBy:       (emoji, name) => `كل تفاعل ${emoji} على إجاباتك يُنمّي ${name}.`,
      showcaseBtn:   "رفقائي",
      showcaseTitle: "مجموعة الرفقاء",
      tileLabel:     "الرفقاء",
      answersCount:  (n) => `${n} إجابة`,
      locked:        "مقفل",
      progressLabel: (count, threshold, nextStage) => `${count}/${threshold} تفاعل حتى المستوى ${nextStage}`,
      maxStageLabel: "تم الوصول لأقصى مستوى",
      loadingProgress: "جارٍ تحميل التقدم …",
      growthHint:   "كائنك ينمو بفضل تفاعلات الآخرين مع إجاباتك.",
      currentBadge: "الكائن الحالي",
      evolvedNewCompanion:  (name) => `تغيّر رفيقك: الآن ${name}!`,
      stillFormingTitle: "لا يزال يتشكّل",
      stillFormingToast: "تم نشر إجابتك! رفيقك لا يزال يتشكّل — طريقة تفاعل الآخرين معك هي التي تشكّله.",
      // In the companions' own voice — Egyptian colloquial, like their
      // stories in lib/companions.ts. Layla speaks as a woman (سامعاك).
      voice: {
        anka:    { greet: "اتجرّأ وقول اللي في دماغك بجد! 🔥", urgent: "دلوقتي أو مفيش! 🔥" },
        dschinn: { greet: "هههه، خليها تضحّك — أنا معتمد عليك! ⚡", urgent: "يلا بسرعة، الوقت بيطير! ⚡" },
        saqr:    { greet: "الصراحة راحة. إنت رأيك إيه بجد؟ ❄️", urgent: "ركّز واكتبها دلوقتي! ❄️" },
        layla:   { greet: "أنا سامعاك… حاسس بإيه؟ 🦋", urgent: "خد نفس… إنت قدّها! 🦋" },
        fanak:   { greet: "إيه؟ قولها بشقاوة شوية. 😈", urgent: "تك تك… عندي فكرة شريرة! 😈" },
        egg:     { greet: "هسّ… لسه جوّه البيضة. إنت رأيك إيه؟ 🥚", urgent: "بسرعة، عايز أعرف! 🥚" },
      },
      newBadge: "جديد",
    },
    socialPayoff: {
      liveTitle:        "إجابتك منشورة الآن 🌍",
      body:             "كل من يجيب على هذا السؤال يرى إجابتك ويمكنه التفاعل معها الآن.",
      reactionLegend:   "كل تفاعل يشكّل رفيقك.",
      seeAnswerCta:     "شاهد إجابتك",
      exploreFeedCta:   "تفاعل مع الآخرين",
    },
    partyHandoff: {
      title:        "اكتشف غدًا بماذا يفكر أصدقاؤك.",
      body:         "سؤال جديد ينتظرك كل يوم — أجب عنه واكتشف كيف يراك الآخرون.",
      dailyCta:     "إلى سؤال اليوم",
      connectTitle: "ابقوا على تواصل",
    },
    partyFlow: {
      waitingTitle:       "لسه مستنيين",
      allDone:            "الكل خلّص ✓ — هنكمل حالًا",
      awayLabel:          "مش موجود دلوقتي",
      doneCount:          (done, total) => `${done}/${total} خلّصوا`,
      hostMoveOnBtn:      "مش هنستنى — كمّل",
      relaxedBadge:       "😌 براحتكم · من غير وقت",
      autoNextIn:         (s) => `⏭ الجولة التالية بعد ${s} ث`,
      autoEndIn:          (s) => `🏁 النتيجة النهائية بعد ${s} ث`,
      autoNextNow:        "التالي الآن",
      timerOff:           "😌 من غير ضغط وقت",
      timerOn:            (s) => `⏱ بضغط وقت · ${s} ث`,
      timerHostHint:      "دوس عشان تغيّر",
      timerInfo:          (s) => (s ? `⏱ ${s} ثانية لكل إجابة` : "😌 من غير ضغط وقت — كل واحد على راحته"),
      timerUnavailable:   "ضغط الوقت هيبقى متاح بعد تحديث السيرفر. هتلعبوا براحتكم.",
      timeUpMoveOn:       "الوقت خلص — هنكمل",
      retryBtn:           "جرّب تاني",
      hostGoneTitle:      "الهوست مش موجود",
      hostGoneMsg:        (name) => `${name} مش موجود من شوية. خد إنت القيادة عشان اللعب يكمل.`,
      claimHostBtn:       "👑 خد قيادة اللعبة",
      claimHostDone:      "إنت دلوقتي اللي بتقود اللعبة 👑",
      claimHostTooEarly:  "الهوست لسه موجود.",
      claimHostFailed:    "ماتمّتش — جرّب تاني كمان شوية.",
      resumeTitle:        "🃏 ارجع للعبة",
      resumeSub:          (mode, code) => `${mode} · الكود ${code}`,
      resumeBtn:          "كمّل لعب",
      resumeDismiss:      "لا شكرًا",
      resumeGone:         "اللعبة دي خلصت خلاص.",
      errors: {
        rateLimited:      "عملتوا أوض كتير في وقت قصير — استنى شوية وجرّب تاني.",
        accountRequired:  "الوضع ده محتاج حساب — سجّل دخولك ونبدأ.",
        notFound:         "الأوضة دي مش موجودة (أو خلصت). اتأكد من الكود أو خد كود جديد.",
        full:             "الأوضة مليانة.",
        modeMismatch:     "الكود ده بتاع لعبة تانية.",
        alreadyStarted:   "اللعبة بدأت خلاص.",
        minPlayers:       (n) => (n ? `محتاجين ${n} لاعبين على الأقل.` : "محتاجين لاعبين أكتر."),
        network:          "مفيش اتصال — اتأكد من النت وجرّب تاني.",
      },
      hub: {
        title:            "اختاروا لعبتكم",
        howMany:          "إنتوا كام واحد؟",
        countAll:         "الكل",
        countMany:        "كتير",
        fitsBadge:        "مناسبة",
        notYet:           (min) => `من ${min}`,
        relaxedNote:      "كل الألعاب براحتكم — من غير ضغط وقت. اللي عايزه يشغّله من اللوبي.",
        modes: {
          crew:      { title: "الشلة",              pitch: "الكل بيجاوب، وانتوا تختاروا أحسن إجابة.",      players: "2–8" },
          whosaidit: { title: "مين قال كده؟",       pitch: "إجابات مجهولة — خمّنوا مين كتب إيه.",           players: "3–8" },
          impostor:  { title: "الدخيل",             pitch: "واحد عنده سؤال تاني. لاقوه!",                   players: "3–8" },
          guessme:   { title: "خمّن إجابتي",        pitch: "واحد بيجاوب، والباقي بيخمّنوا إجابته.",          players: "2–8" },
          couple:    { title: "إحنا الاتنين",       pitch: "عارفين بعض قد إيه بجد؟",                         players: "2" },
          big:       { title: "بيج بارتي",          pitch: "للقعدات الكبيرة — لحد 100 واحد.",                players: "لحد 100" },
        },
      },
    },
    today5: {
      laneWorld: "العالم اليوم",
      laneSport: "رياضة ونجوم",
      laneAi: "الذكاء الاصطناعي والمستقبل",
      opinion: "رأيك",
      story: "قصتك",
      topics: {
        world: "شؤون العالم", politics: "سياسة", war_peace: "حرب وسلام", economy: "اقتصاد",
        climate: "مناخ", society: "مجتمع", health: "صحة", sport: "رياضة", stars: "مشاهير",
        culture: "ثقافة", internet: "الإنترنت", ai: "ذكاء اصطناعي", tech: "تقنية", future: "المستقبل", story: "قصة",
      },
      currentBadge: "حديث الساعة",
      contextToggle: "ⓘ ما القصة؟",
      contextHide: "إخفاء",
      sourceLabel: (name) => `المصدر: ${name} ↗`,
      pickSideHint: "اختر موقفك أولاً، ثم قل لماذا.",
      pickSideDone: "ولماذا؟ اكتبها على البطاقة.",
      choiceChipA11y: (label) => `اختيار الإجابة: ${label}`,
      whyPlaceholder: "لماذا؟ رأيك بصراحة…",
      storyPlaceholder: (max) => `احكِ لنا… (حتى ${max} حرف)`,
      splitTitle: "هكذا يرى العالم",
      splitVotes: (n) => (n === 1 ? "صوت واحد" : n === 2 ? "صوتان" : n <= 10 ? `${n} أصوات` : `${n} صوتاً`),
      splitYou: "أنت",
      splitEmpty: "أنت من أوائل الأصوات – عد لاحقاً.",
      otherSideTitle: "الرأي الآخر",
      otherSideHint: "يرى الأمر بشكل مختلف عنك. رد باحترام – اسأل بدلاً من أن تتجادل.",
    },
    adminFive: {
      slotName: (slot) => ["", "🌍 العالم اليوم", "⚽ رياضة ونجوم", "🤖 الذكاء الاصطناعي والمستقبل", "🔥 رأيك", "📖 قصتك"][slot] ?? `السؤال ${slot}`,
      modeTitle: "عدد البطاقات يومياً",
      modeHint: "لا تغيّر إلى 5 إلا بعد وصول تحديث التطبيق لكل أجهزة الاختبار – وإلا ستعرض النسخ القديمة «أسئلة اليوم قادمة قريباً».",
      modeThree: "3 بطاقات",
      modeFive: "5 بطاقات",
      modeConfirmTitle: (n) => `التحويل إلى ${n} بطاقات؟`,
      modeConfirmMsgFive: "تبقى أسئلة اليوم وتنتقل إلى الأماكن 3–5. تُملأ «العالم اليوم» و«رياضة ونجوم» فوراً.",
      modeConfirmMsgThree: "تختفي «العالم اليوم» و«رياضة ونجوم» لهذا اليوم، وتبقى الأسئلة الثلاثة الأخرى.",
      modeChanged: (n) => `من الآن ${n} بطاقات يومياً.`,
      modeFailed: "لم يتم التحويل. هل تم تشغيل daily_five.sql؟",
      draftsTitle: "🌍 اقتراحات الذكاء الاصطناعي من الأخبار",
      draftsIntro: "كل مساء يكتب الذكاء الاصطناعي اقتراحات للغد من عناوين أخبار حقيقية. فقط ما توافق عليه يدخل أسئلة اليوم.",
      draftsCount: (n) => `${n} بانتظار المراجعة`,
      draftsEmpty: "لا توجد اقتراحات مفتوحة.",
      fetchBtn: "🪄 جلب اقتراحات",
      fetching: "الذكاء الاصطناعي يقرأ العناوين الآن… (حوالي دقيقة)",
      fetchResult: (n) => (n === 1 ? "اقتراح جديد واحد." : `${n} اقتراحات جديدة.`),
      fetchCooldown: "تم الجلب قبل قليل – حاول بعد بضع دقائق.",
      fetchNoHeadlines: "لا توجد عناوين جديدة حالياً.",
      fetchNoKey: "مفتاح الذكاء الاصطناعي غير موجود (CLAUDE_API_KEY في أسرار الدوال).",
      fetchFailed: "تعذّر جلب الاقتراحات.",
      fetchDailyCap: "تم بلوغ الحد اليومي – توجد اقتراحات كافية لليوم.",
      fetchForceBtn: "اجلب من جديد على أي حال",
      approveBtn: "✅ موافقة",
      rejectBtn: "✕ رفض",
      editBtn: "✏️ تعديل",
      saveApproveBtn: "حفظ وموافقة",
      cancelBtn: "إلغاء",
      approved: (date) => `تمت الموافقة – يدخل الدوران من ${date}.`,
      rejected: "تم الرفض.",
      reviewFailed: "لم ينجح ذلك.",
      sensitivity: { low: "غير حساس", medium: "متوسط", high: "حساس – اقرأ بعناية" },
      window: (from, until) => `الفترة: ${from} – ${until}`,
      headline: "العنوان",
      context: "ما القصة",
      options: "الإجابات",
      noOptions: "سؤال مفتوح (بدون إجابات)",
      why: "لماذا اليوم",
      startToday: "متاح من اليوم",
      createTitle: "✍️ سؤال حالي خاص بك",
      createHint: "لأخبار رأيتها بنفسك. صالح ثلاثة أيام من اليوم.",
      fieldTopic: "الموضوع",
      fieldQuestion: (lang) => `السؤال (${lang})`,
      fieldContext: (lang) => `ما القصة (${lang}، اختياري)`,
      fieldSource: "المصدر (الاسم، اختياري)",
      fieldSourceUrl: "الرابط (https://…، اختياري)",
      fieldOptions: "الإجابات: سطر لكل إجابة، مثل «👍 Ja | إي | Yes» – فارغ = سؤال مفتوح",
      createBtn: "إنشاء",
      created: "تم الإنشاء – يدخل الدوران.",
      createFailed: "تعذّر الإنشاء. هل كتبت اللغات الثلاث؟",
      optionsInvalid: "الإجابات: من 2 إلى 4 أسطر بصيغة «رمز ألماني | عربي | إنجليزي».",
      urlInvalid: "يجب أن يبدأ الرابط بـ https://",
      notInstalled: "غير مُعدّ بعد – لم يُطبَّق ملف supabase/sql/daily_five.sql.",
      loadFailed: "تعذّر التحميل.",
    },
    character: {
      title: "شخصيتك",
      privateNote: "🔒 هذه الصفحة لك وحدك.",
      cardTeaser: "ماذا تكشف إجاباتك عنك.",
      open: "عرض",
      numbersTitle: "بالأرقام",
      statAnswers: "إجابات",
      statDays: "أيام لعب",
      statStories: "قصص",
      statAvgLength: "حرفًا لكل إجابة",
      statReactions: "تفاعلات حصلت عليها",
      statStreak: "أيام متتالية",
      majorityTitle: "مع الأغلبية",
      majorityLabel: (pct) => `${pct}٪ من اختياراتك`,
      majorityKinds: {
        team: "روح الفريق – غالبًا تختار مثل الأغلبية.",
        own: "لك رأيك الخاص – أحيانًا مع الأغلبية وأحيانًا ضدها.",
        rebel: "تفكير مختلف – كثيرًا ما تختار غير ما يختاره الجميع.",
      },
      majorityTooFew: "التصويتات قليلة حتى الآن – العب بعض بطاقات الرأي.",
      topicsTitle: "مواضيعك",
      favTypesTitle: "المفضل لديك",
      loadFailed: "تعذّر التحميل.",
      notAvailable: "غير متاح بعد.",
    },
    twin: {
      title: "توأمك الذكي",
      intro: "من إجاباتك نرسم صورة لطريقة تفكيرك – وتوأمًا يجيب عن الأسئلة مثلك. لك وحدك.",
      activateBtn: "فعّل توأمك الذكي",
      consentTitle: "قبل أن نبدأ",
      consentPoints: [
        "إجاباتك خارج وضع الحفلة تُرسل إلى Anthropic (Claude، الولايات المتحدة) – بدون اسم المستخدم وبدون البريد الإلكتروني. منها نصنع صورتك وإجابات توأمك وتوقعاته.",
        "نحفظ الصورة والمحادثة والتوقعات لدى EFRED. لا يراها أحد غيرك.",
        "إجابات السياسة والحرب والسلام والصحة لا تُستخدم – إلا إذا سمحت بذلك أدناه.",
        "يمكنك الإيقاف في أي وقت، وعندها نحذف الصورة والمحادثة والتوقعات فورًا.",
        "الذكاء الاصطناعي قد يخطئ. توأمك لعبة – ليس نصيحة وليس شخصًا حقيقيًا.",
      ],
      sensitiveToggle: "استخدم أيضًا إجاباتي عن السياسة والحرب والسلام والصحة",
      privacyLink: "سياسة الخصوصية",
      agreeBtn: "موافق",
      cancelBtn: "إلغاء",
      consentFailed: "لم ينجح ذلك. حاول مرة أخرى بعد قليل.",
      buildBtn: "أنشئ صورتي",
      rebuildBtn: "أعد الحساب",
      building: "توأمك يقرأ إجاباتك … (حوالي 30 ثانية)",
      needMore: (have, need) => `باقي ${need - have} من الإجابات لصورتك (${have}/${need}).`,
      portraitTitle: "هكذا تفكر",
      portraitMeta: (answers, date) => `من ${answers} إجابة · بتاريخ ${date}`,
      confidence: { low: "رسم أولي", medium: "صورة جيدة", high: "دقيقة جدًا" },
      traitsTitle: "جوانبك",
      traits: {
        head_heart: ["العقل", "القلب"],
        careful_bold: ["حذر", "جريء"],
        tradition_new: ["المجرَّب", "الجديد"],
        me_we: ["أنا", "نحن"],
        serious_playful: ["جاد", "مرح"],
        calm_fiery: ["هادئ", "متحمّس"],
      },
      valuesTitle: "ما يهمّك",
      styleTitle: "طريقتك في الإجابة",
      knowsTitle: "ما يعرفه الذكاء الاصطناعي عنك",
      knowsHint: "هكذا يصف توأمك نفسه – بالإنجليزية، لأن الذكاء الاصطناعي يقرؤها بشكل أفضل.",
      accuracy: (hits, guesses) => `أصاب توأمك ${hits} من ${guesses} مرات.`,
      chatTitle: "اسأل توأمك",
      chatHint: "يجيب كما كنت ستجيب (على الأرجح).",
      chatPlaceholder: "اسأل أي شيء …",
      send: "إرسال",
      thinking: "يفكر …",
      suggestions: ["شنو بتسوي في الويكند؟", "شنو رايك في الذكاء الاصطناعي في حياتنا؟", "شنو الشي اللي يعصبك؟"],
      clearChat: "مسح المحادثة",
      clearChatConfirm: "حذف المحادثة كاملة مع توأمك؟",
      you: "أنت",
      twinName: "التوأم",
      settingsTitle: "الإعدادات",
      turnOff: "أوقف التوأم واحذف كل شيء",
      turnOffConfirmTitle: "هل تريد الإيقاف فعلًا؟",
      turnOffConfirmMsg: "ستُحذف الصورة والمحادثة والتوقعات فورًا. يمكنك تفعيل التوأم لاحقًا من جديد.",
      turnOffBtn: "إيقاف",
      errors: {
        rate_limited: "يكفي لهذا اليوم – نكمل غدًا.",
        model_failed: "توأمك غير متاح للحظات. حاول مرة أخرى بعد قليل.",
        unavailable: "التوأم الذكي غير متاح حاليًا.",
        not_enough: "الإجابات قليلة حتى الآن.",
        failed: "لم ينجح ذلك.",
        offline: "لا يوجد اتصال.",
      },
      guessLoading: "🤖 توأمك يتوقع …",
      guessLine: (label) => `توأمك كان سيختار «${label}».`,
      guessHit: "✅ أصاب – يعرفك جيدًا.",
      guessMiss: "❌ أخطأ – لقد فاجأته.",
      cardTwinOn: "🤖 التوأم الذكي مفعّل",
      cardTwinNew: "🤖 جديد: توأمك الذكي",
      paused: "التوأم الذكي متوقف مؤقتًا. تبقى صورتك حتى تحذفها.",
    },
    adminTwin: {
      title: "🤖 التوأم الذكي",
      hint: "لا تختر «الجميع» إلا بعد أن تذكر سياسة الخصوصية شركة Anthropic للتوأم (docs/legal/AI_CHARACTER_PRIVACY.md). «المشرفون فقط» للتجربة.",
      modes: { off: "متوقف", admins: "المشرفون فقط", all: "الجميع" },
      overview: (consents, personas, messages7d) => `${consents} موافقات · ${personas} صور · ${messages7d} أسئلة (7 أيام)`,
      accuracy: (hits, guesses) => `دقة التوائم: ${hits}/${guesses}`,
      changed: (mode) => `التوأم الذكي: ${mode}`,
      failed: "تعذّر التغيير. هل طُبّق ملف ai_character.sql؟",
      confirmAllTitle: "تشغيله للجميع؟",
      confirmAllMsg: "فقط إذا كانت سياسة الخصوصية محدّثة – وإلا فابدأ بـ«المشرفون فقط».",
      confirmBtn: "تشغيل",
      cancelBtn: "إلغاء",
    },
    share: {
      shareBtn:     "مشاركة",
      dialogTitle:  "مشاركة الإجابة",
      shareFailed:  "فشلت المشاركة. حاول مرة أخرى.",
      wonBadge:     "فزت!",
      winningAnswerLabel: "إجابة الفائز",
      levelBadge:   (level) => `المستوى ${level}`,
      hookLine:     "ماذا كنت ستجيب؟ 👀 efred.app",
      linkHint:     "افتح في efred:",
      shareAllBtn:         "مشاركة الكل",
      shareAllDialogTitle: "مشاركة كل الإجابات",
      shareAllSubhead:     "إجاباتي اليوم",
    },
    // Gulf dialect, per instruction.
    tutorial: {
      skipBtn: "تخطي",
      nextBtn: "التالي",
      doneBtn: "يلا نلعب! 🚀",
      slideTitles: [
        "أسئلة اليوم",
        "الفيد",
        "رفيقك",
        "أوضاع الحفلة",
        "سؤال ملفك الشخصي",
      ],
      slideBodies: [
        "كل يوم فيه أسئلة جديدة تنتظرك. بس اقرأ وجاوب — ما تحتاج أكثر من كذا.",
        "شوف بالفيد وش جاوب الثانيين.",
        "رفيقك يكبر وياك — يتشكّل من تفاعلات الثانيين.",
        "العب مع أصحابك: طاقم، ثنائي، المحتال، مين قالها؟ وأكثر.",
        "اطرح سؤالك في ملفك الشخصي — والناس تجاوبك مباشرة.",
      ],
    },
    notifications: {
      prePromptMsg:        "🌍 هل تريد أن نخبرك عندما يتفاعل أحد مع إجابتك — وعندما ينتظرك سؤال جديد؟",
      prePromptYes:        "نعم، ذكّرني",
      prePromptLater:      "لاحقاً",
      dailyReminderBody:   "🌍 العالم يفكر اليوم بشيء جديد...",
      streakGuardBody:     (days) => `🔥 سلسلتك (${days}) تنتهي الليلة. بطاقة واحدة تكفي للحفاظ عليها.`,
      timeCapsuleReadyBody: "📬 رسالة منك بانتظارك!",
      settingsLabel:       "تذكير يومي",
      settingsHint:        "يذكّرك الساعة 7 مساءً إذا لم تُجب على أسئلة اليوم بعد.",
      permissionDeniedMsg: "الإشعارات معطّلة. فعّلها من إعدادات النظام.",
      engagementSettingsLabel: "إشعارات التعليقات والتفاعلات",
      engagementSettingsHint:  "نُعلمك عندما يعلّق أحد على إجاباتك أو يتفاعل معها.",
    },
    notificationCenter: {
      title:           "الإشعارات",
      emptyMsg:        "لا توجد إشعارات بعد.",
      followText:      (name) => `${name} يتابعك الآن`,
      commentText:     (name) => `علّق ${name} على إجابتك`,
      reactionText:    (name) => `تفاعل ${name} مع إجابتك`,
      commentReactionText:       (name) => `تفاعل ${name} مع تعليقك`,
      profileQuestionAnswerText: (name) => `أجاب ${name} على سؤالك`,
      evolutionText:   "تطوّر رفيقك!",
      answerRemovedText:  "تمت إزالة إجابتك.",
      commentRemovedText: "تمت إزالة تعليقك.",
      profileQuestionPublishedText: (name) => `نشر ${name} سؤالاً جديداً`,
      allTab:          "الكل",
      forYouTab:       "لك",
      forYouEmpty:     "لم يلعب أحد من أصدقائك اليوم بعد. عد لاحقاً.",
      forYouNoFollows: "تابع أصدقاءك – وسترى هنا إجاباتهم على بطاقات اليوم.",
      forYouFindFriends: "ابحث عن أصدقاء",
      justNowLabel:    "الآن",
      minutesAgoLabel: (n) => `منذ ${n} ${n === 1 ? "دقيقة" : "دقائق"}`,
      hoursAgoLabel:   (n) => `منذ ${n} ${n === 1 ? "ساعة" : "ساعات"}`,
      daysAgoLabel:    (n) => `منذ ${n} ${n === 1 ? "يوم" : "أيام"}`,
      loadFailedMsg:   "تعذر تحميل الإشعارات.",
    },
    answerDetail: {
      notFoundMsg: "هذه الإجابة لم تعد موجودة.",
    },
    questionDetail: {
      emptyMsg: "لسه مفيش إجابات على السؤال ده.",
    },
    sound: {
      settingsLabel: "المؤثرات الصوتية",
      settingsHint:  "أصوات قصيرة عند الإجابة والتصويت والفوز والترقية للمستوى التالي.",
    },
    settings: {
      screenTitle:        "الإعدادات",
      languageLabel:      "اللغة",
      legalSectionTitle:  "الشؤون القانونية",
      privacyPolicyLabel: "سياسة الخصوصية",
      termsOfServiceLabel: "شروط الاستخدام",
    },
    ranks: {
      titles: ["مبتدئ", "مفكر", "صاحب رؤية", "أستاذ", "أسطورة"],
    },
    leaderboard: {
      entryPoint:    "🏆 لوحة المتصدرين",
      title:         "لوحة المتصدرين",
      totalHeader:   "الإجمالي",
      totalXpLabel:  "إجمالي نقاط الخبرة",
      emptyMsg:      "تابع أصدقاءك لتقارنوا نتائجكم!",
      loadFailed:    "تعذر تحميل لوحة المتصدرين.",
      globalTab:     "🌍 عالمي",
      friendsTab:    "👥 الأصدقاء",
      myRankLabel:   (rank) => `ترتيبك: #${rank}`,
      tileLabel:     "لوحة المتصدرين",
    },
    answerOfTheDay: {
      title:    "🏆 إجابة اليوم",
      subtitle: "الإجابة الأكثر تصويتاً أمس",
    },
    commentOfTheDay: {
      title: "تعليق اليوم",
    },
    weeklyArchive: {
      sectionTitle:   "الأسبوع الماضي",
      statsLine:      (a, q) => `${a} إجابة · ${q} سؤال`,
      openPill:       (n) => `${n} مفتوح`,
      weekdayAbbr:    ["ح", "ن", "ث", "ر", "خ", "ج", "س"],
      topAnswerLabel: (n) => `🏆 أفضل إجابة · ${n} صوت`,
      answeredBadge:  "✓ جاوبت",
      footerStats:    (a, c) => `👥 ${a} إجابة · ${c} تعليق`,
      viewAllCta:     "شوف الكل ←",
      waitingLabel:   (n) => `👥 ${n} إجابة في انتظارك`,
      catchUpCta:     "جاوب دلوقتي",
      emptyMsg:       "لسه مفيش أرشيف متاح.",
      modalTitle:     "جاوب على سؤال فاتك",
      xpHint:         (n) => `+${n} XP (بونص التعويض)`,
      submitFailedMsg: "فشل الإرسال. حاول مرة أخرى.",
    },
    search: {
      placeholder: "ابحث عن اسم مستخدم…",
      prompt:      "ابحث عن لاعبين آخرين",
      noResults:   "لا يوجد لاعبون",
    },
    followList: {
      followersTitle: "المتابعون",
      followingTitle: "يتابع",
      followersEmpty: "لا يوجد متابعون بعد.",
      followingEmpty: "لا يتابع أحداً بعد.",
    },
    couple: {
      cardTitle:            "💜 مع بعض",
      cardSubtitle:         "أسئلة ليكم الاتنين",
      badgeLabel:           "أنتما فقط",
      newModeCardTitle:     "💫 أول فصل",
      newModeLabel:         "أول فصل",
      newModeCardSubtitle:  "أسئلة خفيفة عشان تتعرفوا على بعض",
      newModeBadgeLabel:    "لسه في بداية الحب",
      deepModeCardTitle:    "🔥 ارتباط عميق",
      deepModeLabel:        "ارتباط عميق",
      deepModeCardSubtitle: "أسئلة صريحة للأزواج اللي عدّوا سنين مع بعض",
      deepModeBadgeLabel:   "مع بعض من سنين",
      entryTitle:           "مع بعض",
      entrySub:             "للأزواج · لاعبين اتنين",
      nextLevelHint:        "المستوى الجاي…",
      levelPathCaption:     (count) => `${count} مستويات · تُكتشف مرحلة بمرحلة`,
      createRoom:           "اعمل أوضة",
      youBecomeHost:        "شارك الكود مع شريكك",
      orJoin:               "أو انضم",
      guestNamePlaceholder: "اسمك",
      codePlaceholder:      "الكود",
      join:                 "انضم",
      invalidCodeTitle:     "كود غير صحيح",
      invalidCodeMsg:       "راجع الكود وحاول تاني.",
      wrongModeNotCoupleMsg: "دي مش أوضة وضع الأزواج",
      notLoggedInTitle:     "لازم تسجل دخول",
      notLoggedInMsg:       "الوضع ده محتاج حساب — سجل دخولك عشان تلعب.",
      createFailedTitle:    "خطأ",
      createFailedMsg:      "معرفناش نعمل الأوضة.",
      roomCodeLabel:        "كود أوضتكم",
      shareCode:            "شارك الكود ده مع شريكك",
      copyCode:             "📋 انسخ الكود",
      copiedConfirm:        "اتنسخ!",
      shareInvite:          "📤 شارك",
      shareMessage:         (code) => `خلينا نلعب سوا في EFRED 💜 الكود: ${code} — ${joinUrl(code)}`,
      waitingForPartner:    "بنستنى شريكك…",
      levelNames:           ["أول نظرة", "فراشات", "شرارة", "شغف", "كلام صادق", "وصلنا", "بلا دروع", "رابطة الروح"],
      levelUpTitle:    (i) => ([
        "المستوى 1: كسر الجليد 1 💜", "المستوى 2: كسر الجليد 2 💜",
        "المستوى 3: غزل 1 🔥", "المستوى 4: غزل 2 🔥",
        "المستوى 5: قرب أكتر 1 💫", "المستوى 6: قرب أكتر 2 💫",
        "المستوى 7: عمق 1 🌙", "المستوى 8: عمق 2 🌙",
      ] as const)[i],
      levelUpSubtitle: (i) => ([
        "تعارفوا من جديد…", "لسه بنكسر الجليد…",
        "هيبقى أكتر شخصية…", "هيبقى أكتر شخصية كمان…",
        "هيبقى أصدق…", "هيبقى أصدق كمان…",
        "هيبقى عميق وحميمي…", "هيبقى أعمق كمان…",
      ] as const)[i],
      levelUpContinue:      "كمّل",
      roundLabel:      (n, total) => `سؤال ${n} من ${total}`,
      placeholder:          "إجابتك…",
      submit:               "جاوب",
      waitingForYou:        "شريكك بينتظر إجابتك…",
      bothAnswered:         "الاتنين جاوبتوا! 💜",
      yourAnswer:           "إجابتك",
      partnerAnswer:        "إجابة شريكك",
      // New agree/disagree + compatibility copy is Gulf dialect, per
      // instruction — note this reads inconsistently next to the
      // surrounding Egyptian-dialect couple.* strings above (ده, كمّل,
      // خلصتوا) still shipped in this file.
      agreeButton:          "❤️ إحنا متفقين",
      disagreeButton:       "💔 مب متفقين",
      waitingForPartnerChoice: "ننتظر اختيار شريكك…",
      matchedToast:         "متفقين مع بعض! +5 XP 💜",
      nextQuestion:         "كمّل",
      compatTitleNew:       "شقد متشابهين؟",
      compatTitleDeep:      "شقد تعرفون بعض؟",
      compatLabelNew: (p) =>
        p >= 80 ? "تفكيركم متشابه وايد 🌟" :
        p >= 60 ? "عندكم أشياء وايدة مشتركة 😊" :
        p >= 40 ? "فروقات حلوة 🤔" :
        p >= 20 ? "مختلفين وايد — حماس! ⚡" :
        "الأضداد تنجذب 💫",
      compatLabelDeep: (p) =>
        p >= 80 ? "توأم روح 💫" :
        p >= 60 ? "ارتباط عميق 🔥" :
        p >= 40 ? "فريق زين 🤝" :
        p >= 20 ? "لسه تكبرون مع بعض 🌱" :
        "فيه وايد تكتشفونه 🗺️",
      questionsAgreedLabel: (agreed, total) => `${agreed} من ${total} أسئلة متفقين عليها`,
      shareCompatButton:    "📤 شارك",
      leaveLobby:           "خروج",
    },
    whosaidit: {
      cardTitle:            "🕵️ مين قال كده؟",
      cardSubtitle:         "خمّن مين كتب كل إجابة",
      badgeLabel:           "3–8 لاعبين",
      entryTitle:           "مين قال كده؟",
      entrySub:             "إجابات مجهولة · خمّن مين كتبها",
      pickCategoryTitle:    "اختار الفئة",
      freePlayTitle:        "لعب حر",
      freePlaySubtitle:     "أسئلة عشوائية من كل الفئات",
      arenaCardSubtitle:    (name) => `أسئلة من ${name}`,
      createRoom:           "اعمل أوضة",
      youBecomeHost:        "هتبقى الهوست",
      orJoin:               "أو",
      codePlaceholder:      "كود من 6 أحرف",
      join:                 "انضم",
      invalidCodeTitle:     "كود غير صحيح",
      invalidCodeMsg:       "من فضلك اكتب كود من 6 أحرف.",
      wrongModeMsg:         "دي مش أوضة „مين قال كده؟“.",
      notLoggedInTitle:     "لازم تسجل دخول",
      notLoggedInMsg:       "الوضع ده محتاج حساب — سجل دخولك عشان تلعب.",
      createFailedTitle:    "معرفناش نعمل الأوضة",
      createFailedMsg:      "حاول تاني.",
      roomCodeLabel:        "كود الأوضة",
      shareCode:            "شارك الكود ده مع أصحابك",
      copyCode:             "📋 انسخ الكود",
      copiedConfirm:        "اتنسخ!",
      shareInvite:          "📤 شارك",
      shareMessage:         (code) => `العب معايا "مين قال كده؟" في EFRED! 🕵️ الكود: ${code} — انضم من هنا، حتى بدون التطبيق: ${joinUrl(code)}`,
      playersReady:         (n) => `${n} لاعب جاهز`,
      startGame:            "ابدأ اللعبة",
      hostHint:             "الهوست بس هو اللي يقدر يبدأ اللعبة",
      minPlayersHint:       (current) => `لازم 3 لاعبين على الأقل (دلوقتي ${current})`,
      leaveLobby:           "اخرج من الأوضة",
      roundLabel:           (n, total) => `جولة ${n} من ${total}`,
      placeholder:          "إجابتك… (حد أقصى 80 حرف)",
      submit:               "ابعت الإجابة",
      waitingForOthers:     "بنستنى باقي اللاعبين …",
      startGuessingBtn:     "🔍 ابدأ مرحلة التخمين",
      guessingTitle:        "مين قال كده؟",
      yourAnswerLabel:      "إجابتك",
      progressLabel:        (assigned, total) => `${assigned} من ${total} اتحدد`,
      submitGuessesBtn:     "ابعت التخمينات",
      guessesSubmittedWaiting: "بنستنى لحد ما الكل يخمن …",
      closeGuessingBtn:     "🏆 ابدأ النتيجة",
      revealTitle:          "الحل",
      realAuthorLabel:      (name) => `✍️ ${name}`,
      correctBadge:         "✓ صح",
      wrongBadge:           "✗ غلط",
      noOneGuessed:         "محدش خمّن",
      roundScoreLabel:      (correct, fooled, xp) => `${correct} صح · ${fooled}× خدعوا الناس · +${xp} XP`,
      scoreboardTitle:      "🏆 لوحة النتائج",
      continueBtn:          "جولة جديدة",
      gameOverTitle:        "🏁 اللعبة خلصت",
      waitingForHost:       "بنستنى الهوست …",
    },
    impostor: {
      cardTitle:            "🎭 الدخيل",
      cardSubtitle:         "واحد بياخد سؤال مختلف — لاقوه",
      badgeLabel:           "3–8 لاعبين",
      entryTitle:           "الدخيل",
      entrySub:             "واحد فيكم هياخد سؤال مختلف شوية",
      pickCategoryTitle:    "اختار الفئة",
      freePlayTitle:        "لعب حر",
      freePlaySubtitle:     "أزواج أسئلة عشوائية من كل الفئات",
      arenaCardSubtitle:    (name) => `أزواج أسئلة من ${name}`,
      orJoin:               "أو",
      codePlaceholder:      "كود من 6 أحرف",
      join:                 "انضم",
      invalidCodeTitle:     "كود غير صحيح",
      invalidCodeMsg:       "من فضلك اكتب كود من 6 أحرف.",
      wrongModeMsg:         "دي مش أوضة „الدخيل“.",
      notLoggedInTitle:     "لازم تسجل دخول",
      notLoggedInMsg:       "الوضع ده محتاج حساب — سجل دخولك عشان تلعب.",
      createFailedTitle:    "معرفناش نعمل الأوضة",
      createFailedMsg:      "حاول تاني.",
      roomCodeLabel:        "كود الأوضة",
      shareCode:            "شارك الكود ده مع أصحابك",
      copyCode:             "📋 انسخ الكود",
      copiedConfirm:        "اتنسخ!",
      shareInvite:          "📤 شارك",
      shareMessage:         (code) => `العب معايا "الدخيل" في EFRED! 🎭 الكود: ${code} — انضم من هنا، حتى بدون التطبيق: ${joinUrl(code)}`,
      playersReady:         (n) => `${n} لاعب جاهز`,
      startGame:            "ابدأ اللعبة",
      hostHint:             "الهوست بس هو اللي يقدر يبدأ اللعبة",
      minPlayersHint:       (current) => `لازم 3 لاعبين على الأقل (دلوقتي ${current})`,
      leaveLobby:           "اخرج من الأوضة",
      roundLabel:           (n, total) => `جولة ${n} من ${total}`,
      placeholder:          "إجابتك… (حد أقصى 80 حرف)",
      submit:               "ابعت الإجابة",
      waitingForOthers:     "بنستنى باقي اللاعبين …",
      startAccusingBtn:     "🔍 ابدأ التصويت",
      accusingTitle:        "مين أخد سؤال مختلف؟",
      accusingSub:          "اقرا كل الإجابات — واحد جاوب على سؤال مختلف شوية",
      yourAnswerLabel:      "إجابتك",
      voteConfirmedLabel:   (name) => `انت متشكك في ${name}`,
      voteSubmittedWaiting: "بنستنى لحد ما الكل يصوّت …",
      closeAccusingBtn:     "🏆 ابدأ الحل",
      revealTitle:          "الحل",
      variantALabel:        "سؤال المجموعة",
      variantBLabel:        "سؤال الدخيل",
      impostorRevealLabel:  (name) => `🎭 ${name} كان الدخيل`,
      survivedLabel:        "ماتكشفش! +15 XP",
      caughtLabel:          "اتكشف!",
      unknownOutcomeLabel:  "النتيجة غير معروفة — الحساب محذوف",
      correctVoteBadge:     "✓ شك صح",
      wrongVoteBadge:       "✗ شك غلط",
      votedForLabel:        (suspect) => `شك في ${suspect}`,
      didNotVoteLabel:      "معصوتش",
      roundScoreLabel:      (xp) => `+${xp} XP`,
      scoreboardTitle:      "🏆 لوحة النتائج",
      continueBtn:          "جولة جديدة",
      gameOverTitle:        "🏁 اللعبة خلصت",
      waitingForHost:       "بنستنى الهوست …",
    },
    guessme: {
      cardTitle:                    "🔮 خمّن إجابتي",
      cardSubtitle:                  "عارفني قد إيه؟ خمّن اللي كتبته",
      badgeLabel:                    "2–8 لاعبين",
      entryTitle:                    "خمّن إجابتي",
      entrySub:                      "واحد بيجاوب، والباقي بيخمّنوا هو كتب إيه",
      pickCategoryTitle:             "اختار الفئة",
      freePlayTitle:                  "لعب حر",
      freePlaySubtitle:               "أسئلة عشوائية من كل الفئات",
      arenaCardSubtitle:              (name) => `أسئلة من ${name}`,
      orJoin:                         "أو",
      codePlaceholder:                "كود من 6 أحرف",
      join:                           "انضم",
      invalidCodeTitle:               "كود غير صحيح",
      invalidCodeMsg:                 "من فضلك اكتب كود من 6 أحرف.",
      wrongModeMsg:                   "دي مش أوضة „خمّن إجابتي“.",
      notLoggedInTitle:               "لازم تسجل دخول",
      notLoggedInMsg:                 "الوضع ده محتاج حساب — سجل دخولك عشان تلعب.",
      createFailedTitle:              "معرفناش نعمل الأوضة",
      createFailedMsg:                "حاول تاني.",
      roomCodeLabel:                  "كود الأوضة",
      shareCode:                      "شارك الكود ده مع أصحابك",
      copyCode:                       "📋 انسخ الكود",
      copiedConfirm:                  "اتنسخ!",
      shareInvite:                    "📤 شارك",
      shareMessage:                   (code) => `العب معايا "خمّن إجابتي" في EFRED! 🔮 الكود: ${code} — انضم من هنا، حتى بدون التطبيق: ${joinUrl(code)}`,
      playersReady:                   (n) => `${n} لاعب جاهز`,
      startGame:                      "ابدأ اللعبة",
      hostHint:                       "الهوست بس هو اللي يقدر يبدأ اللعبة",
      minPlayersHint:                 (current) => `لازم لاعبين اتنين على الأقل (دلوقتي ${current})`,
      leaveLobby:                     "اخرج من الأوضة",
      roundLabel:                     (n, total) => `جولة ${n} من ${total}`,
      placeholder:                    "إجابتك… (حد أقصى 80 حرف)",
      submit:                         "ابعت الإجابة",
      waitingForTargetLabel:          (name) => `${name} بيكتب دلوقتي …`,
      yourTurnLabel:                  "دورك! الباقي هيحاولوا يخمّنوا هتكتب إيه",
      predictTitle:                   "الشخص ده كتب إيه في رأيك؟",
      predictSub:                     (name) => `حاول تخمّن ${name} جاوب بإيه`,
      predictPlaceholder:             "تخمينك… (حد أقصى 80 حرف)",
      submitPredictionBtn:            "ابعت التخمين",
      predictionSubmittedWaiting:     "بنستنى باقي اللاعبين …",
      waitingForPredictions:          "بنستنى تخمينات الباقي …",
      startJudgingBtn:                "🔍 ابدأ التقييم",
      judgingTitle:                   "مين كان صح؟",
      judgingSub:                     "دوس على كل تخمين عشان تحدد صح ولا غلط",
      yourAnswerLabel:                "إجابتك",
      hitLabel:                       "صح",
      missLabel:                      "غلط",
      judgingDoneBtn:                 "خلصت",
      waitingForJudging:              "الشخص المستهدف بيقيّم التخمينات دلوقتي …",
      forceSkipBtn:                   "تخطي الجولة",
      forceSkipWarning:               "محدش هياخد نقط في الجولة دي.",
      forceCloseBtn:                  "إنهاء الجولة",
      forceCloseWarning:              "الإجابات اللي مانفعتش تتبعت هتتحسب غلط.",
      revealTitle:                    "الحل",
      realAnswerLabel:                "الإجابة الحقيقية",
      correctBadge:                   "✓ خمّن صح",
      wrongBadge:                     "✗ خمّن غلط",
      predictorXpLabel:               (xp) => `+${xp} XP`,
      targetXpLabel:                  (xp) => `+${xp} XP`,
      scoreboardTitle:                "🏆 لوحة النتائج",
      continueBtn:                    "جولة جديدة",
      gameOverTitle:                  "🏁 اللعبة خلصت",
      waitingForHost:                 "بنستنى الهوست …",
    },
    admin: {
      title:                       "الإدارة",
      statsTab:                    "📊 نظرة عامة",
      questionsTab:                "كل الأسئلة",
      usersTab:                    "بحث عن مستخدم",
      selfTab:                     "إجاباتي",
      reportsTab:                  "البلاغات",
      statsSectionTitle:           "نظرة عامة",
      refreshBtn:                  "تحديث",
      statsLoadFailedMsg:          "تعذر تحميل الإحصائيات.",
      statTotalUsers:              "المستخدمون المسجلون",
      statNewUsers24h:             "جدد (24 ساعة)",
      statNewUsers7d:              "جدد (7 أيام)",
      statActiveUsers24h:          "نشطون (24 ساعة)",
      statAnswersToday:            "إجابات اليوم",
      statAnswersTodayBreakdown:   (daily, party) => `${daily} يومي · ${party} بارتي`,
      statActiveRooms:             "غرف نشطة",
      statActiveRoomsPlayers:      (n) => `${n} لاعب`,
      signupsTitle:                "🆕 تسجيلات جديدة",
      signupsEmpty:                "لا توجد تسجيلات بعد.",
      signupsLoadFailedMsg:        "تعذر تحميل التسجيلات.",
      signupAnsweredBadge:         "أجاب بالفعل",
      signupNotAnsweredBadge:      "لسه ما جاوبش",
      pushLogSectionTitle:              "📡 تسجيل الإشعارات",
      pushLogEmpty:                     "لا توجد محاولات تسجيل بعد.",
      pushLogOutcomeGrantedTokenSaved:  "تم حفظ الرمز",
      pushLogOutcomePermissionDenied:   "تم رفض الإذن",
      pushLogOutcomePermissionDismissed:"تم تجاهل الرسالة",
      pushLogOutcomeTokenCallThrew:     "فشل جلب الرمز",
      pushLogOutcomeDbWriteFailed:      "فشل الكتابة في قاعدة البيانات",
      pushLogOutcomeUnsupportedPlatform:"المنصة غير مدعومة",
      searchQuestionsPlaceholder:  "ابحث في الأسئلة…",
      searchByNumberPlaceholder:   "ابحث برقم #",
      numberResultLabel:           (n) => `لقيناها: #${n}`,
      numberNotFoundMsg:           (n) => `مفيش سؤال بالرقم #${n}.`,
      sortByLabel:                 "رتّب حسب:",
      sortByUpdated:               "آخر تعديل",
      sortByCategory:              "الفئة",
      sortByCreated:               "تاريخ الإنشاء",
      updatedAtLabel:              (date) => `آخر تعديل: ${date}`,
      noQuestions:                 "لا توجد أسئلة.",
      deleteBtn:                   "حذف",
      deleteQuestionConfirmTitle:  "حذف السؤال؟",
      deleteQuestionConfirmMsg:    (text) => `سيتم إزالة "${text}" من التداول. متابعة؟`,
      deleteQuestionFailed:        "فشل الحذف.",
      allCategory:                 "الكل",
      coupleModeCategory:          "وضع الزوجين",
      communityCategory:           "المجتمع",
      inactiveBadge:               "غير نشط",
      reviewedBadge:               "تمت المراجعة",
      reviewedCountLabel:          (reviewed, total, pct) => `${reviewed} من ${total} تمت مراجعتها (${pct}%)`,
      onlyUnreviewedFilter:        "غير المراجعة فقط",
      markReviewedBtn:             "تمييز كمُراجَع",
      markReviewedFailed:          "تعذّر التمييز كمُراجَع.",
      loadMoreQuestions:           "تحميل المزيد",
      editBtn:                     "تعديل",
      saveBtn:                     "حفظ",
      textDeLabel:                 "النص (ألمانية)",
      textArLabel:                 "النص (عربية)",
      textEnLabel:                 "النص (إنجليزية)",
      categoryLabel:               "الفئة",
      tierLabel:                   "المستوى",
      tierJunior:                  "صغار",
      tierStandard:                "عادي",
      tierAdult:                   "بالغين",
      updateQuestionFailed:        "فشل الحفظ.",
      questionTypeLabel:           "نوع السؤال",
      allTypes:                    "كل الأنواع",
      typeHypothetical:            "افتراضي",
      typeConfession:              "اعتراف",
      typeMemory:                  "ذكرى",
      typeDilemma:                 "معضلة",
      typeHotTake:                 "رأي مثير للجدل",
      typePrediction:              "توقع",
      typePersuade:                "إقناع",
      typeSuperlative:             "الأكثر/الأسوأ",
      typeJudgment:                "حكم أخلاقي",
      typePerspective:             "منظور",
      dailyQuestionTitle:          "أسئلة اليوم",
      dailySlotLabel:              (slot) => `السؤال ${slot}`,
      dailyAutoBadge:              "تلقائي",
      noDailyQuestion:             "لا يوجد سؤال يومي محدد.",
      pickNewDailyBtn:             "اختيار سؤال جديد",
      setDailyQuestionFailed:      "تعذر تعيين سؤال اليوم.",
      noCandidateQuestions:        "لم يتم العثور على أسئلة مناسبة.",
      browseQuestionsBtn:          "🔍 دوّر على سؤال",
      pickerModalTitle:            (slot) => `اختار سؤال للسلوت ${slot}`,
      pickerSelectBtn:             "اختيار",
      pickerSettingFailedMsg:      "تعذر تعيين السؤال.",
      confirmDailyBtn:             "تأكيد أسئلة اليوم",
      confirmDailyHint:            "اختر سؤالاً لكل مكان قبل التأكيد.",
      confirmDailySuccessMsg:      "أسئلة اليوم أصبحت مباشرة الآن!",
      confirmDailyFailedMsg:       "فشل التأكيد.",
      confirmedForDate:            (date) => `✅ مؤكدة لليوم (${date})`,
      notConfirmedYet:             "لم يتم التأكيد لليوم بعد.",
      resetDailyBtn:               "🔄 بدء جولة جديدة",
      resetDailyDisabledHint:      "يتوفر فقط بعد تأكيد أسئلة اليوم.",
      resetDailyConfirmTitle:      "بدء جولة جديدة؟",
      resetDailyConfirmMsg:        "سيتم حذف إجاباتك على أسئلة اليوم (محليًا ومن قاعدة البيانات) حتى تتمكن من الإجابة عليها مجددًا للاختبار. الإجابات الأخرى لن تتأثر.",
      resetDailySuccessMsg:        "تم بدء جولة جديدة — يمكن الإجابة على أسئلة اليوم مجددًا.",
      resetDailyFailedMsg:         "تعذر بدء جولة جديدة.",
      searchUserPlaceholder:       "ابحث عن اسم مستخدم…",
      noUsers:                     "لا يوجد مستخدمون.",
      statXp:                      "XP",
      statLevel:                   "المستوى",
      statAnswers:                 "الإجابات",
      statWins:                    "الانتصارات",
      clearLocalBtn:               "حذف الإجابات",
      deleteDbBtn:                 "حذف كل الإجابات (قاعدة البيانات)",
      deleteAnswersConfirmTitle:   "حذف الإجابات؟",
      deleteAnswersConfirmMsg:     (username) => `سيتم حذف كل إجابات ${username} نهائيًا من قاعدة البيانات. متابعة؟`,
      deleteAnswersFailed:         "فشل الحذف.",
      deleteDone:                  "تم.",
      resetPasswordBtn:            "إعادة تعيين كلمة المرور",
      resetPasswordConfirmTitle:   "إرسال رابط إعادة التعيين؟",
      resetPasswordConfirmMsg:     (email) => `إرسال إلى ${email}؟`,
      resetPasswordSuccessMsg:     (email) => `تم إرسال رابط إعادة التعيين إلى ${email}.`,
      resetPasswordFailedMsg:      "تعذر إرسال رابط إعادة التعيين.",
      resetPasswordLookupFailedMsg:"تعذر تحديد عنوان البريد الإلكتروني.",
      selfIntro:                   "يحذف إجاباتك الخاصة — محليًا ومن قاعدة البيانات.",
      answeredCountLabel:          (n) => `الأسئلة المجابة على هذا الجهاز: ${n}`,
      selfDeleteBtn:               "حذف إجاباتي",
      selfDeleteConfirmMsg:        "سيتم حذف إجاباتك نهائيًا (محليًا ومن قاعدة البيانات). متابعة؟",
      cancel:                      "إلغاء",
      localOnlyHint:               "يعمل محليًا فقط لحسابك أنت",
      submissionsTitle:            "💡 الاقتراحات",
      submissionsEmpty:            "لا توجد اقتراحات معلقة.",
      submissionReasonLabel:       "السبب",
      submissionSubmittedLabel:    (date) => `أُرسل في ${date}`,
      approveBtn:                  "✅ قبول",
      rejectBtn:                   "❌ رفض",
      approveConfirmTitle:         "قبول السؤال",
      approveShowAuthorLabel:      "إظهار اسم المُرسِل مع السؤال",
      approveConfirmBtn:           "قبول",
      approveFailedMsg:            "فشل القبول. حاول مرة أخرى.",
      rejectPromptTitle:           "رفض الاقتراح",
      rejectNotePlaceholder:       "سبب مختصر (اختياري)",
      rejectConfirmBtn:            "رفض",
      rejectFailedMsg:             "فشل الرفض. حاول مرة أخرى.",
      reportsTitle:                "🚩 البلاغات",
      reportsEmpty:                "لا توجد بلاغات معلقة.",
      reportsQuestionLabel:        "السؤال",
      reportsAnswerLabel:          "الإجابة",
      reportsNoteLabel:            "ملاحظة",
      reportsReportedBy:           (username) => `أُبلغ عنه من @${username}`,
      reportsReportedByDeleted:    "أُبلغ عنه من حساب محذوف",
      reportsCountLabel:           (n) => `أُبلغ عنه ${n} مرة`,
      reportsDismissBtn:           "تجاهل",
      reportsRemoveBtn:            "إزالة",
      reportsDismissFailedMsg:     "فشل التجاهل. حاول مرة أخرى.",
      reportsRemoveFailedMsg:      "فشلت الإزالة. حاول مرة أخرى.",
    },
    report: {
      flagLabel:            "الإبلاغ عن الإجابة",
      modalTitle:            "الإبلاغ عن الإجابة",
      reasons: {
        spam:          "سبام",
        offensive:     "مسيء",
        harassment:    "تحرش",
        inappropriate: "غير لائق",
        other:         "أخرى",
      },
      notePlaceholder:       "تفاصيل إضافية (اختياري)",
      submitBtn:             "إبلاغ",
      cancelBtn:             "إلغاء",
      thanksMsg:             "شكرًا، سنراجع ذلك 🙏",
      failedMsg:             "فشل الإبلاغ. حاول مرة أخرى.",
      alreadyReportedHint:   "لقد أبلغت عن هذه الإجابة من قبل.",
    },
    comments: {
      sectionTitle:      (n) => `💬 ${n} ${n === 1 ? "تعليق" : "تعليقات"}`,
      placeholder:       "اكتب تعليقًا...",
      postBtn:           "إرسال",
      emptyMsg:          "لا توجد تعليقات بعد. كن أول من يعلق!",
      charCounter:       (used, max) => `${used}/${max}`,
      postFailedMsg:     "تعذر إرسال التعليق. حاول مرة أخرى.",
      rateLimitMsg:      "أنت تعلّق كثيرًا الآن. حاول لاحقًا.",
      profanityMsg:      "يحتوي هذا التعليق على لغة غير لائقة.",
      menuLabel:         "خيارات إضافية",
      reportBtn:         "إبلاغ",
      blockBtn:          "حظر",
      blockConfirmTitle: "حظر هذا المستخدم؟",
      blockConfirmMsg:   "لن ترى بعد الآن إجابات أو تعليقات من هذا المستخدم.",
      blockConfirmBtn:   "حظر",
      cancelBtn:         "إلغاء",
      blockedToast:      "تم حظر المستخدم.",
      blockFailedMsg:    "فشل الحظر. حاول مرة أخرى.",
    },
    submitQuestion: {
      title:               "اقتراح سؤال",
      mainLangLabel:       "بكتب بلغة:",
      textDeLabel:         "ألماني",
      textDePlaceholder:   "مثال: ما كان أكثر موقف محرج مررت به؟",
      textArLabel:         "عربي",
      textArPlaceholder:   "الترجمة العربية",
      textEnLabel:         "إنجليزي",
      textEnPlaceholder:   "English translation",
      optionalTag:         "اختياري",
      categoryLabel:       "الفئة",
      reasonLabel:         "لماذا هذا سؤال جيد لـ EFRED؟",
      reasonPlaceholder:   "لماذا هذا سؤال جيد لـ EFRED؟ (اختياري)",
      showAuthorLabel:     "إظهار اسمي مع السؤال",
      showAuthorHint:      "إذا لم يُحدد، ستظهر باسم «من أحد اللاعبين».",
      submitBtn:           "إرسال الاقتراح",
      successTitle:        "شكراً! سيتم مراجعة اقتراحك 🙏",
      successHint:         "لن نُشعرك تلقائياً — تحقق بين الحين والآخر إذا أصبح سؤالك مُفعّلاً.",
      doneBtn:             "تم",
      limitReachedMsg:     "لديك بالفعل 3 اقتراحات معلقة. انتظر حتى تتم مراجعة أحدها.",
      submitFailedMsg:     "فشل الإرسال. حاول مرة أخرى.",
      notLoggedInMsg:      "الرجاء تسجيل الدخول لاقتراح سؤال.",
      tileLabel:                "اقتراح سؤال",
      tileStatusDefault:        "اقترح",
      tileStatusSubmittedToday: "أُرسل اليوم ✓",
      tileStatusLimitReached:   "قيد المراجعة",
      promptTitle:              "عندك سؤال أفضل؟ 💡",
      promptBody:               "اقترحه – ربما يلعب EFRED كله سؤالك غداً.",
      promptBtn:                "اقتراح سؤال",
      promptSubmittedTitle:     "شكراً على سؤالك! 🙏",
      promptSubmittedBody:      "نراجعه الآن – تحقق مرة أخرى قريباً.",
      promptLimitTitle:         "أفكارك في الطريق بالفعل 💡",
    },
    questionCredit: {
      by: (username) => `💡 من @${username}`,
      anonymous:  "💡 من أحد اللاعبين",
      ownQuestion:"💡 سؤالك أنت!",
    },
    timeCapsule: {
      modalPlaceholder:   "إجابتك… (٥٠٠ حرف كحد أقصى)",
      charCounter:        (used, max) => `${used}/${max}`,
      sealBtn:             "إغلاق 🔒",
      sealedConfirmTitle:  "تم الإغلاق 🔒",
      sealedConfirmMsg:    (date) => `ستُفتح في ${date}`,
      sealedConfirmDoneBtn:"تم",
      pastAnswerLabel:     "إجابتك من ذلك الوقت",
      reflectPrompt:       "كيف ستجيب اليوم؟",
      reflectPlaceholder:  "إجابتك… (٥٠٠ حرف كحد أقصى)",
      reflectSubmitBtn:    "إرسال",
      comparisonPastLabel: "حينها",
      comparisonNowLabel:  "الآن",
      doneBtn:             "تم",
      loadFailedMsg:       "تعذر تحميل كبسولة الزمن.",
      submitFailedMsg:     "فشل الإغلاق. حاول مرة أخرى.",
      revealFailedMsg:     "فشل الفتح. حاول مرة أخرى.",
      noQuestionMsg:       "لقد أغلقت جميع أسئلة كبسولة الزمن بالفعل.",
      monthlyLimitMsg:     "لقد أرسلت كبسولة هذا الشهر",
      tileLabel:           "كبسولة الزمن",
      tileStatusReady:     "جاهزة!",
      tileStatusLocked:    "مغلقة",
      tileStatusWrite:     "اكتب",
    },
    journeys: {
      sectionTitle:        "🗺️ رحلات الفئات",
      progressLabel:       (current, total) => `${current}/${total} أسئلة تمت الإجابة عنها`,
      completedLabel:      "مكتملة ✓",
      startBtn:            "ابدأ",
      continueBtn:         "متابعة",
      questionCounter:     (current, total) => `السؤال ${current} من ${total}`,
      placeholder:         "إجابتك… (٥٠٠ حرف كحد أقصى)",
      charCounter:         (used, max) => `${used}/${max}`,
      submitBtn:           "إرسال",
      completionTitle:     "🎉 اكتملت الرحلة!",
      completionXpMsg:     (n) => `+${n} نقطة خبرة`,
      completionBadgeMsg:  "تم فتح وسام جديد! 🏅",
      completionDoneBtn:   "تم",
      loadFailedMsg:       "تعذر تحميل الرحلات.",
      submitFailedMsg:     "تعذر إرسال الإجابة. حاول مرة أخرى.",
      tileLabel:           "رحلات",
      tileActiveStatus:    (n) => `${n} نشطة`,
      tileDiscoverStatus:  "اكتشف جديد",
    },
    badges: {
      sectionTitle: "🏅 الأوسمة",
      tileLabel:    "الأوسمة",
      emptyMsg:     "لا توجد أوسمة بعد — أكمل رحلة لفتح أول وسام لك.",
    },
  },

  EN: {
    common: {
      styles: { funny: "Funny", honest: "Honest", brave: "Brave", empathy: "Empathy", cheeky: "Cheeky" },
      ownTag:      "You",
      yourPick:    "Your pick",
      voteHint:    "❤ pick",
      noAnswer:    "(no answer)",
      chooseStyle: "Choose your style",
      voteForBest: "Vote for the best answer",
      skipVoting:  "Next",
      noOtherAnswersYet: "No one else has answered yet. Check back soon!",
      followers:   "followers",
      submitAnswer:"Submit answer",
      nearMiss:    (n) => `Missed by just ${n} vote${n === 1 ? "" : "s"}! 😤`,
      comboBadge:  (n) => `🔥 ${n}x COMBO`,
      dismiss: "Dismiss",
      endRoomConfirmTitle: "Leave room?",
      endRoomConfirmMsg: "As the host, this ends the room for every other player.",
      endRoomConfirmYes: "End room",
      endRoomConfirmCancel: "Cancel",
    },
    tabs: {
      heute:     "Today",
      feed:      "Feed",
      party:     "Party",
      community: "Community",
      profil:    "Me",
      admin:     "Admin",
    },
    community: {
      guestSubtitle: "Sign in to ask your own question or to answer one.",
      stageEyebrow: "COMMUNITY",
      stageTagline: "Ask a question. Listen. Be honest.",
    },
    safety: {
      disallowedContentMsg: "Your answer contains inappropriate language and was not published.",
      interactionBlockedMsg: "Not possible – one of you has blocked the other.",
      accountSuspendedMsg: "Your account has been suspended for violating the Terms of Service. Please contact support with any questions.",
      blockUserBtn: "Block user",
      unblockBtn: "Unblock",
      unblockedToast: "User unblocked.",
      unblockFailedMsg: "Couldn't unblock. Please try again.",
      supportRowLabel: "Support & contact",
      supportFallbackTitle: "Support",
      supportFallbackMsg: (email) => `Write to us at: ${email}`,
      consentBefore: "I accept the ",
      consentAfter: ". Abusive or objectionable content is not allowed.",
      consentRequiredMsg: "Please accept the Terms of Service and the Privacy Policy.",
      adminSuspendBtn: "Suspend author",
      adminSuspendConfirmTitle: "Suspend author?",
      adminSuspendConfirmMsg: "The author will no longer be able to post, comment, react or follow.",
      adminSuspendedToast: "Author suspended.",
      adminSuspendNotPossibleMsg: "This answer has no account author (guest or deleted).",
      adminSuspendFailedMsg: "Suspending failed.",
      moreActionsLabel: "More options",
      reportAction: "Report",
      cancelAction: "Cancel",
      blockConfirmTitle: (name) => `Block ${name}?`,
      blockConfirmMsg: "They will no longer be able to follow you, comment on or react to your posts, or trigger notifications for you, and you won't see their content. You can undo this anytime from their profile.",
      blockedToastNamed: (name) => `${name} is blocked.`,
      blockFailedMsg: "Couldn't block. Please try again.",
      someUser: "This person",
      adminSuspensionsTitle: "Suspended users",
      adminSearchPlaceholder: "Search username …",
      adminSearchNoResults: "No users found.",
      adminNoSuspensions: "No suspended users.",
      adminSuspendUserBtn: "Suspend",
      adminUnsuspendBtn: "Unsuspend",
      adminUserSuspendedToast: (name) => `${name} has been suspended.`,
      adminUserUnsuspendedToast: (name) => `${name} has been unsuspended.`,
      adminLoadFailedMsg: "Loading failed.",
    },
    onboarding: {
      skip:           "Skip",
      card1Title:     "What if?",
      card1Subtitle:  "Answer a new hypothetical question every day — in your own style.",
      card2Title:     "How do others see you?",
      card2Subtitle:  "Others react to your answers — and you react to theirs.",
      card3Title:     "Your Companion",
      card3Subtitle:  "How people react to you shapes your Companion. It starts out still forming.",
      chooseLanguage: "Choose your language",
      chooseLanguageSubtitle: "Then you're straight in.",
    },
    home: {
      slogan:        "What does the world think?",
      question:      "What if you achieved your life goal today?",
      dailyProgress: (current, total) => `Question ${current} of ${total}`,
      nextQuestionBtn: "Next Question",
      deckLabel: (n, total) => `Card ${n} of ${total}`,
      playCardBtn: "Play your card",
      discardCardBtn: "Discard card ⏭️",
      peekCardsBtn: "Others' cards",
      nextCardBtn: "Draw the next card 🃏",
      othersCardsTitle: "Everyone else's cards",
      trumpLabel: "Trump · most reactions",
      trumpStamp: "👑 Trump",
      playedStamp: "Played ✓",
      emptyTable: "No other card on the table yet – you're early.",
      worldPulseShort: (count) => `🌍 ${count} played today`,
      dayDoneTitle: "All cards played",
      discoverFeedCta: "On to the world's table",
      placeholder:   "Your answer… (max 150 characters)",
      worldMood:     "World mood today",
      allAnswers:    "All answers",
      editAnswer:    "Edit",
      profileMsg:    "Create a profile — save your answers, collect XP and unlock more!",
      profileCta:    "Create profile",
      liveBadge:       "🌍 TODAY",
      worldPulseTeaser: (count) => `${count} people have already answered today`,
      dailyNotConfiguredMsg: "Today's questions are coming soon…",
      dailyDoneMsg: (cards) => `Come back tomorrow – ${cards} new cards will be waiting on the table.`,
      skipQuestionBtn: "Skip ⏭️",
      skippedToast: "Skipped",
      skipUsedHint: "Already skipped today",
      discoverSectionTitle: "Discover more",
      communitySectionTitle: "Community",
      typeHypothetical: "What If",
      typeConfession:   "Confession",
      typeMemory:       "Memory",
      typeDilemma:      "Tough Call",
      typeHotTake:      "Hot Take",
      typePrediction:   "Prediction",
      typePersuade:     "Convince Me",
      typeSuperlative:  "Superlative",
      typeJudgment:     "Is That Okay?",
      typePerspective:  "Perspective",
      answerRequiresAccountTitle: "Save your progress",
      answerRequiresAccountMsg:   "Save your answers, earn XP and a streak, and grow your own companion. Create an account to unlock it — plus see how everyone else answered.",
      answerSaveFailedMsg: "Your answer couldn't be saved. Please try again.",
      createAccountCta: "Create account",
      peekAnswersBtn: "See the community's answers",
      answerNowBtn: "Answer now",
      skipLimitReachedMsg: "You've already used today's skip — answer this question to move on.",
      reactionsCount: (n) => `${n} reaction${n === 1 ? "" : "s"}`,
      nearMissReactions: (n) => `Missed by just ${n} reaction${n === 1 ? "" : "s"}! 😤`,
      answerPrompts: {
        hypothetical: { placeholder: "Imagine it … what would you do?", starters: ["I would", "The first thing I'd do is"] },
        confession:   { placeholder: "Be honest – nobody's judging here.", starters: ["Honestly,", "I have to admit"] },
        memory:       { placeholder: "Which moment comes to mind first?", starters: ["I remember", "Once, I"] },
        dilemma:      { placeholder: "Which would you pick – and why?", starters: ["I'd pick", "For me, clearly"] },
        hot_take:     { placeholder: "Your honest opinion in one sentence.", starters: ["In my opinion,", "Honestly,"] },
        prediction:   { placeholder: "What do you think will happen?", starters: ["I think", "In a few years,"] },
        persuade:     { placeholder: "Convince us in one sentence.", starters: ["You should", "Imagine"] },
        superlative:  { placeholder: "Who or what is it for you?", starters: ["For me it's", "Definitely"] },
        judgment:     { placeholder: "Right or wrong – what do you think?", starters: ["I think it's", "It depends:"] },
        perspective:  { placeholder: "How do you see it from where you stand?", starters: ["From my point of view,", "I can understand that"] },
      },
      starterChipA11y: (s) => `Insert sentence starter: ${s}`,
      timeUpDraftKept: (s) => `⏰ The ${s} seconds are up – no more writing. Play what you wrote now.`,
      timeUpEmpty: (s) => `⏰ The ${s} seconds are up – this card has expired. Look at the answers or take the next card.`,
      alreadyAnsweredMsg: "You already answered this question with your account. Here is your saved answer – a second answer isn't possible.",
      yourAnswerTitle: "Your answer",
      ownNoReactionsYet: "No reactions yet – others can see your answer now.",
      resultsSortedHint: "Sorted by reactions – the more people react, the higher it goes.",
      worldMoodHint: "Share of all reactions today, by style",
      moreCommunityShow: "Show more from the community",
      moreCommunityHide: "Show less",
    },
    signupNudge: {
      conversationTitle: "Join the conversation",
      conversationMsg:   "Create an account to react and comment on answers.",
      followTitle: "Keep up with people",
      followMsg:   "Create an account to follow players and see what they post.",
      reportTitle: "Help keep it clean",
      reportMsg:   "Create an account to report or block content that breaks the rules.",
    },
    progress: {
      xpGained:                (n) => `+${n} XP`,
      levelUp:                 (n) => `Level ${n}!`,
      levelShort:              "Lv",
      xpToNextLevel:           (xp, next) => `${xp} XP to Level ${next}`,
      streakBrokenTitle:       "Streak broken",
      streakBrokenMsg:         "You skipped more than a day — your streak was reset. New round, fresh start!",
      streakBrokenCta:         "Continue",
      streakExtended:          (n) => `🔥 ${n}-day streak!`,
      cliffhangerTitle:        "Tomorrow: What if…",
      cliffhangerLockedHint:   "Unlocks at midnight",
      cliffhangerCountdownSuffix: "until the new question",
      remindMe:                "Remind me",
      reminderOn:              "Reminder on ✓",
    },
    solo: {
      question:    "What if you forgot everything you learned tomorrow?",
      roundLabel:  "Solo Round",
      timer45:     "45s timer",
      changeStyle: "change",
      placeholder: "Your answer… (max 80 characters)",
      submit:      "Submit",
      bestAnswer:  "🏆 Best answer",
      votes:       "votes",
      allResults:  "All results",
      playAgain:   "↺  New round",
    },
    plus: {
      name:         "EFRED Plus",
      badge:        "PLUS",
      founderBadge: "FOUNDER",
      tagline:      "Your EFRED. No ads, your own look.",
      benefitTitle: { noAds: "No ads", looks: "Companion skins", decks: "Exclusive decks", streak: "Streak shield", room: "Your room design", stats: "Your statistics", badge: "Plus badge", founder: "Founder status" },
      streakSaveReady: "🛡️ Streak shield ready: one missed day a month won't cost you your run.",
      streakSaveUsed:  (d) => `🛡️ Streak shield used this month (${d}). It's back next month.`,
      openRoom:        "Room design",
      roomTitle:       "Room design",
      roomIntro:       "This is how your room greets everyone who joins.",
      roomTheme:       "Colour",
      roomGreeting:    "Greeting",
      roomGreetingPlaceholder: "e.g. Welcome to my round!",
      roomPreviewTitle: (h) => `👑 @${h}'s room`,
      roomDisallowed:  "We can't accept this greeting as it is.",
      benefitBody:  {
        noAds:   "No more ads – not after rounds, not on your profile.",
        looks:   "Transform your companion completely: Golden King, Cosmos, Neon, Ice Crystal and more – each with its own glow and effects. Add a crown, top hat or shades. Everyone sees it on your profile.",
        decks:   "A new card deck every month, first for Plus. When you host, you unlock it for your whole group.",
        streak:  "Once a month you can miss a day without losing your run.",
        room:    "Your rooms greet everyone with your colour and your line.",
        stats:   "Best hour, strongest answer, longest run, reactions and where you stand in the community.",
        badge:   "The crown next to your name shows everyone you're a member.",
        founder: "Join now and you stay a founding member – the badge won't be available later.",
      },
      monthly:      "Monthly",
      annual:       "Yearly",
      perMonth:     "per month",
      perYear:      "per year",
      save:         (p) => `Save ${p}%`,
      trial:        (d) => `${d}-day free trial`,
      cta:          "Get Plus",
      ctaTrial:     (d) => `Start ${d} days free`,
      restore:      "Restore purchases",
      restoreNone:  "No active subscription found.",
      legal:        "The subscription renews automatically at the price shown until you cancel. You can cancel any time in your store settings, at least 24 hours before it renews.",
      terms:        "Terms of Service",
      privacy:      "Privacy",
      soon:         "EFRED Plus is coming soon.",
      signInFirst:  "Sign in to get EFRED Plus.",
      purchaseFailed: "The purchase didn't go through. You weren't charged.",
      welcomeTitle: "Welcome to EFRED Plus 👑",
      welcomeBody:  "Great to have you. The ads are gone – now give your companion its look.",
      memberTitle:  "You're a Plus member",
      memberFounder: "Founding member",
      renews:       (d) => `Renews on ${d}`,
      ends:         (d) => `Ends on ${d}`,
      manage:       "Manage subscription",
      openLooks:    "Companion look",
      openStats:    "My statistics",
      entryTitle:   "✨ EFRED Plus",
      entrySub:     "No ads, your own look, statistics",
      entryMemberSub: "Look, statistics, subscription",
      adFree:       "Ad-free with Plus",
      adLabel:      "Ad",
      removeAds:    "Remove ads",
      skin:         "Skin",
      skinOriginal: "Original",
      sourceGift:   "Your Plus is a gift from EFRED.",
      sourceAdmin:  "As an admin you have Plus automatically.",
      adminTitle:   "Manage Plus",
      adminIntro:   "Unlock Plus for players – creators, friends or testers. Admins have Plus automatically.",
      adminSearch:  "Search username …",
      adminPaying:  (n) => `${n} paying members`,
      adminGrant:   (d) => d === null ? "Permanent" : d >= 365 ? "1 year" : `${d} days`,
      adminRevoke:  "Revoke",
      adminGifts:   "Unlocked",
      adminNoGifts: "Nobody unlocked yet.",
      adminUntil:   (d) => `until ${d}`,
      adminForever: "permanent",
      adminExpired: "expired",
      adminHasStore: "pays",
      adminIsAdmin: "admin",
      adminHasGift: "unlocked",
      adminFailed:  "That didn't work.",
      adminEntry:   "👑 Manage Plus",
      looksTitle:   "Companion look",
      looksIntro:   "This is how everyone sees you on your profile.",
      aura:         "Aura",
      emblem:       "Outfit",
      frame:        "Name colour",
      none:         "None",
      save_:        "Save look",
      saved:        "Saved ✓",
      saveFailed:   "Saving didn't work.",
      lockedHint:   "Looks are part of EFRED Plus.",
      tryFree:      "Try free for 24 hours",
      tryFreeSub:   "Watch a short video",
      trialActive:  (h) => `Looks unlocked for ${h} more h`,
      trialTooSoon: "That works once a day. Back tomorrow!",
      adUnavailable: "No video available right now. Try again later.",
      statsTitle:   "My statistics",
      statsLocked:  "Statistics are part of EFRED Plus.",
      statAnswers:  "Answers",
      statActiveDays: "Active days",
      statLongestStreak: "Longest run",
      statWins:     "Wins",
      statVotes:    "Votes",
      statReactions: "Reactions",
      statBestHour: "Your best hour",
      statPercentile: (p) => `More XP than ${p}% of all players`,
      statWeeks:    "Last 12 weeks",
      statWeekdays: "Your weekdays",
      weekdayShort: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      statCategories: "Favourite categories",
      statTopReactions: "How others react to you",
      statTopAnswer: "Your strongest answer",
      statLanguages: "Your languages",
      statsEmpty:   "No data yet – answer a few questions.",
      hourLabel:    (h) => `${h}:00`,
    },
    stage: {
      title:             "Creator Stage",
      liveWith:          (h) => `Live with @${h}`,
      namePlaceholder:   "Your name",
      answerPlaceholder: "Your answer …",
      send:              "Send",
      sent:              (h) => `Got it! @${h} sees your answer first and decides whether to show it.`,
      answersCount:      (n) => n === 1 ? "1 answer" : `${n} answers`,
      shownTitle:        "On stage now",
      noneShown:         "No answer on stage yet.",
      winner:            "🏆 Winner",
      closed:            "This round is over. Thanks for playing!",
      notFound:          "This stage doesn't exist. Check the link.",
      loading:           "Loading the stage …",
      errRateLimited:    "Take a breath – you can send again in a moment.",
      errDisallowed:     "We can't accept this answer as it is.",
      errFull:           "You've sent enough answers for this round.",
      errDuplicate:      "You already sent this answer.",
      errFailed:         "Sending didn't work. Try again.",
      hostIntro:         "Ask your live viewers a question. They answer in the browser, no app needed – you see everything first and decide what's shown.",
      questionPlaceholder: "Your question for the viewers …",
      open:              "Open the stage",
      linkLabel:         "Link for your viewers",
      copyLink:          "Copy link",
      copied:            "Copied ✓",
      shareLink:         "Share",
      shareMessage:      (q, url) => `${q}\nAnswer here, no app needed: ${url}`,
      pending:           "New",
      shownTab:          "Shown",
      hiddenTab:         "Hidden",
      show:              "Show",
      hide:              "Hide",
      pickWinner:        "Winner",
      empty:             "No answers yet. Share the link in your live.",
      counts:            (t, p) => `${t} answers · ${p} new`,
      closeRound:        "End round",
      newRound:          "New round",
      roundClosed:       "Round ended.",
      notCreator:        "The Creator Stage is only for approved creators.",
      profileEntry:      "🎤 Creator Stage",
      profileEntrySub:   "Ask your live viewers",
      bigView:           "Stage view",
      listView:          "List",
    },
    worldAnswers: {
      compareTitle:   "How the world answers",
      all:            "All",
      langName:       { de: "German", ar: "Arabic", en: "English" },
    },
    webLinks: {
      joinLoading:  "Looking for the room …",
      joinNotFound: "This room doesn't exist anymore. The game may be over.",
      goHome:       "Go to home",
      getAppTitle:  "EFRED as an app",
      getAppBody:   "Daily cards, companions and notifications are in the app.",
      appStore:     "App Store",
      playStore:    "Google Play",
      dismiss:      "Close",
    },
    party: {
      question:         "What if you had no internet for a month?",
      playWithFriends:  "Play with friends",
      playerCount:      "Choose your game mode",
      roomModes: {
        group: { title: "2-8 Players",  subtitle: "Small group · up to 8 players", badge: "Team Vibes" },
        big:   { title: "Big Party",    subtitle: "Large room · up to 100 players", badge: "Mega Round" },
      },
      moreWaysToPlayTitle: "More ways to play",
      pickCategoryTitle: "Choose a category",
      backToModes:       "Back",
      freePlayTitle:    "Free Play",
      freePlaySubtitle: "Random questions from every category",
      arenaCardSubtitle: (name) => `Questions from ${name}`,
      orJoin:           "or",
      inviteLabel:      "Got an invite?",
      guestNamePlaceholder: "Your nickname",
      codePlaceholder:  "6-char code",
      join:             "Go",
      invalidCodeTitle: "Invalid code",
      invalidCodeMsg:   "Please enter a 6-character code.",
      wrongModeCoupleMsg: "That's a Couple Mode room 💜 — use the \"Together\" section",
      wrongModeUnknownMsg: "That code belongs to a different game mode.",
      roomCodeLabel:    "Room code",
      shareCode:        "Share this code with your friends",
      copyCode:         "📋 Copy code",
      copiedConfirm:    "Copied!",
      shareInvite:      "📤 Share",
      shareMessage:     (code) => `Play with me on EFRED! 🎮 Code: ${code} — join here, no app needed: ${joinUrl(code)}`,
      playersReady:     (n) => `${n} players ready`,
      startGame:        "Start game",
      hostHint:         "Only the host can start the game",
      partyRound:       "Party round",
      skipQuestionBtn:  "⏭️ Skip question",
      placeholder:      "Your answer… (max 80 characters)",
      submit:           "Submit",
      playerLabel:      (n) => `Player ${n}`,
      guestLabel:       "Guest",
      deletedUserLabel: "Deleted user",
      scoreboard:       "🏆 Scoreboard",
      leaveLobby:       "Leave lobby",
      notLoggedInTitle: "Sign in required",
      notLoggedInMsg:   "Sign in to play Party mode.",
      createNotLoggedInMsg: "You must be signed in to create a room.",
      createFailedTitle:    "Couldn't create room",
      createFailedMsg:      "Please try again.",
      nextRoundBtn:     "End round",
      endVotingBtn:     "End voting",
      continueBtn:      "New round",
      gameOverTitle:    "🏁 Game over",
      waitingForHost:   "Waiting for host …",
      tieTitle:         "Tie! 🤝",
      tieMsg:           "Tie — everyone wins!",
      tieXpToast:       "+50 XP each",
      yourResultLabel:  "Your answer",
      roomClosedTitle: "Room closed",
      roomClosedMsg:   "The host ended the game.",
    },
    fanstage: {
      subLabel:        "Question by Sara Talks",
      placeholder:     "Your answer… (max 100 characters)",
      submit:          "Submit",
      pickedLabel:     "Picked by influencer",
      answersToday:    "answers today",
      fanAnswers:      "Fan answers",
      nextQuestion:    "Next question",
      hostLabel:       "Influencer view",
      submitted:       "Your answer was sent!",
      yourAnswer:      "Your answer",
      emptyFeed:       "No answers yet — be the first!",
      hostOnly:        "Visible to influencer only",
      questionCounter: (n) => `Q ${n}`,
      fanLabel:        (n) => `Fan ${n}`,
    },
    starduell: {
      duelLabel: "Live Duel",
      leading:   "Leading",
    },
    profile: {
      confirmTitle:        "Almost there!",
      confirmMsg:          (email) => `Confirm your email — We sent a link to ${email}.`,
      backToLogin:         "Back to Login",
      spamHint:            "No link arrived? Check your spam folder.",
      forgotPasswordLink:  "Forgot password?",
      forgotTitle:         "Forgot Password",
      forgotSubtitle:      "Enter your email — we'll send you a link to reset it.",
      forgotSubmitBtn:     "Send Link",
      forgotSentTitle:     "Email on its way",
      forgotSentMsg:       (email) => `We sent a password reset link to ${email}.`,
      forgotFailedMsg:     "Couldn't send the link. Please try again.",
      logoSubSignup:       "Create your profile and collect XP",
      logoSubLogin:        "Welcome back",
      loginTab:            "Log in",
      signupTab:           "Sign up",
      usernameLabel:       "Username",
      usernamePlaceholder: "your_username",
      bioLabel:            "Bio",
      bioPlaceholder:      "Tell us something about yourself...",
      bioSaveBtn:          "Save",
      bioSaveFailedMsg:    "Couldn't save bio.",
      emailLabel:          "Email",
      emailPlaceholder:    "your@email.com",
      passwordLabel:       "Password",
      submitLogin:         "Log in",
      submitSignup:        "Create profile",
      emailTakenMsg:       "There is already an account with this email. Please log in.",
      usernameTakenMsg:    "This username is already taken. Please choose another one.",
      birthYearLabel:      "Year of birth",
      birthYearPlaceholder: "e.g. 1998",
      birthYearInvalidMsg: "Please enter your year of birth with four digits.",
      tooYoungMsg:         (minAge) => `efred is for ages ${minAge} and up. You can't create an account yet.`,
      legalTextBefore:     "By signing up you agree to our ",
      legalTextTerms:      "Terms of Service",
      legalTextBetween:    " and ",
      legalTextPrivacy:    "Privacy Policy",
      legalTextAfter:      ".",
      xpHint:              (rem, lvl) => `${rem.toLocaleString()} XP until Level ${lvl}`,
      streakSingular:      "Day Streak",
      streakPlural:        "Day Streak",
      answersLabel:        "Answers",
      winsLabel:           "Wins",
      logout:              "Log out",
      totalScore:          "Score",
      historyTitle:        "My Answers",
      historyEmpty:        "No answers yet — play your first round!",
      historyCount:        (n) => `${n} answer${n === 1 ? "" : "s"}`,
      historyAllTitle:     "All my answers",
      wonBadge:            "Won",
      avatarUploadFailedMsg:     "Couldn't upload photo.",
      deleteAccountBtn:          "Delete Account",
      deleteAccountConfirmTitle: "Are you sure?",
      deleteAccountConfirmMsg:   "This will permanently delete your account and all your data.",
      deleteAccountConfirmBtn:   "Delete",
      deleteAccountCancelBtn:    "Cancel",
      deleteAccountFailedMsg:    "Failed to delete account. Please try again.",
      settingsSectionTitle:      "⚙️ Settings",
      sammlungSectionTitle:      "Collection",
    },
    player: {
      levelLabel:    "Level",
      streakSingular:"Day Streak",
      streakPlural:  "Day Streak",
      xpLabel:       "Total XP",
      identityTitle: "Style Identity",
      identityEmpty: "Not enough answers yet for a style profile.",
      historyTitle:  "Public Answers",
      historyEmpty:  "No public answers yet.",
      wonBadge:      "Won",
      notFoundTitle: "Profile not found",
      notFoundMsg:   "This profile doesn't exist or isn't public.",
      followersLabel:"Followers",
      followingLabel:"Following",
      followBtn:     "Follow",
      followingBtn:  "Following ✓",
    },
    profileQuestion: {
      sectionTitle:        "Question of the Day",
      askCta:              "Ask today's question",
      emptyTitle:          "Ask your community today",
      composerPlaceholder: "Your question… (max 150 characters)",
      answerPlaceholder:   "Your answer… (max 150 characters)",
      publishBtn:          "Publish",
      statusActive:        "Today's Question",
      statusClosed:        "Closed",
      closedMsg:           "This question is closed — no new answers can be submitted.",
      noAnswersYet:        "No answers yet.",
      publishFailedMsg:    "Couldn't publish the question.",
      answerFailedMsg:     "Couldn't save the answer.",
      newQuestionBtn:      "+ Ask a new question",
      todayTitle:          "Your question today",
      todayEmpty:          "Ask your community a question",
      lastQuestionTitle:   "Your last question",
      nextQuestionHint:    "Next question possible after 00:00 UTC",
    },
    resetPassword: {
      title:                    "Set a New Password",
      subtitle:                 "Choose a new password for your account.",
      newPasswordLabel:         "New password",
      newPasswordPlaceholder:   "••••••••",
      confirmPasswordLabel:     "Confirm password",
      confirmPasswordPlaceholder: "••••••••",
      submitBtn:                "Save Password",
      successMsg:               "Your password has been changed.",
      failedMsg:                "Couldn't change password. Please try again.",
      mismatchMsg:               "Passwords don't match.",
      tooShortMsg:               "Password must be at least 6 characters.",
      invalidLinkTitle:          "Invalid link",
      invalidLinkMsg:            "This link is invalid or expired. Request a new one.",
    },
    feed: {
      tableTitle:  "🌍 The world's table",
      backToToday: "Back to Today",
      forYouTab:   "For You",
      followingTab:"Following",
      emptyForYouTitle: "Nothing here yet",
      emptyForYou: "Nothing for you yet. Check back soon!",
      guestTitle:     "Your feed is waiting",
      guestMsg:       "Create an account to see and follow other players' answers.",
      noFollowsTitle: "You're not following anyone yet",
      noFollowsMsg:   "Follow other players to see their answers here.",
      discoverCta:    "Discover people",
      tryForYouCta:   "Try For You",
      errorTitle:     "Couldn't load feed",
      errorMsg:       "Something went wrong. Please try again.",
      retryCta:       "Retry",
      dailyQuestionCta: "You still have a card in your hand",
    },
    companion: {
      eggHint:     "Still forming — reactions shape it",
      mysteryHint: "Companion still forming.",
      stageLine:   (name, stage) => `${name} · Stage ${stage}`,
      answerToast: (name) => `Answer's out! When others react to it, ${name} grows.`,
      fedBy:       (emoji, name) => `Every ${emoji} reaction to your answers makes ${name} grow.`,
      showcaseBtn:   "My Companions",
      showcaseTitle: "Companion Collection",
      tileLabel:     "Companions",
      answersCount:  (n) => `${n} answer${n === 1 ? "" : "s"}`,
      locked:        "Locked",
      progressLabel: (count, threshold, nextStage) => `${count}/${threshold} reactions to stage ${nextStage}`,
      maxStageLabel: "Max stage reached",
      loadingProgress: "Loading progress …",
      growthHint:   "Your companion grows through other people's reactions to your answers.",
      currentBadge: "Current companion",
      evolvedNewCompanion:  (name) => `Your companion has changed: now ${name}!`,
      stillFormingTitle: "Still forming",
      stillFormingToast: "Answer's out! Your companion is still forming — how people react to you shapes it.",
      voice: {
        anka:    { greet: "Be bold – say what you really think! 🔥", urgent: "Now or never! 🔥" },
        dschinn: { greet: "Hehe, make it funny – I'm counting on you! ⚡", urgent: "Quick, quick – time's going up in smoke! ⚡" },
        saqr:    { greet: "Honesty first. What do you really think? ❄️", urgent: "Clear head – write it now! ❄️" },
        layla:   { greet: "I'm listening. How does this make you feel? 🦋", urgent: "Deep breath – you've got this! 🦋" },
        fanak:   { greet: "Go on… say it a little cheekier. 😈", urgent: "Tick tock… I've got a wicked idea! 😈" },
        egg:     { greet: "Psst … I'm still in my shell. What's your take? 🥚", urgent: "Hurry, I want to know! 🥚" },
      },
      newBadge: "New",
    },
    socialPayoff: {
      liveTitle:        "Your answer is live 🌍",
      body:             "Everyone answering this question can see your answer and react to it now.",
      reactionLegend:   "Every reaction shapes your companion.",
      seeAnswerCta:     "See your answer",
      exploreFeedCta:   "React to others",
    },
    partyHandoff: {
      title:        "See what your friends think tomorrow.",
      body:         "A new question is waiting every day — answer it and find out how other people see you.",
      dailyCta:     "Go to today's question",
      connectTitle: "Stay connected",
    },
    partyFlow: {
      waitingTitle:       "Still waiting for",
      allDone:            "Everyone's done ✓ — moving on",
      awayLabel:          "away",
      doneCount:          (done, total) => `${done}/${total} done`,
      hostMoveOnBtn:      "Don't wait — move on",
      relaxedBadge:       "😌 Relaxed · no timer",
      autoNextIn:         (s) => `⏭ Next round in ${s}s`,
      autoEndIn:          (s) => `🏁 Final scores in ${s}s`,
      autoNextNow:        "Next now",
      timerOff:           "😌 No time pressure",
      timerOn:            (s) => `⏱ Timed · ${s}s`,
      timerHostHint:      "Tap to switch",
      timerInfo:          (s) => (s ? `⏱ ${s} seconds per answer` : "😌 No time pressure — everyone at their own pace"),
      timerUnavailable:   "Timed rounds arrive with the next server update. You're playing relaxed.",
      timeUpMoveOn:       "Time's up — moving on",
      retryBtn:           "Try again",
      hostGoneTitle:      "The host is gone",
      hostGoneMsg:        (name) => `${name} hasn't been here for a while. Take over so the game can go on.`,
      claimHostBtn:       "👑 Take over as host",
      claimHostDone:      "You're running the game now 👑",
      claimHostTooEarly:  "The host is still here after all.",
      claimHostFailed:    "That didn't work — try again in a moment.",
      resumeTitle:        "🃏 Back to the game",
      resumeSub:          (mode, code) => `${mode} · Code ${code}`,
      resumeBtn:          "Keep playing",
      resumeDismiss:      "No thanks",
      resumeGone:         "That game is already over.",
      errors: {
        rateLimited:      "Busy night! Too many rooms in a short time — wait a moment and try again.",
        accountRequired:  "This mode needs an account — sign in and you're good to go.",
        notFound:         "That room doesn't exist (anymore). Check the code or ask for a new one.",
        full:             "That room is already full.",
        modeMismatch:     "That code belongs to a different game.",
        alreadyStarted:   "The game is already running.",
        minPlayers:       (n) => (n ? `You need at least ${n} players.` : "You need more players."),
        network:          "No connection — check your internet and try again.",
      },
      hub: {
        title:            "Pick your game",
        howMany:          "How many are you?",
        countAll:         "All",
        countMany:        "Lots",
        fitsBadge:        "fits",
        notYet:           (min) => `from ${min}`,
        relaxedNote:      "Every game is relaxed — no time pressure. Turn the timer on in the lobby if you like.",
        modes: {
          crew:      { title: "Crew",                pitch: "Everyone answers, you crown the best one.",         players: "2–8" },
          whosaidit: { title: "Who Said It?",        pitch: "Anonymous answers — guess who wrote what.",          players: "3–8" },
          impostor:  { title: "The Impostor",        pitch: "One of you got a different question. Find them!",   players: "3–8" },
          guessme:   { title: "Guess My Answer",     pitch: "One answers, everyone else guesses what.",           players: "2–8" },
          couple:    { title: "Just the Two of Us",  pitch: "How well do you really know each other?",            players: "2" },
          big:       { title: "Big Party",           pitch: "For big crowds — up to 100 people.",                 players: "up to 100" },
        },
      },
    },
    today5: {
      laneWorld: "World today",
      laneSport: "Sport & Stars",
      laneAi: "AI & Future",
      opinion: "Your take",
      story: "Your story",
      topics: {
        world: "World affairs", politics: "Politics", war_peace: "War & peace", economy: "Economy",
        climate: "Climate", society: "Society", health: "Health", sport: "Sport", stars: "Stars",
        culture: "Culture", internet: "Internet", ai: "AI", tech: "Tech", future: "Future", story: "Story",
      },
      currentBadge: "In the news",
      contextToggle: "ⓘ What's this about?",
      contextHide: "Show less",
      sourceLabel: (name) => `Source: ${name} ↗`,
      pickSideHint: "Pick your side first – then tell us why.",
      pickSideDone: "And why? Write it on the card.",
      choiceChipA11y: (label) => `Choose answer: ${label}`,
      whyPlaceholder: "Why? Your honest take…",
      storyPlaceholder: (max) => `Tell us… (up to ${max} characters)`,
      splitTitle: "How the world sees it",
      splitVotes: (n) => (n === 1 ? "1 vote" : `${n} votes`),
      splitYou: "you",
      splitEmpty: "You're one of the first votes – check back later.",
      otherSideTitle: "The other side",
      otherSideHint: "Sees it differently. Reply with respect – ask, don't fight.",
    },
    adminFive: {
      slotName: (slot) => ["", "🌍 World today", "⚽ Sport & Stars", "🤖 AI & Future", "🔥 Your take", "📖 Your story"][slot] ?? `Question ${slot}`,
      modeTitle: "Cards per day",
      modeHint: "Only switch to 5 once every test device has the app update – older builds would show \"Today's questions are coming soon\".",
      modeThree: "3 cards",
      modeFive: "5 cards",
      modeConfirmTitle: (n) => `Switch to ${n} cards?`,
      modeConfirmMsgFive: "Today's questions stay and move to slots 3–5. World today and Sport & Stars are filled right away.",
      modeConfirmMsgThree: "World today and Sport & Stars disappear for today; the other three questions stay.",
      modeChanged: (n) => `From now on ${n} cards a day.`,
      modeFailed: "Switching failed. Has daily_five.sql been run?",
      draftsTitle: "🌍 AI suggestions from the news",
      draftsIntro: "Every evening the AI drafts questions for tomorrow from real headlines. Only what you approve goes into the Today rotation.",
      draftsCount: (n) => `${n} open`,
      draftsEmpty: "No open suggestions.",
      fetchBtn: "🪄 Get suggestions",
      fetching: "The AI is reading the headlines… (about a minute)",
      fetchResult: (n) => (n === 1 ? "1 new suggestion." : `${n} new suggestions.`),
      fetchCooldown: "Just fetched – try again in a few minutes.",
      fetchNoHeadlines: "No fresh headlines right now.",
      fetchNoKey: "The AI key is missing (function secret CLAUDE_API_KEY).",
      fetchFailed: "Couldn't get suggestions.",
      fetchDailyCap: "Daily limit reached – there are enough suggestions for today.",
      fetchForceBtn: "Fetch anyway",
      approveBtn: "✅ Approve",
      rejectBtn: "✕ Reject",
      editBtn: "✏️ Edit",
      saveApproveBtn: "Save & approve",
      cancelBtn: "Cancel",
      approved: (date) => `Approved – in the rotation from ${date}.`,
      rejected: "Rejected.",
      reviewFailed: "That didn't work.",
      sensitivity: { low: "Low risk", medium: "Medium", high: "Sensitive – read carefully" },
      window: (from, until) => `Window: ${from} – ${until}`,
      headline: "Headline",
      context: "What it's about",
      options: "Answers",
      noOptions: "Open question (no answers)",
      why: "Why today",
      startToday: "Allow from today",
      createTitle: "✍️ Your own current question",
      createHint: "For news you've seen yourself. Valid for three days from today.",
      fieldTopic: "Topic",
      fieldQuestion: (lang) => `Question (${lang})`,
      fieldContext: (lang) => `What it's about (${lang}, optional)`,
      fieldSource: "Source (name, optional)",
      fieldSourceUrl: "Link (https://…, optional)",
      fieldOptions: "Answers: one per line, e.g. \"👍 Ja | إي | Yes\" – empty = open question",
      createBtn: "Create",
      created: "Created – it's in the rotation.",
      createFailed: "Couldn't create it. All three languages filled in?",
      optionsInvalid: "Answers: 2–4 lines like \"emoji German | Arabic | English\".",
      urlInvalid: "The link has to start with https://",
      notInstalled: "Not set up yet – supabase/sql/daily_five.sql hasn't been run.",
      loadFailed: "Couldn't load.",
    },
    character: {
      title: "Your character",
      privateNote: "🔒 Only you can see this page.",
      cardTeaser: "What your answers say about you.",
      open: "Open",
      numbersTitle: "In numbers",
      statAnswers: "answers",
      statDays: "days played",
      statStories: "stories",
      statAvgLength: "characters per answer",
      statReactions: "reactions received",
      statStreak: "day streak",
      majorityTitle: "With the majority",
      majorityLabel: (pct) => `${pct}% of your picks`,
      majorityKinds: {
        team: "Team player – you often pick what most people pick.",
        own: "Your own mind – sometimes with the majority, sometimes not.",
        rebel: "Free thinker – you often pick differently from everyone.",
      },
      majorityTooFew: "Not enough votes yet – play a few opinion cards.",
      topicsTitle: "Your topics",
      favTypesTitle: "Favourites",
      loadFailed: "Couldn't load.",
      notAvailable: "Not available yet.",
    },
    twin: {
      title: "Your AI twin",
      intro: "Your answers become a portrait of how you think – and a twin that answers questions the way you would. Just for you.",
      activateBtn: "Activate AI twin",
      consentTitle: "Before we start",
      consentPoints: [
        "Your answers outside Party go to Anthropic (Claude, USA) – without your username and without your email. They become your portrait, your twin's answers and its guesses.",
        "We store the portrait, chat and guesses at EFRED. Only you can see them.",
        "Answers about politics, war & peace and health stay out – unless you allow it below.",
        "You can switch it off any time. Then we delete the portrait, chat and guesses right away.",
        "The AI can be wrong. Your twin is a game – not advice and not a real person.",
      ],
      sensitiveToggle: "Also use my answers about politics, war & peace and health",
      privacyLink: "Privacy policy",
      agreeBtn: "I agree",
      cancelBtn: "Cancel",
      consentFailed: "That didn't work. Try again in a moment.",
      buildBtn: "Create my portrait",
      rebuildBtn: "Update",
      building: "Your twin is reading your answers … (about 30 seconds)",
      needMore: (have, need) => `${need - have} more ${need - have === 1 ? "answer" : "answers"} until your portrait (${have}/${need}).`,
      portraitTitle: "How you tick",
      portraitMeta: (answers, date) => `from ${answers} answers · as of ${date}`,
      confidence: { low: "First sketch", medium: "Good picture", high: "Quite accurate" },
      traitsTitle: "Your sides",
      traits: {
        head_heart: ["Head", "Heart"],
        careful_bold: ["Careful", "Bold"],
        tradition_new: ["Proven", "New"],
        me_we: ["Me", "Us"],
        serious_playful: ["Serious", "Playful"],
        calm_fiery: ["Calm", "Fiery"],
      },
      valuesTitle: "What matters to you",
      styleTitle: "How you answer",
      knowsTitle: "What the AI knows about you",
      knowsHint: "This is how your twin describes itself – in English, which the AI reads best.",
      accuracy: (hits, guesses) => `Your twin was right ${hits} out of ${guesses} times.`,
      chatTitle: "Ask your twin",
      chatHint: "It answers the way you (probably) would.",
      chatPlaceholder: "Ask something …",
      send: "Send",
      thinking: "thinking …",
      suggestions: ["What would you do this weekend?", "What do you think about AI in everyday life?", "What annoys you?"],
      clearChat: "Clear chat",
      clearChatConfirm: "Delete the whole chat with your twin?",
      you: "You",
      twinName: "Twin",
      settingsTitle: "Settings",
      turnOff: "Turn off AI twin & delete everything",
      turnOffConfirmTitle: "Really turn it off?",
      turnOffConfirmMsg: "The portrait, chat and guesses are deleted right away. You can activate the twin again later.",
      turnOffBtn: "Turn off",
      errors: {
        rate_limited: "That's enough for today – more tomorrow.",
        model_failed: "Your twin can't think right now. Try again in a moment.",
        unavailable: "The AI twin isn't available right now.",
        not_enough: "Not enough answers yet.",
        failed: "That didn't work.",
        offline: "No connection.",
      },
      guessLoading: "🤖 Your twin is guessing …",
      guessLine: (label) => `Your twin would have picked "${label}".`,
      guessHit: "✅ Spot on – it knows you.",
      guessMiss: "❌ Missed – you surprised it.",
      cardTwinOn: "🤖 AI twin active",
      cardTwinNew: "🤖 New: your AI twin",
      paused: "The AI twin is paused right now. Your portrait stays until you delete it.",
    },
    adminTwin: {
      title: "🤖 AI twin",
      hint: "Only switch to \"Everyone\" once the privacy policy names Anthropic for the twin (docs/legal/AI_CHARACTER_PRIVACY.md). \"Admins only\" for testing.",
      modes: { off: "Off", admins: "Admins only", all: "Everyone" },
      overview: (consents, personas, messages7d) => `${consents} consents · ${personas} portraits · ${messages7d} questions (7 days)`,
      accuracy: (hits, guesses) => `Twins' hit rate: ${hits}/${guesses}`,
      changed: (mode) => `AI twin: ${mode}`,
      failed: "Couldn't switch. Has ai_character.sql been run?",
      confirmAllTitle: "Turn on for everyone?",
      confirmAllMsg: "Only if the privacy policy is already updated – otherwise start with \"Admins only\".",
      confirmBtn: "Turn on",
      cancelBtn: "Cancel",
    },
    share: {
      shareBtn:     "Share",
      dialogTitle:  "Share answer",
      shareFailed:  "Sharing failed. Please try again.",
      wonBadge:     "Won!",
      winningAnswerLabel: "Winning answer",
      levelBadge:   (level) => `Level ${level}`,
      hookLine:     "What would you have answered? 👀 efred.app",
      linkHint:     "Open in efred:",
      shareAllBtn:         "Share all",
      shareAllDialogTitle: "Share all answers",
      shareAllSubhead:     "My answers today",
    },
    tutorial: {
      skipBtn: "Skip",
      nextBtn: "Next",
      doneBtn: "Let's go! 🚀",
      slideTitles: [
        "Daily Questions",
        "Feed",
        "Your Companion",
        "Party Modes",
        "Your Profile Question",
      ],
      slideBodies: [
        "Every day brings new questions. Just read and answer — that's it.",
        "See what other people answered, in your Feed.",
        "Your companion grows with you — shaped by the reactions of others.",
        "Play with friends: Crew, Couples, The Impostor, Who Said It? and more.",
        "Post your own question on your profile — others answer you directly.",
      ],
    },
    notifications: {
      prePromptMsg:        "🌍 Want to know when someone reacts to your answer — and when a new question is waiting?",
      prePromptYes:        "Yes, remind me",
      prePromptLater:      "Later",
      dailyReminderBody:   "🌍 The world is thinking about something new today...",
      streakGuardBody:     (days) => `🔥 Your ${days}-day streak ends tonight. One card keeps it alive.`,
      timeCapsuleReadyBody: "📬 A message from you is waiting!",
      settingsLabel:       "Daily Reminder",
      settingsHint:        "Reminds you at 7 PM if you haven't answered today's questions yet.",
      permissionDeniedMsg: "Notifications are disabled. Enable them in your system settings.",
      engagementSettingsLabel: "Comment & Reaction Notifications",
      engagementSettingsHint:  "We'll notify you when someone comments on or reacts to your answers.",
    },
    notificationCenter: {
      title:           "Notifications",
      emptyMsg:        "No notifications yet.",
      followText:      (name) => `${name} is now following you`,
      commentText:     (name) => `${name} commented on your answer`,
      reactionText:    (name) => `${name} reacted to your answer`,
      commentReactionText:       (name) => `${name} reacted to your comment`,
      profileQuestionAnswerText: (name) => `${name} answered your question`,
      evolutionText:   "Your companion has evolved!",
      answerRemovedText:  "Your answer was removed.",
      commentRemovedText: "Your comment was removed.",
      profileQuestionPublishedText: (name) => `${name} posted a new question`,
      allTab:          "All",
      forYouTab:       "For you",
      forYouEmpty:     "None of your friends has played today yet. Check back later.",
      forYouNoFollows: "Follow friends – then you'll see their answers to today's cards here.",
      forYouFindFriends: "Find friends",
      justNowLabel:    "Just now",
      minutesAgoLabel: (n) => `${n}m ago`,
      hoursAgoLabel:   (n) => `${n}h ago`,
      daysAgoLabel:    (n) => `${n}d ago`,
      loadFailedMsg:   "Couldn't load notifications.",
    },
    answerDetail: {
      notFoundMsg: "This answer no longer exists.",
    },
    questionDetail: {
      emptyMsg: "No answers to this question yet.",
    },
    sound: {
      settingsLabel: "Sound Effects",
      settingsHint:  "Short sounds for answers, votes, wins, and level ups.",
    },
    settings: {
      screenTitle:        "Settings",
      languageLabel:      "Language",
      legalSectionTitle:  "Legal",
      privacyPolicyLabel: "Privacy Policy",
      termsOfServiceLabel: "Terms of Service",
    },
    ranks: {
      titles: ["Newcomer", "Thinker", "Visionary", "Master", "Legend"],
    },
    leaderboard: {
      entryPoint:    "🏆 Leaderboard",
      title:         "Leaderboard",
      totalHeader:   "Overall",
      totalXpLabel:  "Total XP",
      emptyMsg:      "Follow friends to compare yourselves!",
      loadFailed:    "Couldn't load the leaderboard.",
      globalTab:     "🌍 Global",
      friendsTab:    "👥 Friends",
      myRankLabel:   (rank) => `Your rank: #${rank}`,
      tileLabel:     "Leaderboard",
    },
    answerOfTheDay: {
      title:    "🏆 Answer of the Day",
      subtitle: "Yesterday's most-voted answer",
    },
    commentOfTheDay: {
      title: "Comment of the Day",
    },
    weeklyArchive: {
      sectionTitle:   "Last Week",
      statsLine:      (a, q) => `${a} answer${a === 1 ? "" : "s"} · ${q} question${q === 1 ? "" : "s"}`,
      openPill:       (n) => `${n} open`,
      weekdayAbbr:    ["SU", "MO", "TU", "WE", "TH", "FR", "SA"],
      topAnswerLabel: (n) => `🏆 Top answer · ${n} vote${n === 1 ? "" : "s"}`,
      answeredBadge:  "✓ answered",
      footerStats:    (a, c) => `👥 ${a} answer${a === 1 ? "" : "s"} · ${c} comment${c === 1 ? "" : "s"}`,
      viewAllCta:     "View all →",
      waitingLabel:   (n) => `👥 ${n} answer${n === 1 ? "" : "s"} waiting for you`,
      catchUpCta:     "Catch up now",
      emptyMsg:       "No archive available yet.",
      modalTitle:     "Catch up on a missed question",
      xpHint:         (n) => `+${n} XP (catch-up bonus)`,
      submitFailedMsg: "Failed to send. Please try again.",
    },
    search: {
      placeholder: "Search by username…",
      prompt:      "Search for other players",
      noResults:   "No players found",
    },
    followList: {
      followersTitle: "Followers",
      followingTitle: "Following",
      followersEmpty: "No followers yet.",
      followingEmpty: "Not following anyone yet.",
    },
    couple: {
      cardTitle:            "💜 Together",
      cardSubtitle:         "Questions for you both",
      badgeLabel:           "Just you two",
      newModeCardTitle:     "💫 First Chapter",
      newModeLabel:         "First Chapter",
      newModeCardSubtitle:  "Light questions to get to know each other",
      newModeBadgeLabel:    "Just fell in love",
      deepModeCardTitle:    "🔥 Deep Connection",
      deepModeLabel:        "Deep Connection",
      deepModeCardSubtitle: "Honest questions for couples with history",
      deepModeBadgeLabel:   "Together for years",
      entryTitle:           "Together",
      entrySub:             "For couples · 2 players",
      nextLevelHint:        "Next level…",
      levelPathCaption:     (count) => `${count} levels · discovered one at a time`,
      createRoom:           "Create room",
      youBecomeHost:        "Share the code with your partner",
      orJoin:               "or join",
      guestNamePlaceholder: "Your name",
      codePlaceholder:      "CODE",
      join:                 "Join",
      invalidCodeTitle:     "Invalid code",
      invalidCodeMsg:       "Check the code and try again.",
      wrongModeNotCoupleMsg: "That's not a Couple Mode room",
      notLoggedInTitle:     "Not signed in",
      notLoggedInMsg:       "This mode requires an account — sign in to play.",
      createFailedTitle:    "Error",
      createFailedMsg:      "Couldn't create the room.",
      roomCodeLabel:        "Your code",
      shareCode:            "Share this code with your partner",
      copyCode:             "📋 Copy code",
      copiedConfirm:        "Copied!",
      shareInvite:          "📤 Share",
      shareMessage:         (code) => `Let's play EFRED together 💜 Code: ${code} — ${joinUrl(code)}`,
      waitingForPartner:    "Waiting for your partner…",
      levelNames:           ["First Glance", "Butterflies", "Sparks", "Longing", "Real Talk", "Arrived", "Unguarded", "Soul Bond"],
      levelUpTitle:    (i) => ([
        "Level 1: Icebreaker I 💜", "Level 2: Icebreaker II 💜",
        "Level 3: Flirt I 🔥", "Level 4: Flirt II 🔥",
        "Level 5: Closer I 💫", "Level 6: Closer II 💫",
        "Level 7: Deep I 🌙", "Level 8: Deep II 🌙",
      ] as const)[i],
      levelUpSubtitle: (i) => ([
        "Getting to know each other…", "still breaking the ice…",
        "it's getting more personal…", "it's getting even more personal…",
        "it's getting more honest…", "it's getting even more honest…",
        "it's getting deep and intimate…", "it's getting even deeper…",
      ] as const)[i],
      levelUpContinue:      "Continue",
      roundLabel:      (n, total) => `Question ${n} of ${total}`,
      placeholder:          "Your answer…",
      submit:               "Answer",
      waitingForYou:        "Your partner is waiting for your answer…",
      bothAnswered:         "You both answered! 💜",
      yourAnswer:           "Your answer",
      partnerAnswer:        "Partner's answer",
      agreeButton:          "❤️ We agree",
      disagreeButton:       "💔 We see it differently",
      waitingForPartnerChoice: "Waiting for your partner…",
      matchedToast:         "You agree! +5 XP 💜",
      nextQuestion:         "Continue",
      compatTitleNew:       "How alike are you?",
      compatTitleDeep:      "How well do you know each other?",
      compatLabelNew: (p) =>
        p >= 80 ? "You think remarkably alike 🌟" :
        p >= 60 ? "You have a lot in common 😊" :
        p >= 40 ? "Interesting differences 🤔" :
        p >= 20 ? "Very different — exciting! ⚡" :
        "Opposites attract 💫",
      compatLabelDeep: (p) =>
        p >= 80 ? "Soulmates 💫" :
        p >= 60 ? "Deep connection 🔥" :
        p >= 40 ? "Good team 🤝" :
        p >= 20 ? "Still growing together 🌱" :
        "Still so much to discover 🗺️",
      questionsAgreedLabel: (agreed, total) => `${agreed} of ${total} questions agreed on`,
      shareCompatButton:    "📤 Share",
      leaveLobby:           "Leave",
    },
    whosaidit: {
      cardTitle:            "🕵️ Who said it?",
      cardSubtitle:         "Guess who wrote each answer",
      badgeLabel:           "3–8 players",
      entryTitle:           "Who said it?",
      entrySub:             "Anonymous answers · guess the authors",
      pickCategoryTitle:    "Pick a category",
      freePlayTitle:        "Free Play",
      freePlaySubtitle:     "Random questions from every category",
      arenaCardSubtitle:    (name) => `Questions from ${name}`,
      createRoom:           "Create room",
      youBecomeHost:        "You'll be the host",
      orJoin:               "or",
      codePlaceholder:      "6-digit code",
      join:                 "Go",
      invalidCodeTitle:     "Invalid code",
      invalidCodeMsg:       "Please enter a 6-digit code.",
      wrongModeMsg:         "That's not a \"Who said it?\" room.",
      notLoggedInTitle:     "Sign-in required",
      notLoggedInMsg:       "This mode requires an account — sign in to play.",
      createFailedTitle:    "Couldn't create the room",
      createFailedMsg:      "Please try again.",
      roomCodeLabel:        "Room code",
      shareCode:            "Share this code with your friends",
      copyCode:             "📋 Copy code",
      copiedConfirm:        "Copied!",
      shareInvite:          "📤 Share",
      shareMessage:         (code) => `Play "Who said it?" with me on EFRED! 🕵️ Code: ${code} — join here, no app needed: ${joinUrl(code)}`,
      playersReady:         (n) => `${n} players ready`,
      startGame:            "Start game",
      hostHint:             "Only the host can start the game",
      minPlayersHint:       (current) => `Need at least 3 players (currently ${current})`,
      leaveLobby:           "Leave lobby",
      roundLabel:           (n, total) => `Round ${n} of ${total}`,
      placeholder:          "Your answer… (max. 80 characters)",
      submit:               "Submit answer",
      waitingForOthers:     "Waiting for other players …",
      startGuessingBtn:     "🔍 Start guessing phase",
      guessingTitle:        "Who said it?",
      yourAnswerLabel:      "Your answer",
      progressLabel:        (assigned, total) => `${assigned} of ${total} assigned`,
      submitGuessesBtn:     "Submit guesses",
      guessesSubmittedWaiting: "Waiting for everyone to guess …",
      closeGuessingBtn:     "🏆 Start reveal",
      revealTitle:          "Reveal",
      realAuthorLabel:      (name) => `✍️ ${name}`,
      correctBadge:         "✓ correct",
      wrongBadge:           "✗ wrong",
      noOneGuessed:         "Nobody guessed",
      roundScoreLabel:      (correct, fooled, xp) => `${correct} correct · fooled ${fooled}× · +${xp} XP`,
      scoreboardTitle:      "🏆 Scoreboard",
      continueBtn:          "New round",
      gameOverTitle:        "🏁 Game over",
      waitingForHost:       "Waiting for the host …",
    },
    impostor: {
      cardTitle:            "🎭 The Impostor",
      cardSubtitle:         "One player gets a different question — find them",
      badgeLabel:           "3–8 players",
      entryTitle:           "The Impostor",
      entrySub:             "One of you will get a slightly different question",
      pickCategoryTitle:    "Pick a category",
      freePlayTitle:        "Free Play",
      freePlaySubtitle:     "Random question pairs from every category",
      arenaCardSubtitle:    (name) => `Question pairs from ${name}`,
      orJoin:               "or",
      codePlaceholder:      "6-digit code",
      join:                 "Go",
      invalidCodeTitle:     "Invalid code",
      invalidCodeMsg:       "Please enter a 6-digit code.",
      wrongModeMsg:         "That's not a \"The Impostor\" room.",
      notLoggedInTitle:     "Sign-in required",
      notLoggedInMsg:       "This mode requires an account — sign in to play.",
      createFailedTitle:    "Couldn't create the room",
      createFailedMsg:      "Please try again.",
      roomCodeLabel:        "Room code",
      shareCode:            "Share this code with your friends",
      copyCode:             "📋 Copy code",
      copiedConfirm:        "Copied!",
      shareInvite:          "📤 Share",
      shareMessage:         (code) => `Play "The Impostor" with me on EFRED! 🎭 Code: ${code} — join here, no app needed: ${joinUrl(code)}`,
      playersReady:         (n) => `${n} players ready`,
      startGame:            "Start game",
      hostHint:             "Only the host can start the game",
      minPlayersHint:       (current) => `Need at least 3 players (currently ${current})`,
      leaveLobby:           "Leave lobby",
      roundLabel:           (n, total) => `Round ${n} of ${total}`,
      placeholder:          "Your answer… (max. 80 characters)",
      submit:               "Submit answer",
      waitingForOthers:     "Waiting for other players …",
      startAccusingBtn:     "🔍 Start voting",
      accusingTitle:        "Who got a different question?",
      accusingSub:          "Read every answer — one person answered a slightly different question",
      yourAnswerLabel:      "Your answer",
      voteConfirmedLabel:   (name) => `You suspect ${name}`,
      voteSubmittedWaiting: "Waiting for everyone to vote …",
      closeAccusingBtn:     "🏆 Start reveal",
      revealTitle:          "Reveal",
      variantALabel:        "The group's question",
      variantBLabel:        "The impostor's question",
      impostorRevealLabel:  (name) => `🎭 ${name} was the impostor`,
      survivedLabel:        "Survived undetected! +15 XP",
      caughtLabel:          "Caught!",
      unknownOutcomeLabel:  "Outcome unknown — account deleted",
      correctVoteBadge:     "✓ correctly suspected",
      wrongVoteBadge:       "✗ wrongly suspected",
      votedForLabel:        (suspect) => `suspected ${suspect}`,
      didNotVoteLabel:      "didn't vote",
      roundScoreLabel:      (xp) => `+${xp} XP`,
      scoreboardTitle:      "🏆 Scoreboard",
      continueBtn:          "New round",
      gameOverTitle:        "🏁 Game over",
      waitingForHost:       "Waiting for the host …",
    },
    guessme: {
      cardTitle:                    "🔮 Guess My Answer",
      cardSubtitle:                  "How well do you know me? Guess what I wrote",
      badgeLabel:                    "2–8 players",
      entryTitle:                    "Guess My Answer",
      entrySub:                      "One player answers, everyone else guesses what",
      pickCategoryTitle:             "Pick a category",
      freePlayTitle:                  "Free Play",
      freePlaySubtitle:               "Random questions from every category",
      arenaCardSubtitle:              (name) => `Questions from ${name}`,
      orJoin:                         "or",
      codePlaceholder:                "6-digit code",
      join:                           "Go",
      invalidCodeTitle:               "Invalid code",
      invalidCodeMsg:                 "Please enter a 6-digit code.",
      wrongModeMsg:                   "That's not a \"Guess My Answer\" room.",
      notLoggedInTitle:               "Sign-in required",
      notLoggedInMsg:                 "This mode requires an account — sign in to play.",
      createFailedTitle:              "Couldn't create the room",
      createFailedMsg:                "Please try again.",
      roomCodeLabel:                  "Room code",
      shareCode:                      "Share this code with your friends",
      copyCode:                       "📋 Copy code",
      copiedConfirm:                  "Copied!",
      shareInvite:                    "📤 Share",
      shareMessage:                   (code) => `Play "Guess My Answer" with me on EFRED! 🔮 Code: ${code} — join here, no app needed: ${joinUrl(code)}`,
      playersReady:                   (n) => `${n} players ready`,
      startGame:                      "Start game",
      hostHint:                       "Only the host can start the game",
      minPlayersHint:                 (current) => `Need at least 2 players (currently ${current})`,
      leaveLobby:                     "Leave lobby",
      roundLabel:                     (n, total) => `Round ${n} of ${total}`,
      placeholder:                    "Your answer… (max. 80 characters)",
      submit:                         "Submit answer",
      waitingForTargetLabel:          (name) => `${name} is writing …`,
      yourTurnLabel:                  "Your turn! Everyone else will try to guess what you write",
      predictTitle:                   "What do you think they wrote?",
      predictSub:                     (name) => `Try to guess what ${name} answered`,
      predictPlaceholder:             "Your guess… (max. 80 characters)",
      submitPredictionBtn:            "Submit guess",
      predictionSubmittedWaiting:     "Waiting for other players …",
      waitingForPredictions:          "Waiting for everyone's guesses …",
      startJudgingBtn:                "🔍 Start judging",
      judgingTitle:                   "Who got it right?",
      judgingSub:                     "Tap each guess to mark it hit or miss",
      yourAnswerLabel:                "Your answer",
      hitLabel:                       "Hit",
      missLabel:                      "Miss",
      judgingDoneBtn:                 "Done",
      waitingForJudging:              "The target is judging the guesses …",
      forceSkipBtn:                   "Skip round",
      forceSkipWarning:               "Nobody scores for this round.",
      forceCloseBtn:                  "End round",
      forceCloseWarning:              "Unanswered entries count as wrong.",
      revealTitle:                    "Reveal",
      realAnswerLabel:                "The real answer",
      correctBadge:                   "✓ guessed right",
      wrongBadge:                     "✗ guessed wrong",
      predictorXpLabel:               (xp) => `+${xp} XP`,
      targetXpLabel:                  (xp) => `+${xp} XP`,
      scoreboardTitle:                "🏆 Scoreboard",
      continueBtn:                    "New round",
      gameOverTitle:                  "🏁 Game over",
      waitingForHost:                 "Waiting for the host …",
    },
    admin: {
      title:                       "Admin",
      statsTab:                    "📊 Overview",
      questionsTab:                "All Questions",
      usersTab:                    "User Search",
      selfTab:                     "My Answers",
      reportsTab:                  "Reports",
      statsSectionTitle:           "Overview",
      refreshBtn:                  "Refresh",
      statsLoadFailedMsg:          "Couldn't load stats.",
      statTotalUsers:              "Registered users",
      statNewUsers24h:             "New (24h)",
      statNewUsers7d:              "New (7d)",
      statActiveUsers24h:          "Active (24h)",
      statAnswersToday:            "Answers today",
      statAnswersTodayBreakdown:   (daily, party) => `${daily} daily · ${party} party`,
      statActiveRooms:             "Active rooms",
      statActiveRoomsPlayers:      (n) => `${n} players`,
      signupsTitle:                "🆕 New Signups",
      signupsEmpty:                "No signups yet.",
      signupsLoadFailedMsg:        "Couldn't load signups.",
      signupAnsweredBadge:         "Has answered",
      signupNotAnsweredBadge:      "No answer yet",
      pushLogSectionTitle:              "📡 Push Registration",
      pushLogEmpty:                     "No registration attempts yet.",
      pushLogOutcomeGrantedTokenSaved:  "Token saved",
      pushLogOutcomePermissionDenied:   "Permission denied",
      pushLogOutcomePermissionDismissed:"Dialog dismissed",
      pushLogOutcomeTokenCallThrew:     "Token fetch failed",
      pushLogOutcomeDbWriteFailed:      "DB write failed",
      pushLogOutcomeUnsupportedPlatform:"Unsupported platform",
      searchQuestionsPlaceholder:  "Search questions…",
      searchByNumberPlaceholder:   "Search by #",
      numberResultLabel:           (n) => `Found: #${n}`,
      numberNotFoundMsg:           (n) => `No question with number #${n} found.`,
      sortByLabel:                 "Sort by:",
      sortByUpdated:               "Recently edited",
      sortByCategory:              "Category",
      sortByCreated:               "Date created",
      updatedAtLabel:              (date) => `Last edited: ${date}`,
      noQuestions:                 "No questions found.",
      deleteBtn:                   "Delete",
      deleteQuestionConfirmTitle:  "Delete question?",
      deleteQuestionConfirmMsg:    (text) => `"${text}" will be removed from rotation. Continue?`,
      deleteQuestionFailed:        "Delete failed.",
      allCategory:                 "All",
      coupleModeCategory:          "Couple Mode",
      communityCategory:           "Community",
      inactiveBadge:               "Inactive",
      reviewedBadge:               "Reviewed",
      reviewedCountLabel:          (reviewed, total, pct) => `${reviewed} of ${total} reviewed (${pct}%)`,
      onlyUnreviewedFilter:        "Unreviewed only",
      markReviewedBtn:             "Mark as reviewed",
      markReviewedFailed:          "Could not mark as reviewed.",
      loadMoreQuestions:           "Load more",
      editBtn:                     "Edit",
      saveBtn:                     "Save",
      textDeLabel:                 "Text (German)",
      textArLabel:                 "Text (Arabic)",
      textEnLabel:                 "Text (English)",
      categoryLabel:               "Category",
      tierLabel:                   "Tier",
      tierJunior:                  "Junior",
      tierStandard:                "Standard",
      tierAdult:                   "Adult",
      updateQuestionFailed:        "Save failed.",
      questionTypeLabel:           "Question type",
      allTypes:                    "All types",
      typeHypothetical:            "Hypothetical",
      typeConfession:              "Confession",
      typeMemory:                  "Memory",
      typeDilemma:                 "Dilemma",
      typeHotTake:                 "Hot take",
      typePrediction:              "Prediction",
      typePersuade:                "Persuade",
      typeSuperlative:             "Superlative",
      typeJudgment:                "Judgment",
      typePerspective:             "Perspective",
      dailyQuestionTitle:          "Daily Questions",
      dailySlotLabel:              (slot) => `Question ${slot}`,
      dailyAutoBadge:              "Auto",
      noDailyQuestion:             "No daily question set.",
      pickNewDailyBtn:             "Choose new question",
      setDailyQuestionFailed:      "Failed to set daily question.",
      browseQuestionsBtn:          "🔍 Browse questions",
      pickerModalTitle:            (slot) => `Choose a question for slot ${slot}`,
      pickerSelectBtn:             "Select",
      pickerSettingFailedMsg:      "Failed to set the question.",
      noCandidateQuestions:        "No eligible questions found.",
      confirmDailyBtn:             "Confirm today's questions",
      confirmDailyHint:            "Pick a question for every slot to confirm.",
      confirmDailySuccessMsg:      "Today's questions are live!",
      confirmDailyFailedMsg:       "Confirm failed.",
      confirmedForDate:            (date) => `✅ Confirmed for today (${date})`,
      notConfirmedYet:             "Not confirmed for today yet.",
      resetDailyBtn:               "🔄 Start new round",
      resetDailyDisabledHint:      "Only available once today's daily questions are confirmed.",
      resetDailyConfirmTitle:      "Start a new round?",
      resetDailyConfirmMsg:        "Your answers to today's daily questions will be deleted (locally and in the database) so you can answer them again for testing. Other answers stay untouched.",
      resetDailySuccessMsg:        "New round started — today's daily questions are answerable again.",
      resetDailyFailedMsg:         "Couldn't start a new round.",
      searchUserPlaceholder:       "Search username…",
      noUsers:                     "No users found.",
      statXp:                      "XP",
      statLevel:                   "Level",
      statAnswers:                 "Answers",
      statWins:                    "Wins",
      clearLocalBtn:               "Clear answers",
      deleteDbBtn:                 "Delete all answers (DB)",
      deleteAnswersConfirmTitle:   "Delete answers?",
      deleteAnswersConfirmMsg:     (username) => `All of ${username}'s answers will be permanently deleted from the database. Continue?`,
      deleteAnswersFailed:         "Delete failed.",
      deleteDone:                  "Done.",
      resetPasswordBtn:            "Reset password",
      resetPasswordConfirmTitle:   "Send reset link?",
      resetPasswordConfirmMsg:     (email) => `Send to ${email}?`,
      resetPasswordSuccessMsg:     (email) => `Reset link sent to ${email}.`,
      resetPasswordFailedMsg:      "Couldn't send reset link.",
      resetPasswordLookupFailedMsg:"Couldn't determine the email address.",
      selfIntro:                   "Clears your own answers — locally and in the database.",
      answeredCountLabel:          (n) => `Answered questions on this device: ${n}`,
      selfDeleteBtn:               "Delete my answers",
      selfDeleteConfirmMsg:        "Your answers will be permanently deleted (locally and in the database). Continue?",
      cancel:                      "Cancel",
      localOnlyHint:               "Local-only — only works for your own account",
      submissionsTitle:            "💡 Suggestions",
      submissionsEmpty:            "No pending suggestions.",
      submissionReasonLabel:       "Reason",
      submissionSubmittedLabel:    (date) => `Submitted on ${date}`,
      approveBtn:                  "✅ Approve",
      rejectBtn:                   "❌ Reject",
      approveConfirmTitle:         "Approve question",
      approveShowAuthorLabel:      "Show submitter's name on the question",
      approveConfirmBtn:           "Approve",
      approveFailedMsg:            "Approval failed. Please try again.",
      rejectPromptTitle:           "Reject suggestion",
      rejectNotePlaceholder:       "Short reason (optional)",
      rejectConfirmBtn:            "Reject",
      rejectFailedMsg:             "Rejection failed. Please try again.",
      reportsTitle:                "🚩 Reports",
      reportsEmpty:                "No pending reports.",
      reportsQuestionLabel:        "Question",
      reportsAnswerLabel:          "Answer",
      reportsNoteLabel:            "Note",
      reportsReportedBy:           (username) => `Reported by @${username}`,
      reportsReportedByDeleted:    "Reported by a deleted account",
      reportsCountLabel:           (n) => `Reported ${n}×`,
      reportsDismissBtn:           "Dismiss",
      reportsRemoveBtn:            "Remove",
      reportsDismissFailedMsg:     "Dismiss failed. Please try again.",
      reportsRemoveFailedMsg:      "Remove failed. Please try again.",
    },
    report: {
      flagLabel:            "Report answer",
      modalTitle:            "Report answer",
      reasons: {
        spam:          "Spam",
        offensive:     "Offensive",
        harassment:    "Harassment",
        inappropriate: "Inappropriate",
        other:         "Other",
      },
      notePlaceholder:       "Additional details (optional)",
      submitBtn:             "Report",
      cancelBtn:             "Cancel",
      thanksMsg:             "Thanks, we'll review it 🙏",
      failedMsg:             "Report failed. Please try again.",
      alreadyReportedHint:   "You've already reported this answer.",
    },
    comments: {
      sectionTitle:      (n) => `💬 ${n} Comment${n === 1 ? "" : "s"}`,
      placeholder:       "Write a comment...",
      postBtn:           "Post",
      emptyMsg:          "No comments yet. Be the first!",
      charCounter:       (used, max) => `${used}/${max}`,
      postFailedMsg:     "Couldn't post your comment. Please try again.",
      rateLimitMsg:      "You're commenting too much right now. Try again later.",
      profanityMsg:      "This comment contains inappropriate language.",
      menuLabel:         "More options",
      reportBtn:         "Report",
      blockBtn:          "Block",
      blockConfirmTitle: "Block this user?",
      blockConfirmMsg:   "You'll no longer see answers or comments from this user.",
      blockConfirmBtn:   "Block",
      cancelBtn:         "Cancel",
      blockedToast:      "User blocked.",
      blockFailedMsg:    "Couldn't block this user. Please try again.",
    },
    submitQuestion: {
      title:               "Suggest a question",
      mainLangLabel:       "I'm writing in:",
      textDeLabel:         "German",
      textDePlaceholder:   "e.g. What was your most embarrassing moment?",
      textArLabel:         "Arabic",
      textArPlaceholder:   "Arabic translation",
      textEnLabel:         "English",
      textEnPlaceholder:   "English translation",
      optionalTag:         "optional",
      categoryLabel:       "Category",
      reasonLabel:         "Why is this a good EFRED question?",
      reasonPlaceholder:   "Why is this a good EFRED question? (optional)",
      showAuthorLabel:     "Show my name on the question",
      showAuthorHint:      "If unchecked, it appears as \"From a player\".",
      submitBtn:           "Send suggestion",
      successTitle:        "Thanks! Your suggestion is being reviewed 🙏",
      successHint:         "We won't notify you automatically — check back to see if your question is live.",
      doneBtn:             "Done",
      limitReachedMsg:     "You already have 3 pending suggestions. Wait for one to be reviewed first.",
      submitFailedMsg:     "Failed to send. Please try again.",
      notLoggedInMsg:      "Please sign in to suggest a question.",
      tileLabel:                "Suggest a question",
      tileStatusDefault:        "suggest",
      tileStatusSubmittedToday: "sent today ✓",
      tileStatusLimitReached:   "under review",
      promptTitle:              "Got a better question? 💡",
      promptBody:               "Suggest it – tomorrow all of EFRED might be playing your question.",
      promptBtn:                "Suggest a question",
      promptSubmittedTitle:     "Thanks for your question! 🙏",
      promptSubmittedBody:      "We're reviewing it – check back soon.",
      promptLimitTitle:         "Your ideas are already on their way 💡",
    },
    questionCredit: {
      by: (username) => `💡 by @${username}`,
      anonymous:  "💡 From a player",
      ownQuestion:"💡 Your question!",
    },
    timeCapsule: {
      modalPlaceholder:   "Your answer… (max. 500 characters)",
      charCounter:        (used, max) => `${used}/${max}`,
      sealBtn:             "Seal 🔒",
      sealedConfirmTitle:  "Sealed 🔒",
      sealedConfirmMsg:    (date) => `Opens on ${date}`,
      sealedConfirmDoneBtn:"Done",
      pastAnswerLabel:     "Your answer from back then",
      reflectPrompt:       "How would you answer today?",
      reflectPlaceholder:  "Your answer… (max. 500 characters)",
      reflectSubmitBtn:    "Submit",
      comparisonPastLabel: "Then",
      comparisonNowLabel:  "Now",
      doneBtn:             "Done",
      loadFailedMsg:       "Couldn't load your time capsule.",
      submitFailedMsg:     "Sealing failed. Please try again.",
      revealFailedMsg:     "Opening failed. Please try again.",
      noQuestionMsg:       "You've already sealed every time capsule question.",
      monthlyLimitMsg:     "You already sealed a capsule this month",
      tileLabel:           "Time Capsule",
      tileStatusReady:     "ready!",
      tileStatusLocked:    "sealed",
      tileStatusWrite:     "write",
    },
    journeys: {
      sectionTitle:        "🗺️ Category Journeys",
      progressLabel:       (current, total) => `${current}/${total} questions answered`,
      completedLabel:      "Completed ✓",
      startBtn:            "Start",
      continueBtn:         "Continue",
      questionCounter:     (current, total) => `Question ${current} of ${total}`,
      placeholder:         "Your answer… (max. 500 characters)",
      charCounter:         (used, max) => `${used}/${max}`,
      submitBtn:           "Submit",
      completionTitle:     "🎉 Journey complete!",
      completionXpMsg:     (n) => `+${n} XP`,
      completionBadgeMsg:  "Badge unlocked! 🏅",
      completionDoneBtn:   "Done",
      loadFailedMsg:       "Couldn't load your journeys.",
      submitFailedMsg:     "Couldn't send your answer. Please try again.",
      tileLabel:           "Journeys",
      tileActiveStatus:    (n) => `${n} active`,
      tileDiscoverStatus:  "Discover new",
    },
    badges: {
      sectionTitle: "🏅 Badges",
      tileLabel:    "Badges",
      emptyMsg:     "No badges yet — complete a journey to unlock your first.",
    },
  },
};
