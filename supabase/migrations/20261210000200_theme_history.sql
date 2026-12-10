alter table public.games
  add column if not exists theme_history text[] not null default '{}';

update public.games
set theme_history = array[current_theme]
where current_theme is not null and cardinality(theme_history) = 0;
