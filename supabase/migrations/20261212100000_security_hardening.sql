-- Durcissement sécurité Crack-Liste
-- 1. Format des codes de salle (6 caractères historiques, 7 caractères nouveaux)
-- 2. Secret du vote : table dédiée, jamais exposée aux clients
-- 3. Limitation de débit par utilisateur (création, jointure, actions)
-- 4. Purge automatique des parties terminées et des salles abandonnées

alter table public.games drop constraint if exists games_code_format_check;
alter table public.games add constraint games_code_format_check
  check (char_length(code) between 6 and 7);

create table if not exists public.game_votes (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  voter_player_id uuid not null references public.game_players(id) on delete cascade,
  approve boolean not null,
  created_at timestamptz not null default now(),
  unique (game_id, voter_player_id)
);

alter table public.game_votes enable row level security;
revoke all on public.game_votes from anon, authenticated;

create table if not exists public.security_counters (
  subject text primary key,
  window_start timestamptz not null default now(),
  count integer not null default 0
);

alter table public.security_counters enable row level security;
revoke all on public.security_counters from anon, authenticated;

create or replace function public.consume_rate_limit(subject_key text, max_count integer, window_interval interval)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_window_start timestamptz;
  v_count integer;
begin
  insert into public.security_counters as existing (subject, window_start, count)
  values (subject_key, now(), 1)
  on conflict (subject) do update
    set window_start = case
          when existing.window_start + window_interval <= now() then now()
          else existing.window_start end,
        count = case
          when existing.window_start + window_interval <= now() then 1
          else existing.count + 1 end
  returning window_start, count into v_window_start, v_count;
  return v_count <= max_count;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, interval) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, interval) to service_role;

create extension if not exists pg_cron;

select cron.unschedule('crack-liste-purge')
where exists (select 1 from cron.job where jobname = 'crack-liste-purge');

select cron.schedule(
  'crack-liste-purge',
  '17 4 * * *',
  $$delete from public.games
    where (status = 'finished' and created_at < now() - interval '7 days')
       or (status = 'lobby' and created_at < now() - interval '2 days')$$
);
