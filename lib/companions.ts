// lib/companions.ts
// "Seelen-Begleiter" (soul companion) definitions — a creature per answer
// style, evolving in appearance as the player levels up. Rendered by
// components/Companion.tsx.

import type { CompanionStyleKey } from "../constants/design";

export type CompanionType = "anka" | "dschinn" | "saqr" | "layla" | "fanak";
export type CompanionStage = 1 | 2 | 3 | 4 | 5;

export interface CompanionDef {
  id: CompanionType;
  style: CompanionStyleKey;
  names: { de: string; ar: string; en: string };
  // Gradient: [start, end] — see components/Companion.tsx's <LinearGradient>.
  colors: [string, string];
  // One name per evolution stage (1: lvl 1-4, 2: lvl 5-9, 3: lvl 10-19, 4: lvl 20-34, 5: lvl 35+).
  stageNames: {
    de: [string, string, string, string, string];
    ar: [string, string, string, string, string];
    en: [string, string, string, string, string];
  };
  // Short in-universe flavor text (2-3 sentences) per stage — shown in the
  // companion detail view (see components/CompanionShowcase.tsx). Not
  // localized copy of a single canonical text; each language's version is
  // written to read naturally on its own rather than translated word-for-word.
  stories: {
    de: [string, string, string, string, string];
    ar: [string, string, string, string, string];
    en: [string, string, string, string, string];
  };
}

export const COMPANIONS: Record<CompanionType, CompanionDef> = {
  anka: {
    id: "anka",
    style: "brave",
    names: { de: "Anka", ar: "العنقاء", en: "Anka" },
    colors: ["#DC2626", "#F59E0B"],
    stageNames: {
      de: ["Glutküken", "Flammenschwinge", "Feuervogel", "Phönixherrscher", "Urphönix"],
      ar: ["كتكوت الجمر", "جناح اللهب", "طائر النار", "سيد العنقاء", "العنقاء الأولى"],
      en: ["Ember Chick", "Flame Wing", "Firebird", "Phoenix Sovereign", "Primal Phoenix"],
    },
    stories: {
      de: [
        "Ein winziges Glutküken, kaum mehr als ein Funke im Nest — doch in ihm schlummert schon ein Feuer, das dereinst die ganze Welt erwärmen wird.",
        "Die ersten Flammen brechen durch die Federn: Mit jeder mutigen Antwort wächst die Flammenschwinge und lernt, dass Furcht nur Asche ist, die man abschüttelt.",
        "Der Feuervogel fliegt jetzt aus eigener Kraft, sein Feuer hell und stetig — er hat gelernt, dass wahrer Mut nicht das Fehlen von Angst ist, sondern das Weiterfliegen trotz ihr.",
        "Als Phönixherrscher krönt ihn ein Kranz aus Flammen — jede gewagte Wahrheit, jede unbequeme Antwort hat ihn zum Herrscher über sein eigenes Feuer gemacht.",
        "Der Urphönix erhebt sich über EFRED, älter als die Angst selbst — jede mutige Antwort hat ihn geschmiedet, jede Wahrheit ihn unsterblich gemacht.",
      ],
      ar: [
        "كتكوت جمر صغير، بالكاد أكبر من شرارة في العش — لكن جواه نايمة نار هتدفّي الدنيا كلها يوم ما تكبر.",
        "أول ألسنة اللهب بتطلع من الريش: مع كل إجابة شجاعة، جناح اللهب بيكبر ويتعلّم إن الخوف مجرد رماد بيتنفض.",
        "طائر النار بقى بيطير بقوته هو، ناره ثابتة وواضحة — اتعلّم إن الشجاعة الحقيقية مش غياب الخوف، لكنها إنك تكمل تطير رغم منه.",
        "سيد العنقاء بقى تاجه من اللهب — كل إجابة صريحة، كل حقيقة صعبة، خلّته سيد على ناره هو نفسه.",
        "العنقاء الأولى بترتفع فوق EFRED، أقدم من الخوف نفسه — كل إجابة شجاعة صاغتها، وكل حقيقة خلّتها ما تتقهرش.",
      ],
      en: [
        "A tiny Ember Chick, barely more than a spark in the nest — yet a fire sleeps inside it that will one day warm the whole world.",
        "The first flames break through its feathers: with every brave answer, the Flame Wing grows and learns that fear is only ash waiting to be shaken off.",
        "The Firebird now flies under its own power, its fire steady and bright — it has learned that true courage isn't the absence of fear, but flying on despite it.",
        "As Phoenix Sovereign, a crown of flame settles over it — every bold truth, every uncomfortable answer, has made it master of its own fire.",
        "The Primal Phoenix rises above EFRED, older than fear itself — every brave answer forged it, every truth made it undying.",
      ],
    },
  },
  dschinn: {
    id: "dschinn",
    style: "funny",
    names: { de: "Dschinn", ar: "الجني", en: "Djinn" },
    colors: ["#D97706", "#FCD34D"],
    stageNames: {
      de: ["Rauchwicht", "Schalkgeist", "Wunschbringer", "Wesir der Wünsche", "Sultan der Wünsche"],
      ar: ["مارد الدخان", "روح شقية", "جالب الأمنيات", "وزير الأمنيات", "سلطان الأمنيات"],
      en: ["Smoke Sprite", "Trickster Wisp", "Wish Bringer", "Vizier of Wishes", "Sultan of Wishes"],
    },
    stories: {
      de: [
        "Ein Rauchwicht kräuselt sich aus der Lampe, kaum greifbar und schon kichernd — er hat gerade erst gelernt, dass Lachen der schnellste Weg aus jeder Flasche ist.",
        "Als Schalkgeist tanzt er nun frei durch die Luft, voller Streiche und schlagfertiger Antworten — jeder gute Witz lässt ihn ein Stückchen fester werden.",
        "Der Wunschbringer hat Gestalt angenommen: Er webt aus Humor kleine Wunder und weiß, dass die beste Magie darin liegt, andere zum Lachen zu bringen.",
        "Als Wesir der Wünsche trägt er Ring und Rauchmantel mit Stolz — seine Witzigkeit ist längst zur Weisheit gereift, ohne ihre Leichtigkeit zu verlieren.",
        "Der Sultan der Wünsche thront über einer Wolke aus goldenem Rauch — jede freche Antwort war ein Wunsch, den er sich selbst erfüllt hat.",
      ],
      ar: [
        "مارد دخان صغير بيتلف من اللمبة، بالكاد له شكل واضح وهو بيضحك خفيف — لسه بيكتشف إن الضحك أسرع طريق برّه أي زجاجة.",
        "روح شقية بقت بترقص حرة في الهوا، مليانة نكت وردود سريعة — كل نكتة حلوة بتخليها أوضح شوية.",
        "جالب الأمنيات بقى ليه شكل واضح: بينسج معجزات صغيرة من الفكاهة، وعارف إن أحلى سحر هو إنك تضحّك حد تاني.",
        "وزير الأمنيات بيلبس خاتمه وعباءة الدخان بفخر — خفة دمه بقت حكمة من غير ما تفقد خفتها.",
        "سلطان الأمنيات بيقعد على عرشه فوق سحابة من دخان دهبي — كل إجابة شقية كانت أمنية حققها بنفسه.",
      ],
      en: [
        "A Smoke Sprite curls out of the lamp, barely more than a shape, already giggling — it's just discovered that laughter is the fastest way out of any bottle.",
        "As Trickster Wisp it dances freely through the air, full of pranks and quick comebacks — every good joke makes it a little more solid.",
        "The Wish Bringer has taken real shape: it weaves small wonders out of humor, knowing the best magic is making someone else laugh.",
        "As Vizier of Wishes it wears its ring and smoke-robe with pride — its wit has matured into wisdom without losing any of its lightness.",
        "The Sultan of Wishes sits enthroned on a cloud of golden smoke — every cheeky answer was a wish it granted itself.",
      ],
    },
  },
  saqr: {
    id: "saqr",
    style: "honest",
    names: { de: "Saqr", ar: "الصقر", en: "Saqr" },
    colors: ["#0F766E", "#5EEAD4"],
    stageNames: {
      de: ["Spiegelküken", "Klarblick", "Spiegelfalke", "Wahrheitsseher", "Sonnenfalke"],
      ar: ["كتكوت المرآة", "الرؤية الصافية", "صقر المرآة", "رائي الحقيقة", "صقر الشمس"],
      en: ["Mirror Hatchling", "Clear Sight", "Mirror Falcon", "Truthseer", "Sun Falcon"],
    },
    stories: {
      de: [
        "Ein Spiegelküken mit Federn wie frisch gefrorenes Glas — es kennt die Welt noch nicht, aber es weigert sich bereits, etwas anderes zu sehen als das, was wirklich ist.",
        "Mit dem Klarblick schärfen sich seine Augen: Jede ehrliche Antwort poliert seinen Blick, bis nichts mehr getrübt oder verzerrt erscheint.",
        "Der Spiegelfalke gleitet nun hoch über EFRED und reflektiert die Wahrheit klar wie Eis — keine Ausflüchte, keine Schönfärberei, nur das, was ist.",
        "Als Wahrheitsseher durchdringt sein Blick jede Ausrede — seine Ehrlichkeit ist so scharf und kühl geworden wie ein Winterhimmel.",
        "Der Sonnenfalke kreist über der ganzen EFRED-Gemeinschaft, sein Gefieder ein Spiegel aus Eis und Licht — jede ehrliche Antwort hat ihn klarer gemacht als der klarste Himmel.",
      ],
      ar: [
        "كتكوت مرآة ريشه زي الجليد الطازة — لسه ما يعرفش الدنيا، بس رافض من دلوقتي يشوف غير الحقيقة زي ما هي.",
        "مع الرؤية الصافية عنيه بقت أوضح: كل إجابة صادقة بتلمّع نظره لحد ما يبقى مفيش تشويش خالص.",
        "صقر المرآة بقى بيحلّق فوق EFRED، بيعكس الحقيقة صافية زي الجليد — من غير أعذار، من غير تجميل، بس اللي هو حقيقي.",
        "رائي الحقيقة نظره بيخترق أي عذر — صدقه بقى حاد وبارد زي سما الشتا.",
        "صقر الشمس بيحوم فوق مجتمع EFRED كله، ريشه مرآة من جليد ونور — كل إجابة صادقة خلّته أوضح من أصفى سما.",
      ],
      en: [
        "A Mirror Hatchling with feathers like fresh-frozen glass — it doesn't know the world yet, but it already refuses to see it as anything other than what it truly is.",
        "With Clear Sight, its eyes sharpen: every honest answer polishes its gaze until nothing looks clouded or distorted anymore.",
        "The Mirror Falcon now glides high above EFRED, reflecting the truth as clearly as ice — no excuses, no dressing things up, only what is.",
        "As Truthseer, its gaze cuts through every excuse — its honesty has grown as sharp and cool as a winter sky.",
        "The Sun Falcon circles above the whole EFRED community, its feathers a mirror of ice and light — every honest answer has made it clearer than the clearest sky.",
      ],
    },
  },
  layla: {
    id: "layla",
    style: "empathy",
    names: { de: "Layla", ar: "ليلى", en: "Layla" },
    colors: ["#6D28D9", "#C4B5FD"],
    stageNames: {
      de: ["Mondraupe", "Dämmerflügel", "Mondmotte", "Herzenshüterin", "Mondkönigin"],
      ar: ["يرقة القمر", "جناح الغسق", "فراشة القمر", "حارسة القلوب", "ملكة القمر"],
      en: ["Moon Larva", "Dusk Wing", "Moon Moth", "Heartkeeper", "Moon Queen"],
    },
    stories: {
      de: [
        "Eine kleine Mondraupe schläft im Silberlicht, noch eingesponnen in Stille — aber schon jetzt spürt sie jedes Gefühl um sich herum, als wäre es ihr eigenes.",
        "Der Dämmerflügel öffnet sich zaghaft: Mit jeder einfühlsamen Antwort lernt sie, dass Zuhören manchmal lauter spricht als jedes Wort.",
        "Die Mondmotte fliegt nun leise durch die Nacht der EFRED-Welt und findet zu jedem, der sie braucht — ihr Licht ist sanft, aber es findet jeden.",
        "Als Herzenshüterin trägt sie das Licht des ganzen Mondes in sich — jede geteilte Träne, jedes verstandene Gefühl hat sie stärker gemacht.",
        "Die Mondkönigin wacht nun über EFRED wie der Mond über die Nacht — jede warmherzige Antwort war ein Stern, den sie an ihren Himmel gesetzt hat.",
      ],
      ar: [
        "يرقة قمر صغيرة نايمة في ضوء فضي، لسه مكفوفة في هدوء — بس هي حاسة بكل شعور حواليها كأنه شعورها هي.",
        "جناح الغسق بيتفتح بخجل: مع كل إجابة حنينة، بتتعلّم إن الإنصات أحيانًا بيتكلّم أعلى من أي كلمة.",
        "فراشة القمر بقت بتطير بهدوء في ليل عالم EFRED، بتوصل لكل حد محتاجها — نورها خفيف بس بيوصل لكل حد.",
        "حارسة القلوب بقى فيها نور القمر كله — كل دمعة اتشاركت، كل شعور اتفهم، خلّاها أقوى.",
        "ملكة القمر بقت بتحرس EFRED زي ما القمر بيحرس الليل — كل إجابة حنينة كانت نجمة حطّتها في سمائها.",
      ],
      en: [
        "A tiny Moon Larva sleeps in silver light, still wrapped in stillness — yet it already feels every emotion around it as if it were its own.",
        "The Dusk Wing unfurls, timid at first: with every empathetic answer, it learns that listening can speak louder than any words.",
        "The Moon Moth now flies quietly through the night of the EFRED world, finding its way to whoever needs it — its light is soft, but it always finds someone.",
        "As Heartkeeper, it carries the light of the whole moon inside it — every shared tear, every understood feeling, has made it stronger.",
        "The Moon Queen now watches over EFRED the way the moon watches over the night — every warm-hearted answer was a star she placed in her sky.",
      ],
    },
  },
  // Fifth companion (😈 pass): a fennec fox (Arabic الفنك, al-fanak) with a
  // mischievous streak — sly eyes, a smirk with one fang, little horns from
  // stage 3, a cape and green fox-fire later. Fed only by 😈 reactions
  // ("fies & frech"), so a cheeky or provocative answer grows a playful
  // villain instead of being downvoted. Deliberately an animal with devilish
  // traits, not the devil himself: a literal Shaitan as a pet would read as
  // religiously loaded to much of the Arabic-speaking audience.
  fanak: {
    id: "fanak",
    style: "cheeky",
    names: { de: "Fanak", ar: "الفنك", en: "Fanak" },
    colors: ["#9D174D", "#A3E635"],
    stageNames: {
      de: ["Schelmenwelpe", "Flüsterfuchs", "Spötter", "Fürst der Frechheit", "König der Streiche"],
      ar: ["جرو المقالب", "ثعلب الهمس", "الساخر", "أمير المشاكسة", "ملك المقالب"],
      en: ["Prank Pup", "Whisper Fox", "Mocker", "Prince of Mischief", "King of Pranks"],
    },
    stories: {
      de: [
        "Ein winziger Schelmenwelpe mit riesigen Ohren — er hört jedes Flüstern und kichert schon, bevor überhaupt jemand den Witz zu Ende erzählt hat. Wer ihn kennenlernt, merkt schnell: Er liebt Antworten, die ein bisschen piksen.",
        "Der Flüsterfuchs schleicht um jede Antwort herum und raunt: „Trau dich, sag's frecher.“ Mit jeder 😈-Reaktion wird sein Grinsen breiter und sein Blick ein Stück verschlagener.",
        "Als Spötter hat er gelernt, dass ein frecher Satz manchmal mehr Wahrheit enthält als zehn höfliche. Er stichelt — nie, um wehzutun, sondern um alle wachzurütteln.",
        "Der Fürst der Frechheit trägt zwei Hörnchen wie eine Krone und zieht grünes Fuchsfeuer hinter sich her. Wo er auftaucht, wird diskutiert, gelacht und widersprochen.",
        "Der König der Streiche thront auf einem Wirbel aus Schatten und grünem Feuer — jede freche, gewagte Antwort war ein Streich, den er der Langeweile gespielt hat.",
      ],
      ar: [
        "جرو مقالب صغير بودان كبار أوي — بيسمع كل همسة وبيضحك قبل ما حد يكمّل النكتة أصلًا. اللي يعرفه بيكتشف بسرعة: هو بيحب الإجابات اللي فيها شوية شقاوة.",
        "ثعلب الهمس بيلف حوالين كل إجابة ويوشوش: «اتجرّأ، قولها بشقاوة أكتر». مع كل تفاعل 😈 ضحكته بتوسع ونظرته بتبقى أمكر شوية.",
        "الساخر اتعلّم إن جملة مشاكسة ساعات بيبقى فيها حقيقة أكتر من عشر جمل مؤدبة. بيناكف — عمره ما بيقصد يجرح، بيقصد يصحّي الكل.",
        "أمير المشاكسة لابس قرنين صغيرين زي التاج وبيسيب وراه نار ثعلب خضرا. مكان ما يظهر، الناس بتتناقش وتضحك وتعترض.",
        "ملك المقالب قاعد على دوامة من ضل ونار خضرا — كل إجابة مشاكسة وجريئة كانت مقلب عمله في الملل.",
      ],
      en: [
        "A tiny Prank Pup with enormous ears — it hears every whisper and starts giggling before anyone has even finished the joke. Get to know it and you'll learn fast: it loves answers with a little bite.",
        "The Whisper Fox circles every answer, murmuring: 'Go on, say it cheekier.' With every 😈 reaction its grin gets wider and its look a little slyer.",
        "As the Mocker, it has learned that one cheeky line can hold more truth than ten polite ones. It teases — never to hurt, always to wake everyone up.",
        "The Prince of Mischief wears two little horns like a crown and trails green fox-fire behind it. Wherever it shows up, people argue, laugh and talk back.",
        "The King of Pranks sits enthroned on a swirl of shadow and green fire — every cheeky, daring answer was a prank it played on boredom.",
      ],
    },
  },
};

const STYLE_TO_COMPANION: Record<CompanionStyleKey, CompanionType> = {
  brave: "anka",
  funny: "dschinn",
  honest: "saqr",
  empathy: "layla",
  cheeky: "fanak",
};

export function companionForStyle(style: CompanionStyleKey): CompanionDef {
  return COMPANIONS[STYLE_TO_COMPANION[style]];
}

// Same lookup for a style that comes straight from the server (an
// answer_style enum value) — null instead of a crash if this build doesn't
// know it yet. The 😈/Fanak pass taught that lesson: a client one release
// behind would otherwise blow up on the first companion it can't map.
export function companionForStyleSafe(style: string | null | undefined): CompanionDef | null {
  if (!style || !(style in STYLE_TO_COMPANION)) return null;
  return COMPANIONS[STYLE_TO_COMPANION[style as CompanionStyleKey]];
}

// Each companion's own progression: counts of THAT companion's style
// (e.g. Anka/brave counts only brave-style answers), independent of the
// player's overall level or any other style. 0-9 -> stage 1, 10-24 -> 2,
// 25-49 -> 3, 50-99 -> 4, 100+ -> 5. A companion is never truly "locked"
// once the player has answered at least one question in its style — see
// components/CompanionShowcase.tsx, which only shows the lock overlay at
// count === 0.
// Exported so a progress-bar UI (app/(tabs)/index.tsx's companion row) can
// compute "how far into the current band" without duplicating these
// numbers — nextStyleCountThreshold alone only gives the band's END.
export const STYLE_COUNT_THRESHOLDS = [10, 25, 50, 100] as const;

export function stageForStyleCount(count: number): CompanionStage {
  if (count >= 100) return 5;
  if (count >= 50) return 4;
  if (count >= 25) return 3;
  if (count >= 10) return 2;
  return 1;
}

// The answer count needed to reach the NEXT stage — null once already at
// stage 5 (maxed, nothing left to progress toward). Pairs with
// stageForStyleCount so a progress bar can show "count/threshold".
export function nextStyleCountThreshold(count: number): number | null {
  for (const threshold of STYLE_COUNT_THRESHOLDS) {
    if (count < threshold) return threshold;
  }
  return null;
}

// Argmax over per-style counts (or percentages — the ratio is what matters,
// not the unit). Ties break toward whichever style is checked first in
// STYLE_ORDER below, so the result is deterministic. Returns null when
// every count is 0 (no answers yet) — callers show the mystery-egg state.
// "cheeky" (😈 → Fanak) is last: on a tie the four original companions win.
// supabase/sql/cheeky_reaction.sql mirrors this order server-side
// (compute_dominant_style_and_stage) — change both together.
const STYLE_ORDER: CompanionStyleKey[] = ["funny", "honest", "brave", "empathy", "cheeky"];

export function dominantStyleFromCounts(counts: Partial<Record<CompanionStyleKey, number>>): CompanionStyleKey | null {
  let best: CompanionStyleKey | null = null;
  let bestCount = 0;
  for (const key of STYLE_ORDER) {
    const c = counts[key] ?? 0;
    if (c > bestCount) {
      bestCount = c;
      best = key;
    }
  }
  return best;
}
