-- =====================================================================
-- JCI El Menzah : schéma de base de données (Supabase / PostgreSQL)
-- À coller dans Supabase > SQL Editor > New query, puis "Run".
-- Les droits par poste sont appliqués ICI, côté serveur (RLS).
-- =====================================================================

-- ---------- 1. Tables ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null,
  pseudo text unique,
  phone_cc text not null default '+216',
  phone_num text not null,
  address text not null,
  zip text default '',
  bday text,                                  -- 'MM-JJ' : jour et mois seulement (visible des membres)
  photo text default '' check (photo is null or photo = '' or (photo like 'data:image/jpeg;base64,%' and length(photo) < 60000)),
  role text not null default 'membre',
  vp text,                                    -- rattachement d'un conseiller local à un VP
  pp boolean not null default false,          -- ancien président
  status text not null default 'pending' check (status in ('pending','active','refused')),
  created_at timestamptz not null default now(),
  unique (phone_cc, phone_num)
);

-- Données confidentielles : jamais visibles des autres membres
create table public.member_private (
  id uuid primary key references public.profiles(id) on delete cascade,
  cin text not null check (cin ~ '^[0-9]{8}$'),
  birth date not null
);

create table public.trainings (
  id bigint generated always as identity primary key,
  title text not null, held_on date not null, place text, trainer text,
  created_at timestamptz not null default now()
);
create table public.training_regs (
  training_id bigint references public.trainings(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  primary key (training_id, user_id)
);
create table public.initiatives (
  id bigint generated always as identity primary key,
  title text not null, description text,
  director uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create table public.tasks (
  id bigint generated always as identity primary key,
  initiative_id bigint references public.initiatives(id) on delete cascade,
  title text not null, committee text,
  owner uuid references public.profiles(id),
  status text not null default 'todo' check (status in ('todo','doing','done'))
);
create table public.announcements (
  id bigint generated always as identity primary key,
  title text not null, body text not null,
  author uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.messages (
  id bigint generated always as identity primary key,
  sender uuid not null references public.profiles(id) default auth.uid(),
  recipient uuid not null references public.profiles(id),
  body text not null check (char_length(body) between 1 and 1000),
  read boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- 2. Fonctions de droits ----------
create or replace function public.perm_roles(p text) returns text[]
language sql immutable as $$
  select case p
    when 'members' then array['president','vp_formation']
    when 'roles'   then array['president']
    when 'train'   then array['president','vp_formation']
    when 'init'    then array['president','vp_programmes']
    when 'task'    then array['president','vp_programmes','responsable']
    when 'news'    then array['president','secretaire','vp_programmes']
    else array[]::text[] end
$$;

create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active')
$$;

create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active'
                 and (role = 'admin' or role = any (perm_roles(p))))
$$;

-- ---------- 3. Création automatique du profil à l'inscription ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := new.raw_user_meta_data; b date;
begin
  b := (m->>'birth')::date;
  if b is null or b > (current_date - interval '18 years') then raise exception 'Age minimum : 18 ans'; end if;
  if coalesce(m->>'cin','') !~ '^[0-9]{8}$' then raise exception 'CIN invalide'; end if;
  insert into profiles (id, email, name, pseudo, phone_cc, phone_num, address, zip, bday)
  values (new.id, new.email, m->>'name', lower(m->>'pseudo'), coalesce(m->>'phone_cc','+216'),
          m->>'phone_num', m->>'address', coalesce(m->>'zip',''), to_char(b,'MM-DD'));
  insert into member_private (id, cin, birth) values (new.id, m->>'cin', b);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------- 4. Fonctions appelées par l'application ----------
-- Connexion par pseudo ou téléphone : retrouve l'e-mail du compte
create or replace function public.login_email(ident text) returns text
language sql stable security definer set search_path = public as $$
  select p.email from profiles p
  where case
    when position('@' in ident) > 0 then p.email = lower(ident)
    when ident ~ '^[0-9+ ]+$' then
      p.phone_num = regexp_replace(ident,'[^0-9]','','g')
      or regexp_replace(p.phone_cc,'[^0-9]','','g') || p.phone_num = regexp_replace(ident,'[^0-9]','','g')
    else p.pseudo = lower(ident) end
  limit 1
$$;
grant execute on function public.login_email(text) to anon, authenticated;

-- Un membre modifie uniquement : téléphone, adresse, code postal, photo
create or replace function public.update_my_profile(p_cc text, p_num text, p_address text, p_zip text, p_photo text)
returns void language sql security definer set search_path = public as $$
  update profiles set phone_cc = p_cc, phone_num = p_num, address = p_address, zip = p_zip,
                      photo = coalesce(p_photo, photo)
  where id = auth.uid()
$$;

-- Validation ou refus d'une demande (Président, VP Formation, Administrateur)
create or replace function public.set_status(target uuid, st text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('members') then raise exception 'Droits insuffisants'; end if;
  if st not in ('active','refused') then raise exception 'Statut invalide'; end if;
  update profiles set status = st where id = target;
end $$;

-- Attribution des rôles (Président, Administrateur)
create or replace function public.set_role(target uuid, new_role text, new_vp text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('roles') then raise exception 'Droits insuffisants'; end if;
  if target = auth.uid() then raise exception 'Vous ne pouvez pas modifier votre propre rôle'; end if;
  if new_role not in ('membre','responsable','president','past_president','ancien_president','secretaire','tresorier',
                      'vp_formation','vp_programmes','conseiller_juridique','directeur_executif','directeur_action',
                      'conseiller_local','admin') then raise exception 'Rôle invalide'; end if;
  if new_role = 'admin' and (select role from profiles where id = auth.uid()) <> 'admin' then
    raise exception 'Seul un administrateur peut nommer un administrateur'; end if;
  update profiles set role = new_role, vp = case when new_role = 'conseiller_local' then new_vp else null end where id = target;
end $$;

-- ---------- 5. Sécurité par ligne (RLS) ----------
alter table public.profiles       enable row level security;
alter table public.member_private enable row level security;
alter table public.trainings      enable row level security;
alter table public.training_regs  enable row level security;
alter table public.initiatives    enable row level security;
alter table public.tasks          enable row level security;
alter table public.announcements  enable row level security;
alter table public.messages       enable row level security;

-- Profils : un membre actif voit les membres actifs ; le bureau voit aussi les demandes en attente
create policy profiles_select on public.profiles for select
  using (id = auth.uid() or (is_active() and status = 'active') or has_perm('members'));
-- Aucune écriture directe sur profiles : tout passe par les fonctions ci-dessus.

-- CIN et date de naissance complète : le titulaire et ceux qui valident les comptes
create policy private_select on public.member_private for select
  using (id = auth.uid() or has_perm('members'));

create policy trainings_read  on public.trainings for select using (is_active());
create policy trainings_write on public.trainings for all using (has_perm('train')) with check (has_perm('train'));

create policy regs_read   on public.training_regs for select using (is_active());
create policy regs_add    on public.training_regs for insert with check (user_id = auth.uid() and is_active());
create policy regs_remove on public.training_regs for delete using (user_id = auth.uid());

create policy init_read  on public.initiatives for select using (is_active());
create policy init_write on public.initiatives for all using (has_perm('init')) with check (has_perm('init'));

create policy tasks_read   on public.tasks for select using (is_active());
create policy tasks_add    on public.tasks for insert with check (has_perm('init'));
create policy tasks_update on public.tasks for update
  using (has_perm('task') or has_perm('init') or owner = auth.uid());
create policy tasks_delete on public.tasks for delete using (has_perm('init'));

create policy news_read  on public.announcements for select using (is_active());
create policy news_add   on public.announcements for insert with check (has_perm('news') and author = auth.uid());
create policy news_del   on public.announcements for delete using (has_perm('news'));

create policy msg_read on public.messages for select using (sender = auth.uid() or recipient = auth.uid());
create policy msg_add  on public.messages for insert with check (
  sender = auth.uid() and is_active()
  and exists (select 1 from profiles where id = recipient and status = 'active'));
create policy msg_mark on public.messages for update using (recipient = auth.uid()) with check (recipient = auth.uid());
revoke update on public.messages from authenticated;
grant update (read) on public.messages to authenticated;

-- Messagerie instantanée
alter publication supabase_realtime add table public.messages;

-- ---------- 6. Premier administrateur ----------
-- 1) Créez votre compte dans l'application et confirmez votre e-mail.
-- 2) Exécutez ensuite (en remplaçant l'adresse) :
--    update public.profiles set role = 'admin', status = 'active' where email = 'votre@email.tn';
