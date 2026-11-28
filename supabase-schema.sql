-- Schéma Supabase complet — correspond EXACTEMENT à lib/db.ts et lib/game.ts
-- Exécute dans Supabase → SQL Editor → New query → Run

-- ===== NETTOYAGE =====
drop table if exists public.rate_limits cascade;
drop table if exists public.locks cascade;
drop table if exists public.sequences cascade;
drop table if exists public.reactions cascade;
drop table if exists public.answers cascade;
drop table if exists public.players cascade;
drop table if exists public.game_order cascade;
drop table if exists public.game_pub cascade;
drop table if exists public.game cascade;

-- ===== TABLES =====

-- 1. game (qz:cur) — état courant partie
create table public.game (
  id int primary key default 1 check (id = 1),
  gid text,
  phase text not null default 'lobby' check (phase in ('lobby','ready','question','reveal','final')),
  idx int not null default -1,
  starts_at bigint not null default 0,
  ends_at bigint not null default 0,
  updated_at timestamptz not null default now()
);
insert into public.game (id) values (1) on conflict do nothing;

-- 2. game_pub (qz:pub) — état public pour joueurs (type Pub dans game.ts)
create table public.game_pub (
  id int primary key default 1 check (id = 1),
  gid text,
  phase text not null default 'lobby',
  idx int not null default -1,
  total int not null default 0,
  q jsonb,
  reveal jsonb,
  top jsonb not null default '[]',
  board jsonb,
  v bigint not null default 0,
  updated_at timestamptz not null default now()
);
insert into public.game_pub (id) values (1) on conflict do nothing;

-- 3. game_order (qz:order) — questions mélangées
create table public.game_order (
  id int primary key default 1 check (id = 1),
  questions jsonb not null default '[]',
  updated_at timestamptz not null default now()
);
insert into public.game_order (id) values (1) on conflict do nothing;

-- 4. players (qz:players, qz:pseudos) — joueurs inscrits
create table public.players (
  id uuid primary key default gen_random_uuid(),
  token text unique not null,
  player_number int unique not null,
  nickname text not null check (char_length(nickname) between 2 and 20),
  score int not null default 0,
  delta int not null default 0,
  created_at timestamptz not null default now()
);
create unique index players_nickname_lower_idx on public.players (lower(nickname));
create index players_token_idx on public.players (token);

-- 5. answers (qz:ans:{0..N}) — réponses par question
create table public.answers (
  question_index int not null,
  player_id uuid not null references public.players(id) on delete cascade,
  choice smallint not null check (choice between 0 and 3),
  answered_at timestamptz not null default now(),
  answered_at_ms bigint not null,
  primary key (question_index, player_id)
);
create index answers_question_idx on public.answers (question_index);

-- 6. reactions (qz:react) — stickers/émojis
create table public.reactions (
  id bigserial primary key,
  seq bigint not null,
  emoji text not null,
  nickname text not null,
  player_number int not null,
  created_at timestamptz not null default now()
);
create index reactions_seq_idx on public.reactions (seq desc);

-- 7. sequences (qz:pn, qz:rseq) — compteurs simples
create table public.sequences (
  name text primary key,
  value bigint not null default 0
);

-- 8. locks (qz:lock) — verrous transitions
create table public.locks (
  name text primary key,
  expires_at timestamptz not null
);

-- 9. rate_limits (qz:rl:*) — limitation taux
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 1,
  primary key (key, window_start)
);
create index rate_limits_window_idx on public.rate_limits (window_start);

-- ===== RLS =====
alter table public.game enable row level security;
alter table public.game_pub enable row level security;
alter table public.game_order enable row level security;
alter table public.players enable row level security;
alter table public.answers enable row level security;
alter table public.reactions enable row level security;
alter table public.sequences enable row level security;
alter table public.locks enable row level security;
alter table public.rate_limits enable row level security;

revoke all on public.game, public.game_pub, public.game_order, public.players, public.answers, public.reactions, public.sequences, public.locks, public.rate_limits from anon, authenticated;

-- ===== RPC FUNCTIONS =====

-- Incrémenter sequence (retourne nouvelle valeur)
create or replace function public.increment_sequence(seq_name text)
returns bigint language plpgsql as $$
begin
  insert into public.sequences (name, value) values (seq_name, 1)
  on conflict (name) do update set value = sequences.value + 1
  returning value;
  return (select value from public.sequences where name = seq_name);
end $$;

-- Incrémenter rate limit (nettoie vieilles fenêtres >1h)
create or replace function public.increment_rate_limit(rl_key text, window_start timestamptz)
returns int language plpgsql as $$
declare new_count int;
begin
  delete from public.rate_limits where window_start < (now() - interval '1 hour');
  insert into public.rate_limits (key, window_start, count) values (rl_key, window_start, 1)
  on conflict (key, window_start) do update set count = rate_limits.count + 1
  returning count into new_count;
  return new_count;
end $$;

-- Garder seulement N dernières réactions
create or replace function public.trim_reactions(max_count int)
returns void language plpgsql as $$
begin
  delete from public.reactions
  where id not in (select id from public.reactions order by seq desc limit max_count);
end $$;

-- Nettoyer locks expirés
create or replace function public.clean_expired_locks()
returns void language plpgsql as $$
begin
  delete from public.locks where expires_at < now();
end $$;