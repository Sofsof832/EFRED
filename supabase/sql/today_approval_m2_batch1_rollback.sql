-- today_approval_m2_batch1_rollback.sql — undoes today_approval_m2_batch1.sql.
-- DRAFT — run only if M2 has to be reverted, and only BEFORE M3 is relied on
-- (after M3 an emptied approved pool means Today falls back as M3 defines).
--
-- Resets to 'unreviewed' exactly the rows M2 approved: today_status =
-- 'approved' AND today_review_note = 'M2 batch1: redaktionelle Today-Freigabe (Startbestand, 30 je Slot)'.
-- Rows approved/rejected in any other way (admin_set_today_status, other
-- batches) are not touched; a row whose content changed after M2 was already
-- reset by the M1 trigger (its note differs). Changes no other column (the
-- updated_at trigger bumps updated_at). Idempotent. Run as the owner.
update public.questions
   set today_status = 'unreviewed',
       today_reviewed_at = null,
       today_reviewed_by = null,
       today_review_note = null
 where today_status = 'approved'
   and today_review_note = 'M2 batch1: redaktionelle Today-Freigabe (Startbestand, 30 je Slot)';
