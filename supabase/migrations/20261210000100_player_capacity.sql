alter table public.games
  add column if not exists max_players integer not null default 16;

alter table public.games
  add constraint games_max_players_check
  check (max_players between 2 and 32);
