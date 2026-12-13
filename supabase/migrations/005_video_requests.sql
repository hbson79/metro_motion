-- Apply once AFTER 001–004 with project-owner approval.
-- Adds external video requests only; preserves existing content, Auth, buckets and policies.
begin;
create table public.video_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  requester text not null check (char_length(trim(requester)) between 1 and 40),
  note text not null default '' check (char_length(note) <= 1000),
  photo_paths text[] not null check (cardinality(photo_paths) between 1 and 5),
  status text not null default 'pending' check (status in ('pending','processing','done','failed')),
  video_id uuid references public.videos(id) on delete set null,
  error text
);
create trigger video_requests_updated before update on public.video_requests for each row execute function public.touch_updated_at();
create index video_requests_created on public.video_requests (created_at);
create index video_requests_queue on public.video_requests (status,created_at);
alter table public.video_requests enable row level security;
-- Submissions are inserted only by the server route (service role). Revoke excessive defaults, including TRUNCATE.
revoke all on public.video_requests from anon,authenticated;
grant select,update on public.video_requests to authenticated;
create policy video_requests_admin_read on public.video_requests for select to authenticated using((select public.is_admin()));
create policy video_requests_admin_update on public.video_requests for update to authenticated using((select public.is_admin())) with check((select public.is_admin()));
-- Separate, bucket-scoped policies leave existing Storage policies/grants intact.
-- Uploads use server-issued signed upload URLs; no client insert/update policy is granted.
create policy metro_requests_objects_read on storage.objects for select to authenticated using(bucket_id='metro-requests' and (select public.is_admin()));
create policy metro_requests_objects_delete on storage.objects for delete to authenticated using(bucket_id='metro-requests' and (select public.is_admin()));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('metro-requests','metro-requests',false,10485760,array['image/jpeg','image/png','image/webp','image/heic']);
commit;
