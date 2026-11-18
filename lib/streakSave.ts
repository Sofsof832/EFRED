// lib/streakSave.ts
// Streak-Schutz (EFRED Plus): once per calendar month one missed day is
// forgiven. The server decides for real (record_answer_stats in
// supabase/sql/efred_plus.sql); this mirrors the rule so the flame on the
// device doesn't drop to 0 and back. lib/usePlus.ts sets the flag from
// get_plus_status(); store/index.ts reads it (no import cycle: this file
// imports nothing).
let available = false;

export function setStreakSaveAvailable(v: boolean): void { available = v; }
export function streakSaveAvailable(): boolean { return available; }

// gap = whole days between the last answer day and today.
// Returns the streak after answering today and whether the save was used.
export function nextStreakOnAnswer(streakDays: number, gap: number | null, saveAvailable: boolean): { days: number; saved: boolean } {
  if (gap === 0) return { days: streakDays, saved: false };
  if (gap === 1) return { days: streakDays + 1, saved: false };
  if (gap === 2 && streakDays > 0 && saveAvailable) return { days: streakDays + 1, saved: true };
  return { days: 1, saved: false };
}

// On app open: is the streak gone? One missed day is not, while a save is left.
export function streakBrokenOnOpen(streakDays: number, gap: number | null, saveAvailable: boolean): boolean {
  if (gap === null || streakDays === 0) return false;
  if (gap === 2 && saveAvailable) return false;
  return gap >= 2;
}
