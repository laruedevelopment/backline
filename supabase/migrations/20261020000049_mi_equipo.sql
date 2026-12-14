-- «Mi equipo»: los instrumentos, pedales y amplificadores de cada persona, y qué usa en cada canción.
-- Es privado: cada quien ve y cambia solo lo suyo (ni siquiera quien lidera la banda lo lee). Repetible.

create table if not exists public.gear_items (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('instrumento', 'pedal', 'amplificador', 'otro')),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  instrument text not null default '' check (char_length(instrument) <= 40),
  tuning text not null default '' check (char_length(tuning) <= 30),
  -- Posiciones de un pedal, ampli u otra cosa: ["Apagado","Humbucker","Single"].
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 8 and pg_column_size(options) <= 1000),
  default_option text not null default '' check (char_length(default_option) <= 30),
  is_default boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists gear_items_profile_idx on public.gear_items (profile_id);
alter table public.gear_items enable row level security;

drop policy if exists gear_own on public.gear_items;
create policy gear_own on public.gear_items for all to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

revoke all on public.gear_items from anon, authenticated;
grant select, delete on public.gear_items to authenticated;
grant insert (kind, name, instrument, tuning, options, default_option, is_default, notes) on public.gear_items to authenticated;
grant update (kind, name, instrument, tuning, options, default_option, is_default, notes) on public.gear_items to authenticated;

-- Tope: 40 cosas por persona.
create or replace function public.limit_gear_items() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.gear_items where profile_id = new.profile_id) >= 40 then
    raise exception 'ya tienes demasiadas cosas en tu equipo';
  end if;
  return new;
end $$;
revoke all on function public.limit_gear_items from public, anon, authenticated;
drop trigger if exists gear_items_limit on public.gear_items;
create trigger gear_items_limit before insert on public.gear_items for each row execute function public.limit_gear_items();

-- Qué usa cada quien en cada canción: { "<id de la cosa>": "posición" } (vacío para un instrumento).
create table if not exists public.song_gear (
  song_id uuid not null references public.songs(id) on delete cascade,
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 4000),
  updated_at timestamptz not null default now(),
  primary key (song_id, profile_id)
);
create index if not exists song_gear_profile_idx on public.song_gear (profile_id);
alter table public.song_gear enable row level security;

drop policy if exists song_gear_read on public.song_gear;
create policy song_gear_read on public.song_gear for select to authenticated using (profile_id = (select auth.uid()));
drop policy if exists song_gear_insert on public.song_gear;
create policy song_gear_insert on public.song_gear for insert to authenticated
  with check (profile_id = (select auth.uid()) and exists (select 1 from public.songs s where s.id = song_id and public.is_band_member(s.band_id)));
drop policy if exists song_gear_update on public.song_gear;
create policy song_gear_update on public.song_gear for update to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()) and exists (select 1 from public.songs s where s.id = song_id and public.is_band_member(s.band_id)));
drop policy if exists song_gear_delete on public.song_gear;
create policy song_gear_delete on public.song_gear for delete to authenticated using (profile_id = (select auth.uid()));

revoke all on public.song_gear from anon, authenticated;
grant select, delete on public.song_gear to authenticated;
grant insert (song_id, profile_id, settings, updated_at) on public.song_gear to authenticated;
grant update (song_id, profile_id, settings, updated_at) on public.song_gear to authenticated;

-- «Descargar mis datos» incluye también el equipo.
create or replace function public.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'no autenticado'; end if;
  return jsonb_build_object(
    'generado_el', now(),
    'cuenta', (select jsonb_build_object('id', u.id, 'correo', u.email, 'creada_el', u.created_at) from auth.users u where u.id = uid),
    'perfil', (select to_jsonb(p) from public.profiles p where p.id = uid),
    'bandas', coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object('banda', b.name)) from public.band_members m join public.bands b on b.id = m.band_id where m.profile_id = uid), '[]'),
    'bandas_creadas', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'nombre', b.name, 'ciudad', b.city)) from public.bands b where b.created_by = uid), '[]'),
    'mensajes_de_banda', coalesce((select jsonb_agg(to_jsonb(x)) from public.band_messages x where x.profile_id = uid), '[]'),
    'comentarios_en_canciones', coalesce((select jsonb_agg(to_jsonb(x)) from public.song_comments x where x.profile_id = uid), '[]'),
    'anotaciones_en_canciones', coalesce((select jsonb_agg(to_jsonb(x)) from public.song_member_notes x where x.profile_id = uid), '[]'),
    'mi_equipo', coalesce((select jsonb_agg(to_jsonb(x)) from public.gear_items x where x.profile_id = uid), '[]'),
    'equipo_por_cancion', coalesce((select jsonb_agg(to_jsonb(x)) from public.song_gear x where x.profile_id = uid), '[]'),
    'mensajes_directos', coalesce((select jsonb_agg(to_jsonb(x)) from public.direct_messages x where x.sender = uid or x.recipient = uid), '[]'),
    'solicitudes_de_mensaje', coalesce((select jsonb_agg(to_jsonb(x)) from public.dm_contacts x where x.lo = uid or x.hi = uid), '[]'),
    'amistades', coalesce((select jsonb_agg(to_jsonb(x)) from public.friendships x where x.requester = uid or x.addressee = uid), '[]'),
    'bloqueos', coalesce((select jsonb_agg(to_jsonb(x)) from public.user_blocks x where x.blocker = uid), '[]'),
    'publicaciones', coalesce((select jsonb_agg(to_jsonb(x)) from public.posts x where x.author = uid), '[]'),
    'comentarios_en_publicaciones', coalesce((select jsonb_agg(to_jsonb(x)) from public.post_comments x where x.author = uid), '[]'),
    'me_gusta', coalesce((select jsonb_agg(to_jsonb(x)) from public.post_likes x where x.profile_id = uid), '[]'),
    'siguiendo', coalesce((select jsonb_agg(to_jsonb(x)) from public.follows x where x.follower = uid), '[]'),
    'anuncios_del_mercado', coalesce((select jsonb_agg(to_jsonb(x)) from public.listings x where x.seller = uid), '[]'),
    'preguntas_en_anuncios', coalesce((select jsonb_agg(to_jsonb(x)) from public.listing_questions x where x.author = uid), '[]'),
    'busquedas_de_musico', coalesce((select jsonb_agg(to_jsonb(x)) from public.band_openings x where x.created_by = uid), '[]'),
    'respuestas_a_busquedas', coalesce((select jsonb_agg(to_jsonb(x)) from public.opening_replies x where x.profile_id = uid), '[]'),
    'reservas_pedidas', coalesce((select jsonb_agg(to_jsonb(x)) from public.bookings x where x.requested_by = uid), '[]'),
    'mis_negocios', coalesce((select jsonb_agg(to_jsonb(x)) from public.venues x where x.owner_id = uid), '[]'),
    'denuncias_hechas', coalesce((select jsonb_agg(to_jsonb(x)) from public.content_reports x where x.reporter = uid), '[]')
  );
end $$;
revoke all on function public.export_my_data from public, anon;
grant execute on function public.export_my_data to authenticated;
