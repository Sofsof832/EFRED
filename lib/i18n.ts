export type Lang = "DE" | "AR" | "EN";
export const LANGS: Lang[] = ["EN", "DE", "AR"];

type StyleKey = "funny" | "honest" | "brave" | "empathy";

interface Translations {
  common: {
    styles: Record<StyleKey, string>;
    ownTag: string;
    yourPick: string;
    voteHint: string;
    noAnswer: string;
    newRound: string;
    chooseStyle: string;
    voteForBest: string;
    followers: string;
    submitAnswer: string;
  };
  tabs: {
    heute: string;
    feed: string;
    party: string;
    profil: string;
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
  };
  home: {
    question: string;
    questionLabel: string;
    placeholder: string;
    worldMood: string;
    allAnswers: string;
    editAnswer: string;
    profileMsg: string;
    profileCta: string;
    liveBannerMsg: string;
    liveBannerCta: string;
  };
  progress: {
    xpGained: (n: number) => string;
    levelUp: (n: number) => string;
    streakBrokenTitle: string;
    streakBrokenMsg: string;
    streakBrokenCta: string;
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
  party: {
    question: string;
    playWithFriends: string;
    playerCount: string;
    createRoom: string;
    youBecomeHost: string;
    orJoin: string;
    guestNamePlaceholder: string;
    codePlaceholder: string;
    join: string;
    invalidCodeTitle: string;
    invalidCodeMsg: string;
    roomCodeLabel: string;
    shareCode: string;
    playersReady: (n: number) => string;
    startGame: string;
    hostHint: string;
    partyRound: string;
    placeholder: string;
    submit: string;
    playerLabel: (n: number) => string;
    guestLabel: string;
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
    logoSubSignup: string;
    logoSubLogin: string;
    loginTab: string;
    signupTab: string;
    usernameLabel: string;
    usernamePlaceholder: string;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    submitLogin: string;
    submitSignup: string;
    legalText: string;
    xpHint: (rem: number, lvl: number) => string;
    streakSingular: string;
    streakPlural: string;
    answersLabel: string;
    winsLabel: string;
    logout: string;
    totalScore: string;
    historyTitle: string;
    historyEmpty: string;
    wonBadge: string;
    avatarUploadFailedMsg: string;
    deleteAccountBtn: string;
    deleteAccountConfirmTitle: string;
    deleteAccountConfirmMsg: string;
    deleteAccountConfirmBtn: string;
    deleteAccountCancelBtn: string;
    deleteAccountFailedMsg: string;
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
  feed: {
    empty: string;
    giftToast: string;
  };
  search: {
    placeholder: string;
    prompt: string;
    noResults: string;
  };
}

export const translations: Record<Lang, Translations> = {
  DE: {
    common: {
      styles: { funny: "Witzig", honest: "Ehrlich", brave: "Mutig", empathy: "Empathie" },
      ownTag:      "Du",
      yourPick:    "Deine Wahl",
      voteHint:    "❤ wählen",
      noAnswer:    "(keine Antwort)",
      newRound:    "↺  Neue Runde",
      chooseStyle: "Wähle deinen Stil",
      voteForBest: "Stimme für die beste Antwort",
      followers:   "Follower",
      submitAnswer:"Antwort senden",
    },
    tabs: {
      heute:  "Heute",
      feed:   "Feed",
      party:  "Party",
      profil: "Profil",
    },
    onboarding: {
      skip:           "Überspringen",
      card1Title:     "Was wäre wenn?",
      card1Subtitle:  "Beantworte jeden Tag eine neue hypothetische Frage — ganz in deinem Stil.",
      card2Title:     "Die Welt stimmt ab",
      card2Subtitle:  "Stimme für die besten Antworten und sieh, wie andere denken.",
      card3Title:     "Komm jeden Tag zurück",
      card3Subtitle:  "Sammle XP, halte deinen Streak am Leben und schalte neue Level frei.",
      chooseLanguage: "Wähle deine Sprache",
    },
    home: {
      question:      "Was wäre wenn du dein Lebensziel heute erreichst?",
      questionLabel: "Frage des Tages",
      placeholder:   "Deine Antwort… (max. 80 Zeichen)",
      worldMood:     "Weltstimmung heute",
      allAnswers:    "Alle Antworten",
      editAnswer:    "Antwort ändern",
      profileMsg:    "Erstelle ein Profil — speichere deine Antworten, sammle XP und schalte mehr frei!",
      profileCta:    "Profil erstellen",
      liveBannerMsg: "Sara Talks ist jetzt live — stell deine Frage!",
      liveBannerCta: "Zur Fan-Bühne →",
    },
    progress: {
      xpGained:                (n) => `+${n} XP`,
      levelUp:                 (n) => `Level ${n}!`,
      streakBrokenTitle:       "Streak unterbrochen",
      streakBrokenMsg:         "Du hast mehr als einen Tag ausgesetzt — dein Streak wurde zurückgesetzt. Neue Runde, neuer Anfang!",
      streakBrokenCta:         "Weiter",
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
    party: {
      question:         "Was wäre wenn du für einen Monat kein Internet hättest?",
      playWithFriends:  "Spiele mit Freunden",
      playerCount:      "2–8 Spieler · Jeder sein eigenes Gerät",
      createRoom:       "Raum erstellen",
      youBecomeHost:    "Du wirst Host",
      orJoin:           "oder beitreten",
      guestNamePlaceholder: "Dein Spitzname",
      codePlaceholder:  "6-stelliger Code",
      join:             "Beitreten",
      invalidCodeTitle: "Ungültiger Code",
      invalidCodeMsg:   "Bitte gib einen 6-stelligen Code ein.",
      roomCodeLabel:    "Raum-Code",
      shareCode:        "Teile diesen Code mit deinen Freunden",
      playersReady:     (n) => `${n} Spieler bereit`,
      startGame:        "Spiel starten",
      hostHint:         "Nur der Host kann das Spiel starten",
      partyRound:       "Party-Runde",
      placeholder:      "Deine Antwort… (max. 80 Zeichen)",
      submit:           "Antwort senden",
      playerLabel:      (n) => `Spieler ${n}`,
      guestLabel:       "Gast",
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
      logoSubSignup:       "Erstelle dein Profil und sammel XP",
      logoSubLogin:        "Willkommen zurück",
      loginTab:            "Einloggen",
      signupTab:           "Registrieren",
      usernameLabel:       "Benutzername",
      usernamePlaceholder: "dein_username",
      emailLabel:          "E-Mail",
      emailPlaceholder:    "deine@email.de",
      passwordLabel:       "Passwort",
      submitLogin:         "Einloggen",
      submitSignup:        "Profil erstellen",
      legalText:           "Mit der Registrierung stimmst du den Nutzungsbedingungen zu.",
      xpHint:              (rem, lvl) => `Noch ${rem.toLocaleString()} XP bis Level ${lvl}`,
      streakSingular:      "Tag Streak",
      streakPlural:        "Tage Streak",
      answersLabel:        "Antworten",
      winsLabel:           "Wins",
      logout:              "Ausloggen",
      totalScore:          "Punkte",
      historyTitle:        "Meine Antworten",
      historyEmpty:        "Noch keine Antworten — spiel deine erste Runde!",
      wonBadge:            "Gewonnen",
      avatarUploadFailedMsg:     "Foto konnte nicht hochgeladen werden.",
      deleteAccountBtn:          "Konto löschen",
      deleteAccountConfirmTitle: "Bist du sicher?",
      deleteAccountConfirmMsg:   "Dies löscht dein Konto und alle deine Daten dauerhaft.",
      deleteAccountConfirmBtn:   "Löschen",
      deleteAccountCancelBtn:    "Abbrechen",
      deleteAccountFailedMsg:    "Konto konnte nicht gelöscht werden. Bitte versuch es erneut.",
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
    feed: {
      empty:     "Folge anderen Spielern um ihren Feed zu sehen.",
      giftToast: "Bald verfügbar",
    },
    search: {
      placeholder: "Nach Nutzername suchen…",
      prompt:      "Suche nach anderen Spielern",
      noResults:   "Keine Spieler gefunden",
    },
  },

  AR: {
    common: {
      styles: { funny: "مضحك", honest: "صادق", brave: "شجاع", empathy: "تعاطف" },
      ownTag:      "أنت",
      yourPick:    "اخترت هذه",
      voteHint:    "❤ اختر",
      noAnswer:    "(لا إجابة)",
      newRound:    "↺  جولة جديدة",
      chooseStyle: "اختر أسلوبك",
      voteForBest: "صوّت للإجابة الأفضل",
      followers:   "متابع",
      submitAnswer:"إرسال الإجابة",
    },
    tabs: {
      heute:  "اليوم",
      feed:   "المتابَعون",
      party:  "بارتي",
      profil: "الملف الشخصي",
    },
    onboarding: {
      skip:           "تخطي",
      card1Title:     "ماذا لو؟",
      card1Subtitle:  "أجب عن سؤال افتراضي جديد كل يوم — بأسلوبك الخاص.",
      card2Title:     "العالم يصوّت",
      card2Subtitle:  "صوّت لأفضل الإجابات وشاهد كيف يفكر الآخرون.",
      card3Title:     "عد كل يوم",
      card3Subtitle:  "اجمع نقاط الخبرة، حافظ على تتابعك اليومي، وافتح مستويات جديدة.",
      chooseLanguage: "اختر لغتك",
    },
    home: {
      question:      "ماذا لو حققت هدف حياتك اليوم؟",
      questionLabel: "سؤال اليوم",
      placeholder:   "إجابتك… (٨٠ حرفاً كحد أقصى)",
      worldMood:     "مزاج العالم اليوم",
      allAnswers:    "كل الإجابات",
      editAnswer:    "تعديل",
      profileMsg:    "أنشئ ملفك الشخصي — احفظ إجاباتك واجمع نقاط الخبرة واكتشف المزيد!",
      profileCta:    "إنشاء ملف شخصي",
      liveBannerMsg: "سارة توكس مباشرة الآن — اطرح سؤالك!",
      liveBannerCta: "الذهاب إلى المسرح ←",
    },
    progress: {
      xpGained:                (n) => `+${n} نقطة خبرة`,
      levelUp:                 (n) => `المستوى ${n}!`,
      streakBrokenTitle:       "انقطع التتابع",
      streakBrokenMsg:         "لقد غبت أكثر من يوم — تم إعادة ضبط تتابعك اليومي. جولة جديدة، بداية جديدة!",
      streakBrokenCta:         "متابعة",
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
    party: {
      question:         "ماذا لو لم يكن لديك إنترنت لمدة شهر؟",
      playWithFriends:  "العب مع الأصدقاء",
      playerCount:      "٢–٨ لاعبين · كل شخص على جهازه",
      createRoom:       "إنشاء غرفة",
      youBecomeHost:    "ستكون المضيف",
      orJoin:           "أو انضم",
      guestNamePlaceholder: "اسمك المستعار",
      codePlaceholder:  "رمز من ٦ أحرف",
      join:             "انضم",
      invalidCodeTitle: "رمز غير صالح",
      invalidCodeMsg:   "يرجى إدخال رمز من 6 أحرف.",
      roomCodeLabel:    "رمز الغرفة",
      shareCode:        "شارك هذا الرمز مع أصدقائك",
      playersReady:     (n) => `${n} لاعبون جاهزون`,
      startGame:        "ابدأ اللعبة",
      hostHint:         "فقط المضيف يمكنه بدء اللعبة",
      partyRound:       "جولة الحفلة",
      placeholder:      "إجابتك… (٨٠ حرفاً)",
      submit:           "إرسال",
      playerLabel:      (n) => `لاعب ${n}`,
      guestLabel:       "ضيف",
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
      logoSubSignup:       "أنشئ ملفك الشخصي واجمع نقاط الخبرة",
      logoSubLogin:        "مرحباً بعودتك",
      loginTab:            "تسجيل الدخول",
      signupTab:           "إنشاء حساب",
      usernameLabel:       "اسم المستخدم",
      usernamePlaceholder: "اسم_المستخدم",
      emailLabel:          "البريد الإلكتروني",
      emailPlaceholder:    "بريدك@مثال.com",
      passwordLabel:       "كلمة المرور",
      submitLogin:         "تسجيل الدخول",
      submitSignup:        "إنشاء ملف شخصي",
      legalText:           "بالتسجيل، أنت توافق على شروط الاستخدام.",
      xpHint:              (rem, lvl) => `${rem.toLocaleString()} نقطة خبرة حتى المستوى ${lvl}`,
      streakSingular:      "يوم متواصل",
      streakPlural:        "أيام متواصلة",
      answersLabel:        "إجابات",
      winsLabel:           "فوز",
      logout:              "تسجيل الخروج",
      totalScore:          "النقاط",
      historyTitle:        "إجاباتي",
      historyEmpty:        "لا إجابات بعد — العب جولتك الأولى!",
      wonBadge:            "فائز",
      avatarUploadFailedMsg:     "تعذر رفع الصورة.",
      deleteAccountBtn:          "حذف الحساب",
      deleteAccountConfirmTitle: "هل أنت متأكد؟",
      deleteAccountConfirmMsg:   "سيؤدي هذا إلى حذف حسابك وجميع بياناتك نهائياً.",
      deleteAccountConfirmBtn:   "حذف",
      deleteAccountCancelBtn:    "إلغاء",
      deleteAccountFailedMsg:    "تعذر حذف الحساب. حاول مرة أخرى.",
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
    feed: {
      empty:     "تابع لاعبين آخرين لرؤية موجزهم.",
      giftToast: "قريباً",
    },
    search: {
      placeholder: "ابحث عن اسم مستخدم…",
      prompt:      "ابحث عن لاعبين آخرين",
      noResults:   "لا يوجد لاعبون",
    },
  },

  EN: {
    common: {
      styles: { funny: "Funny", honest: "Honest", brave: "Brave", empathy: "Empathy" },
      ownTag:      "You",
      yourPick:    "Your pick",
      voteHint:    "❤ pick",
      noAnswer:    "(no answer)",
      newRound:    "↺  New round",
      chooseStyle: "Choose your style",
      voteForBest: "Vote for the best answer",
      followers:   "followers",
      submitAnswer:"Submit answer",
    },
    tabs: {
      heute:  "Today",
      feed:   "Feed",
      party:  "Party",
      profil: "Profile",
    },
    onboarding: {
      skip:           "Skip",
      card1Title:     "What if?",
      card1Subtitle:  "Answer a new hypothetical question every day — in your own style.",
      card2Title:     "The world votes",
      card2Subtitle:  "Vote for the best answers and see how the world thinks.",
      card3Title:     "Come back every day",
      card3Subtitle:  "Collect XP, keep your streak alive, and unlock new levels.",
      chooseLanguage: "Choose your language",
    },
    home: {
      question:      "What if you achieved your life goal today?",
      questionLabel: "Question of the Day",
      placeholder:   "Your answer… (max 80 characters)",
      worldMood:     "World mood today",
      allAnswers:    "All answers",
      editAnswer:    "Edit",
      profileMsg:    "Create a profile — save your answers, collect XP and unlock more!",
      profileCta:    "Create profile",
      liveBannerMsg: "Sara Talks is live right now — ask your question!",
      liveBannerCta: "Go to Fan Stage →",
    },
    progress: {
      xpGained:                (n) => `+${n} XP`,
      levelUp:                 (n) => `Level ${n}!`,
      streakBrokenTitle:       "Streak broken",
      streakBrokenMsg:         "You skipped more than a day — your streak was reset. New round, fresh start!",
      streakBrokenCta:         "Continue",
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
    party: {
      question:         "What if you had no internet for a month?",
      playWithFriends:  "Play with friends",
      playerCount:      "2–8 players · Everyone on their own device",
      createRoom:       "Create room",
      youBecomeHost:    "You become host",
      orJoin:           "or join",
      guestNamePlaceholder: "Your nickname",
      codePlaceholder:  "6-char code",
      join:             "Join",
      invalidCodeTitle: "Invalid code",
      invalidCodeMsg:   "Please enter a 6-character code.",
      roomCodeLabel:    "Room code",
      shareCode:        "Share this code with your friends",
      playersReady:     (n) => `${n} players ready`,
      startGame:        "Start game",
      hostHint:         "Only the host can start the game",
      partyRound:       "Party round",
      placeholder:      "Your answer… (max 80 characters)",
      submit:           "Submit",
      playerLabel:      (n) => `Player ${n}`,
      guestLabel:       "Guest",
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
      logoSubSignup:       "Create your profile and collect XP",
      logoSubLogin:        "Welcome back",
      loginTab:            "Log in",
      signupTab:           "Sign up",
      usernameLabel:       "Username",
      usernamePlaceholder: "your_username",
      emailLabel:          "Email",
      emailPlaceholder:    "your@email.com",
      passwordLabel:       "Password",
      submitLogin:         "Log in",
      submitSignup:        "Create profile",
      legalText:           "By signing up you agree to the Terms of Service.",
      xpHint:              (rem, lvl) => `${rem.toLocaleString()} XP until Level ${lvl}`,
      streakSingular:      "Day Streak",
      streakPlural:        "Day Streak",
      answersLabel:        "Answers",
      winsLabel:           "Wins",
      logout:              "Log out",
      totalScore:          "Score",
      historyTitle:        "My Answers",
      historyEmpty:        "No answers yet — play your first round!",
      wonBadge:            "Won",
      avatarUploadFailedMsg:     "Couldn't upload photo.",
      deleteAccountBtn:          "Delete Account",
      deleteAccountConfirmTitle: "Are you sure?",
      deleteAccountConfirmMsg:   "This will permanently delete your account and all your data.",
      deleteAccountConfirmBtn:   "Delete",
      deleteAccountCancelBtn:    "Cancel",
      deleteAccountFailedMsg:    "Failed to delete account. Please try again.",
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
    feed: {
      empty:     "Follow other players to see their feed.",
      giftToast: "Coming soon",
    },
    search: {
      placeholder: "Search by username…",
      prompt:      "Search for other players",
      noResults:   "No players found",
    },
  },
};
