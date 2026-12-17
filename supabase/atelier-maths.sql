-- =====================================================================
-- Atelier Maths — comptes élèves et avatars (phase de test)
-- Tables préfixées atm_ : totalement séparées d'Activités mentales.
-- À coller dans Supabase > SQL Editor, puis « Run ». Script rejouable.
-- =====================================================================

-- ---------- Tables ----------------------------------------------------

-- Une ligne par classe. « code » est le code classe donné aux élèves.
create table if not exists public.atm_classes (
  id                  text primary key check (id ~ '^[A-Z0-9-]{1,20}$'),
  code                text not null unique check (code ~ '^[A-Z0-9]{4,12}$'),
  activation_ouverte  boolean not null default false,
  cree_le             timestamptz not null default now()
);

-- Une ligne par élève. Aucun nom ni prénom : seulement l'identifiant
-- (3 lettres du nom + 2 lettres du prénom, + chiffre si homonyme).
create table if not exists public.atm_eleves (
  id             uuid primary key default gen_random_uuid(),
  classe_id      text not null references public.atm_classes(id) on update cascade on delete cascade,
  identifiant    text not null check (identifiant ~ '^[A-Z]{1,5}[0-9]{0,2}$'),
  user_id        uuid unique references auth.users(id) on delete set null,
  mdp_a_refaire  boolean not null default false,
  echecs         integer not null default 0,
  bloque_jusqua  timestamptz,
  active_le      timestamptz,
  cree_le        timestamptz not null default now(),
  unique (classe_id, identifiant)
);

-- Avatar de l'élève (le contenu est le réglage du créateur, en JSON).
create table if not exists public.atm_avatars (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  data     jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 4000),
  maj      timestamptz not null default now()
);

-- Comptes professeurs (comptes Supabase Auth classiques, e-mail + mot de passe).
create table if not exists public.atm_profs (
  user_id  uuid primary key references auth.users(id) on delete cascade
);

-- ---------- Fonction utilitaire ----------------------------------------

create or replace function public.atm_est_prof()
returns boolean
language sql stable security definer
set search_path = public
as $$ select exists (select 1 from public.atm_profs where user_id = auth.uid()) $$;

revoke all on function public.atm_est_prof() from public, anon;
grant execute on function public.atm_est_prof() to authenticated;

-- ---------- Droits et sécurité (RLS) -----------------------------------

alter table public.atm_classes enable row level security;
alter table public.atm_eleves  enable row level security;
alter table public.atm_avatars enable row level security;
alter table public.atm_profs   enable row level security;

revoke all on public.atm_classes, public.atm_eleves, public.atm_avatars, public.atm_profs from anon;
grant select, insert, update, delete on public.atm_classes, public.atm_eleves to authenticated;
grant select, insert, update on public.atm_avatars to authenticated;
grant select on public.atm_profs to authenticated;

drop policy if exists atm_profs_soi on public.atm_profs;
create policy atm_profs_soi on public.atm_profs
  for select to authenticated using (user_id = auth.uid());

drop policy if exists atm_classes_prof on public.atm_classes;
create policy atm_classes_prof on public.atm_classes
  for all to authenticated using (public.atm_est_prof()) with check (public.atm_est_prof());

drop policy if exists atm_eleves_prof on public.atm_eleves;
create policy atm_eleves_prof on public.atm_eleves
  for all to authenticated using (public.atm_est_prof()) with check (public.atm_est_prof());

drop policy if exists atm_eleves_soi on public.atm_eleves;
create policy atm_eleves_soi on public.atm_eleves
  for select to authenticated using (user_id = auth.uid());

drop policy if exists atm_avatars_lecture on public.atm_avatars;
create policy atm_avatars_lecture on public.atm_avatars
  for select to authenticated using (user_id = auth.uid() or public.atm_est_prof());

drop policy if exists atm_avatars_ajout on public.atm_avatars;
create policy atm_avatars_ajout on public.atm_avatars
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (select 1 from public.atm_eleves e where e.user_id = auth.uid())
  );

drop policy if exists atm_avatars_modif on public.atm_avatars;
create policy atm_avatars_modif on public.atm_avatars
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Ton compte professeur --------------------------------------
-- 1. Supabase > Authentication > Users > « Add user » : ton e-mail + un mot de passe
--    (coche « Auto Confirm User »).
-- 2. Remplace l'adresse ci-dessous puis exécute ces deux lignes :
--
-- insert into public.atm_profs (user_id)
-- select id from auth.users where email = 'ton.adresse@exemple.fr'
-- on conflict do nothing;

-- ---------- Progression des séances (ajouté le 17/12/2026) --------------
create table if not exists public.atm_progression (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  run      jsonb not null check (jsonb_typeof(run) = 'object' and pg_column_size(run) < 20000),
  maj      timestamptz not null default now()
);
alter table public.atm_progression enable row level security;
revoke all on public.atm_progression from anon;
grant select, insert, update on public.atm_progression to authenticated;
drop policy if exists atm_progression_lecture on public.atm_progression;
create policy atm_progression_lecture on public.atm_progression for select to authenticated
  using (user_id = auth.uid() or public.atm_est_prof());
drop policy if exists atm_progression_ajout on public.atm_progression;
create policy atm_progression_ajout on public.atm_progression for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.atm_eleves e where e.user_id = auth.uid()));
drop policy if exists atm_progression_modif on public.atm_progression;
create policy atm_progression_modif on public.atm_progression for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Note : la migration « securise_fonctions_profs » (17/12/2026) a retiré l'accès anonyme
-- à is_teacher(), est_enseignant() et teacher_delete_student(), et empêche cette dernière
-- de supprimer un compte professeur ou un compte d'Activités mentales / Atelier Maths.
