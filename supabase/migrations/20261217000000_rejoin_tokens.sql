alter table public.game_players add column if not exists rejoin_token text;

update public.game_players
set rejoin_token = substr(encode(gen_random_bytes(10), 'hex'), 1, 16)
where rejoin_token is null;

alter table public.game_players alter column rejoin_token set not null;

create index if not exists game_players_rejoin_token_idx
on public.game_players (rejoin_token);
