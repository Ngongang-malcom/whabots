-- Schéma PostgreSQL / Supabase pour WhaBots (Bot WhatsApp de Jeux)
-- À exécuter dans l'éditeur SQL de votre projet Supabase (SQL Editor).
-- Toutes les tables ont le RLS activé par défaut : seul le serveur (clé service_role / secret)
-- peut lire et écrire, bloquant tout accès public non autorisé via la Data API.

-- 1. Groupes WhatsApp (ou conversations)
create table if not exists public.groups (
  jid text primary key,
  name text not null default 'Groupe WhatsApp',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Joueurs WhatsApp
create table if not exists public.players (
  jid text primary key,
  display_name text not null default 'Joueur',
  custom_title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Scores et statistiques par joueur et par groupe
create table if not exists public.group_scores (
  id bigint generated always as identity primary key,
  group_jid text not null references public.groups(jid) on delete cascade,
  player_jid text not null references public.players(jid) on delete cascade,
  points integer not null default 0 check (points >= 0),
  quiz_correct integer not null default 0 check (quiz_correct >= 0),
  riddle_correct integer not null default 0 check (riddle_correct >= 0),
  games_won integer not null default 0 check (games_won >= 0),
  current_streak integer not null default 0 check (current_streak >= 0),
  best_streak integer not null default 0 check (best_streak >= 0),
  updated_at timestamptz not null default now(),
  constraint group_scores_unique_member unique (group_jid, player_jid)
);

-- 4. Historique des parties terminées
create table if not exists public.game_history (
  id bigint generated always as identity primary key,
  group_jid text not null references public.groups(jid) on delete cascade,
  game_type text not null check (game_type in (
    'quiz', 'devinette', 'pendu', 'anagramme', 'calcul', 'morpion', 'voa', 'jenaijamais',
    'quiest', 'kmk', 'tupreferes', 'puissance4', 'loupgarou', 'infiltre', 'confession',
    'bouteille', 'compatibilite', 'flag', 'chrono', 'tournoi', 'blindtest', 'justeprix',
    'qpc', 'motus', 'bluff', 'motsinterdits', 'emojimystere', 'cadavre', 'memoire',
    '2verites', 'proces', 'thermo', 'match', 'bac', 'chaine', 'bombe', 'paroles',
    'des', 'pfc', 'quitte', 'pari'
  )),
  winner_jid text references public.players(jid) on delete set null,
  total_rounds integer not null default 1 check (total_rounds > 0),
  top_score integer not null default 0 check (top_score >= 0),
  started_at timestamptz not null default now(),
  ended_at timestamptz not null default now()
);

-- Index pour accélérer les classements et l'historique
create index if not exists idx_group_scores_group_points
  on public.group_scores (group_jid, points desc);

create index if not exists idx_group_scores_player
  on public.group_scores (player_jid);

create index if not exists idx_game_history_group_ended
  on public.game_history (group_jid, ended_at desc);

create index if not exists idx_game_history_winner
  on public.game_history (winner_jid);

-- Vue de classement global (security_invoker = true selon les bonnes pratiques Postgres 15+)
create or replace view public.global_leaderboard
with (security_invoker = true) as
select
  p.jid as player_jid,
  p.display_name,
  sum(gs.points)::integer as total_points,
  sum(gs.quiz_correct)::integer as total_quiz_correct,
  sum(gs.riddle_correct)::integer as total_riddle_correct,
  sum(gs.games_won)::integer as total_games_won,
  max(gs.best_streak)::integer as best_streak
from public.group_scores gs
join public.players p on p.jid = gs.player_jid
group by p.jid, p.display_name;

-- 5. Sessions multi-appareils WhatsApp (Baileys)
create table if not exists public.whatsapp_sessions (
  id text primary key,
  label text not null default 'Appareil WhatsApp',
  pairing_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.whatsapp_auth (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- 6. Scores du défi quotidien par groupe, joueur et date
create table if not exists public.daily_challenge_scores (
  group_jid text not null references public.groups(jid) on delete cascade,
  player_jid text not null references public.players(jid) on delete cascade,
  challenge_date date not null,
  points integer not null default 1 check (points >= 0),
  correct_at timestamptz not null default now(),
  primary key (group_jid, challenge_date, player_jid)
);

create index if not exists idx_daily_challenge_group_date
  on public.daily_challenge_scores (group_jid, challenge_date, points desc, correct_at);

create index if not exists idx_daily_challenge_scores_player_jid
  on public.daily_challenge_scores (player_jid);

-- 6. Banque de questions Action ou Vérité (200 questions hot)
create table if not exists public.voa_prompts (
  id bigint generated always as identity primary key,
  type text not null check (type in ('verite', 'action')),
  intensity text not null default 'hot' check (intensity in ('soft', 'hot')),
  prompt text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists idx_voa_prompts_type
  on public.voa_prompts (type);

-- 7. Banque de questions Quiz 100 % Afrique & Cameroun
create table if not exists public.quiz_questions (
  id bigint generated always as identity primary key,
  category text not null,
  difficulty text not null default 'normal' check (difficulty in ('facile', 'normal', 'difficile')),
  question text not null unique,
  correct_answer text not null,
  wrong_answers jsonb not null,
  hint text,
  created_at timestamptz not null default now()
);

create index if not exists idx_quiz_questions_category
  on public.quiz_questions (category);

create index if not exists idx_quiz_questions_difficulty
  on public.quiz_questions (difficulty);

-- 8. Collection de stickers WhatsApp enregistrés (.webp en base64, statiques & animés)
create table if not exists public.bot_stickers (
  id bigint generated always as identity primary key,
  category text not null check (category in (
    'bravo', 'ndem', 'rire', 'hot', 'amour', 'yuri', 'general',
    'choc', 'colere', 'triste', 'suspect', 'jaloux', 'baddie', 'malice', 'fatigue'
  )),
  webp_base64 text not null,
  added_by text,
  created_at timestamptz not null default now()
);

create index if not exists idx_bot_stickers_category
  on public.bot_stickers (category);

-- Sécurité : activer Row Level Security (RLS) sur toutes les tables exposées
alter table public.groups enable row level security;
alter table public.players enable row level security;
alter table public.group_scores enable row level security;
alter table public.game_history enable row level security;
alter table public.whatsapp_sessions enable row level security;
alter table public.whatsapp_auth enable row level security;
alter table public.daily_challenge_scores enable row level security;
alter table public.voa_prompts enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.bot_stickers enable row level security;

-- Fonction utilitaire pour mettre à jour updated_at automatiquement
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_groups_updated_at on public.groups;
create trigger trg_groups_updated_at
  before update on public.groups
  for each row execute function public.set_updated_at();

drop trigger if exists trg_players_updated_at on public.players;
create trigger trg_players_updated_at
  before update on public.players
  for each row execute function public.set_updated_at();

drop trigger if exists trg_whatsapp_auth_updated_at on public.whatsapp_auth;
create trigger trg_whatsapp_auth_updated_at
  before update on public.whatsapp_auth
  for each row execute function public.set_updated_at();

drop trigger if exists trg_group_scores_updated_at on public.group_scores;
create trigger trg_group_scores_updated_at
  before update on public.group_scores
  for each row execute function public.set_updated_at();

drop trigger if exists trg_whatsapp_auth_updated_at on public.whatsapp_auth;
create trigger trg_whatsapp_auth_updated_at
  before update on public.whatsapp_auth
  for each row execute function public.set_updated_at();
