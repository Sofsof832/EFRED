-- is_reviewed: lets admins track which questions have been manually
-- reviewed. Saving a text edit through admin_update_question flips it to
-- true automatically (that RPC is the inline editor's only write path —
-- see app/(tabs)/admin/index.tsx); admin_mark_reviewed lets an admin mark
-- a question reviewed without touching its text ("✅ Als geprüft
-- markieren" on each row).
--
-- Idempotent — safe to run again: add column if not exists, and both
-- functions are create-or-replace with no signature change, so no drop
-- is needed (unlike question_types.sql's redefinition of
-- admin_update_question, which changed the parameter list).

alter table public.questions
  add column if not exists is_reviewed boolean not null default false;

-- ============================================================
-- admin_update_question: same 7-arg signature as question_types.sql's
-- version, redefined to also set is_reviewed = true on every save.
-- ============================================================
create or replace function public.admin_update_question(
  question_id uuid,
  p_text_de text,
  p_text_ar text,
  p_text_en text,
  p_category text,
  p_tier question_tier,
  p_question_type public.question_type
)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  update public.questions
  set text_de       = p_text_de,
      text_ar       = p_text_ar,
      text_en       = p_text_en,
      category      = p_category,
      tier          = p_tier,
      question_type = p_question_type,
      is_reviewed   = true
  where id = question_id;
end;
$$;

revoke all on function public.admin_update_question(uuid, text, text, text, text, question_tier, public.question_type) from public;
grant execute on function public.admin_update_question(uuid, text, text, text, text, question_tier, public.question_type) to authenticated;

-- ============================================================
-- admin_mark_reviewed: manual review without editing text.
-- ============================================================
create or replace function public.admin_mark_reviewed(p_question_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  update public.questions set is_reviewed = true where id = p_question_id;
end;
$$;

revoke all on function public.admin_mark_reviewed(uuid) from public;
grant execute on function public.admin_mark_reviewed(uuid) to authenticated;
