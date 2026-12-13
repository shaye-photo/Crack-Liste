alter table games add column if not exists enabled_specials text[] not null default '{joker,exchange,forced_draw,pass,double_discard,steal,reverse,block}';
alter table games add column if not exists vote_seconds int not null default 8 check (vote_seconds in (5, 8, 12, 20));
alter table games add column if not exists theme_mode text not null default 'normal' check (theme_mode in ('enfant', 'normal', 'humour'));
