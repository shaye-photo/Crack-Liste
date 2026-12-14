alter table games add column if not exists music_pref text not null default 'off';
alter table games add column if not exists radio_station text not null default 'fip';
