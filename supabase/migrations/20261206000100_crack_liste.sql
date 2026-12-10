create extension if not exists pgcrypto;

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'voting', 'finished')),
  current_theme text,
  current_player_id uuid,
  direction smallint not null default 1 check (direction in (-1, 1)),
  turn_seconds integer not null default 30 check (turn_seconds in (20, 30, 45, 60)),
  turn_deadline timestamptz,
  vote_deadline timestamptz,
  turn_number integer not null default 0,
  turns_in_theme integer not null default 0,
  response jsonb,
  winner_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.game_players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 18),
  seat integer not null,
  letter_count integer not null default 0,
  special_count integer not null default 0,
  special_blocked boolean not null default false,
  created_at timestamptz not null default now(),
  unique (game_id, user_id),
  unique (game_id, seat)
);

create table if not exists public.player_hands (
  player_id uuid primary key references public.game_players(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  letters text[] not null default '{}',
  specials text[] not null default '{}'
);

create table if not exists public.game_decks (
  game_id uuid primary key references public.games(id) on delete cascade,
  letters text[] not null default '{}'
);

create table if not exists public.game_action_locks (
  game_id uuid primary key references public.games(id) on delete cascade,
  token uuid,
  locked_until timestamptz not null default now()
);

create index if not exists game_players_game_id_seat_idx
  on public.game_players (game_id, seat);

create or replace function public.is_game_member(target_game_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.game_players
    where game_id = target_game_id and user_id = auth.uid()
  );
$$;

revoke all on function public.is_game_member(uuid) from public;
grant execute on function public.is_game_member(uuid) to authenticated;

alter table public.games enable row level security;
alter table public.game_players enable row level security;
alter table public.player_hands enable row level security;
alter table public.game_decks enable row level security;
alter table public.game_action_locks enable row level security;

create or replace function public.acquire_game_action_lock(target_game_id uuid, lock_token uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  acquired boolean;
begin
  insert into public.game_action_locks as current_lock (game_id, token, locked_until)
  values (target_game_id, lock_token, now() + interval '30 seconds')
  on conflict (game_id) do update
    set token = excluded.token, locked_until = excluded.locked_until
    where current_lock.locked_until <= now()
  returning true into acquired;
  return coalesce(acquired, false);
end;
$$;

create or replace function public.release_game_action_lock(target_game_id uuid, lock_token uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.game_action_locks
  set token = null, locked_until = now()
  where game_id = target_game_id and token = lock_token;
$$;

revoke all on function public.acquire_game_action_lock(uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_game_action_lock(uuid, uuid) from public, anon, authenticated;
grant execute on function public.acquire_game_action_lock(uuid, uuid) to service_role;
grant execute on function public.release_game_action_lock(uuid, uuid) to service_role;
grant select on public.games, public.game_players, public.player_hands to authenticated;
grant all on public.games, public.game_players, public.player_hands, public.game_decks, public.game_action_locks to service_role;

drop policy if exists "Authenticated users can view games" on public.games;
create policy "Authenticated users can view games"
  on public.games for select to authenticated
  using (public.is_game_member(id));

drop policy if exists "Authenticated users can view player lists" on public.game_players;
create policy "Authenticated users can view player lists"
  on public.game_players for select to authenticated
  using (public.is_game_member(game_id));

drop policy if exists "Players can view their own hand" on public.player_hands;
create policy "Players can view their own hand"
  on public.player_hands for select to authenticated
  using (auth.uid() = user_id and public.is_game_member(game_id));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'games'
  ) then
    alter publication supabase_realtime add table public.games;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_players'
  ) then
    alter publication supabase_realtime add table public.game_players;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'player_hands'
  ) then
    alter publication supabase_realtime add table public.player_hands;
  end if;
end
$$;
