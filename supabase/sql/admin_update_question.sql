-- admin_update_question: updates a question's translated text, category,
-- and tier from the admin panel's inline editor (app/(tabs)/admin/index.tsx).
-- Admin-only — is_admin() is re-checked here regardless of what the client
-- believes currentUser.isAdmin is, same pattern as delete_question and
-- admin_delete_user_answers in supabase/sql/admin_setup.sql (which this
-- depends on: is_admin() must already exist).

create or replace function public.admin_update_question(
  question_id uuid,
  p_text_de text,
  p_text_ar text,
  p_text_en text,
  p_category text,
  p_tier question_tier
)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  update public.questions
  set text_de  = p_text_de,
      text_ar  = p_text_ar,
      text_en  = p_text_en,
      category = p_category,
      tier     = p_tier
  where id = question_id;
end;
$$;

revoke all on function public.admin_update_question(uuid, text, text, text, text, question_tier) from public;
grant execute on function public.admin_update_question(uuid, text, text, text, text, question_tier) to authenticated;
