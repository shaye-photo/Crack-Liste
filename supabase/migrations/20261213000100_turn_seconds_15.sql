alter table games drop constraint if exists games_turn_seconds_check;
alter table games add constraint games_turn_seconds_check check (turn_seconds in (15, 20, 30, 45, 60));
