// lib/arenas.ts
// "Arena" topic areas — filters the random-question pool by category (see
// get_random_question's p_category param, supabase/sql/couple_mode.sql).
// `id` must match a `questions.category` value exactly, EXCEPT "mixed",
// which is a client-only sentinel meaning "no category filter" (the
// default category='debate' OR tier='standard' pool) — it must never be
// sent to the RPC as p_category itself. couple_* categories are
// deliberately not listed here; they belong only to Couple mode
// (lib/couple.ts), never to Home/Solo/Party arena selection.

export interface Arena {
  id: string;
  icon: string;
  names: { de: string; ar: string; en: string };
  colors: [string, string];
}

export const ARENAS: Arena[] = [
  {
    id: "mixed",
    icon: "🎲",
    names: { de: "Gemischt", ar: "منوع", en: "Mixed" },
    colors: ["#4B5568", "#7C8398"],
  },
  {
    id: "science",
    icon: "🔬",
    names: { de: "Wissenschaft", ar: "علوم", en: "Science" },
    colors: ["#0F766E", "#14B8A6"],
  },
  {
    id: "sport",
    icon: "⚽",
    names: { de: "Sport", ar: "رياضة", en: "Sports" },
    colors: ["#059669", "#22C55E"],
  },
  {
    id: "history_culture",
    icon: "🏛️",
    names: { de: "Geschichte & Kultur", ar: "تاريخ وثقافة", en: "History & Culture" },
    colors: ["#92400E", "#D97706"],
  },
  {
    id: "food_travel",
    icon: "🍽️",
    names: { de: "Essen & Reisen", ar: "أكل وسفر", en: "Food & Travel" },
    colors: ["#C2410C", "#F97316"],
  },
  {
    id: "love",
    icon: "💜",
    names: { de: "Liebe", ar: "حب", en: "Love" },
    colors: ["#9D174D", "#EC4899"],
  },
  {
    id: "debate",
    icon: "🔥",
    names: { de: "Debatten", ar: "نقاشات", en: "Debates" },
    colors: ["#B91C1C", "#EF4444"],
  },
  {
    id: "funny",
    icon: "😄",
    names: { de: "Lustig", ar: "ضحك", en: "Funny" },
    colors: ["#CA8A04", "#EAB308"],
  },
  {
    id: "philosophy",
    icon: "🌌",
    names: { de: "Tiefe Fragen", ar: "أسئلة عميقة", en: "Deep Questions" },
    colors: ["#5B21B6", "#8B5CF6"],
  },
  {
    id: "fantasy",
    icon: "✨",
    names: { de: "Fantasie", ar: "خيال", en: "Fantasy" },
    colors: ["#6D28D9", "#C4B5FD"],
  },
];
