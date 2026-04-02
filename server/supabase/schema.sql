create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.lecture_documents (
  id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  topic text not null,
  subtopics jsonb not null default '[]'::jsonb,
  key_terms jsonb not null default '[]'::jsonb,
  summary text not null default '',
  learning_objectives jsonb not null default '[]'::jsonb,
  source_type text not null check (source_type in ('microphone', 'upload')),
  file_count integer,
  duration_seconds integer not null default 0,
  raw_transcript text,
  status text not null check (status in ('complete', 'fallback')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.processing_jobs (
  id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  document_id uuid references public.lecture_documents (id) on delete set null,
  status text not null check (status in ('queued', 'processing', 'completed', 'failed')),
  stage text not null check (stage in ('uploaded', 'transcribing', 'structuring', 'completed', 'failed')),
  progress integer not null default 0,
  error text,
  failure_kind text,
  failure_stage text check (failure_stage in ('transcribing', 'structuring')),
  attempt_count integer,
  can_retry_from_transcript boolean not null default false,
  can_retry_from_source boolean not null default false,
  source_type text not null check (source_type in ('microphone', 'upload')),
  source_file_metadata jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists lecture_documents_user_created_idx
  on public.lecture_documents (user_id, created_at desc);

create index if not exists processing_jobs_user_updated_idx
  on public.processing_jobs (user_id, updated_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists lecture_documents_set_updated_at on public.lecture_documents;
create trigger lecture_documents_set_updated_at
before update on public.lecture_documents
for each row execute function public.set_updated_at();

drop trigger if exists processing_jobs_set_updated_at on public.processing_jobs;
create trigger processing_jobs_set_updated_at
before update on public.processing_jobs
for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.lecture_documents enable row level security;
alter table public.processing_jobs enable row level security;

drop policy if exists "profiles are self-owned" on public.profiles;
create policy "profiles are self-owned"
on public.profiles
for all
using (auth.uid() = id)
with check (auth.uid() = id);

drop policy if exists "documents are self-owned" on public.lecture_documents;
create policy "documents are self-owned"
on public.lecture_documents
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "jobs are self-owned" on public.processing_jobs;
create policy "jobs are self-owned"
on public.processing_jobs
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
