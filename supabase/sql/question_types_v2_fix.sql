-- question_types_v2_fix.sql — replaces 2 of the 20 'judgment' rows
-- already applied to the live DB from question_types_v2_content.sql.
-- Content-only fix (question_types_v2_content.sql has been updated in
-- place with the same text so the file stays idempotent/consistent with
-- what's live) — no enum/schema change, safe to run standalone, any
-- time after question_types_v2_content.sql.
--
-- d0b8213c: original ("would you lie to police to protect a friend")
-- had a culturally predetermined answer in a Gulf-Arabic context,
-- leaving little room for internal debate. Replaced with a workplace
-- cover-up at the same stakes but without the legal/authority framing.
--
-- 62aad465: original ("present yourself much better than you are in a
-- job application") was too vague — most people say yes because
-- "better than you are" covers normal self-presentation, not
-- misrepresentation. Replaced with a concrete, sharper claim (taking
-- credit for leading a project you only contributed to).

update public.questions set
  text_de = 'Würdest du deinen Chef anlügen, um einen engen Freund zu decken, der bei der Arbeit einen großen Fehler gemacht hat?',
  text_ar = 'بتكذب على مديرك عشان تغطي على صديق قريب سوى غلطة كبيرة بالشغل؟',
  text_en = 'Would you lie to your boss to cover for a close friend who made a big mistake at work?'
where id = 'd0b8213c-a2fc-47f9-8387-1640bc8610ce';

update public.questions set
  text_de = 'Ist es okay, in deinem Lebenslauf zu behaupten, du hättest ein Projekt geleitet, an dem du nur mitgearbeitet hast?',
  text_ar = 'عادي تقول بسيرتك الذاتية إنك قدت مشروع وانت بس كنت جزء من الفريق؟',
  text_en = 'Is it okay to claim on your resume that you led a project you only worked on as part of the team?'
where id = '62aad465-842c-4e53-9434-f78b04e242b4';
