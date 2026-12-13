-- Optional: lets the diary free space taken by files that no memory uses any more.
-- The database decides, not the page: a file still named anywhere in the saved diary (including 最近删除)
-- or uploaded within the last 7 days can never be removed, whatever a browser asks for.
begin;
create or replace function public.diary_media_is_spare(p_name text,p_created timestamptz) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select p_created<now()-interval '7 days' and exists(
    select 1 from public.diary_state s join public.diary_members m on m.diary_id=s.diary_id
    where m.user_id=auth.uid() and s.diary_id::text=split_part(p_name,'/',1)
      and s.document is not null and position(p_name in s.document::text)=0);
$$;
revoke all on function public.diary_media_is_spare(text,timestamptz) from public;
grant execute on function public.diary_media_is_spare(text,timestamptz) to authenticated;
drop policy if exists diary_media_delete_spare on storage.objects;
create policy diary_media_delete_spare on storage.objects for delete to authenticated
  using(bucket_id='diary-media' and public.diary_media_is_spare(name,created_at));
commit;
