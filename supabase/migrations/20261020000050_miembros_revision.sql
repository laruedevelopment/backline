-- Revisión de miembros e invitaciones. Repetible.
-- 1) El traspaso de liderazgo solo va a un integrante o admin vigente (no a un invitado con plazo): si no, la banda quedaba sin líder que pudiera entrar.
-- 2) Cambiar el rol de alguien pasa por una función: al subir a integrante o admin se quita el plazo de invitado (si no, a los 7 días perdía el acceso).
-- 3) Usar un código de integrante siendo invitado vigente te sube a integrante.
-- 4) «Mensajes» no repite a quien ya es amigo.

create or replace function public.transfer_ownership(p_band uuid, p_to uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.band_members
                 where band_id = p_band and profile_id = (select auth.uid()) and role = 'owner') then
    raise exception 'solo el líder puede traspasar la banda';
  end if;
  if p_to = (select auth.uid()) or not exists (
       select 1 from public.band_members
       where band_id = p_band and profile_id = p_to and role in ('admin', 'member') and guest_until is null) then
    raise exception 'integrante inválido';
  end if;
  update public.band_members set role = 'owner' where band_id = p_band and profile_id = p_to;
  update public.band_members set role = 'admin' where band_id = p_band and profile_id = (select auth.uid());
end $$;
revoke all on function public.transfer_ownership from public, anon;
grant execute on function public.transfer_ownership to authenticated;

create or replace function public.set_member_role(p_band uuid, p_to uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_role not in ('admin', 'member', 'guest') then raise exception 'rol inválido'; end if;
  if not public.is_band_admin(p_band) then raise exception 'no tienes permiso para cambiar roles'; end if;
  if p_to = (select auth.uid()) then raise exception 'no puedes cambiar tu propio rol'; end if;
  if exists (select 1 from public.band_members where band_id = p_band and profile_id = p_to and role = 'owner') then
    raise exception 'el líder no cambia de rol; traspasa el liderazgo primero';
  end if;
  update public.band_members
     set role = p_role,
         guest_until = case when p_role = 'guest' then coalesce(guest_until, current_date + 7) else null end
   where band_id = p_band and profile_id = p_to;
end $$;
revoke all on function public.set_member_role from public, anon;
grant execute on function public.set_member_role to authenticated;

create or replace function public.join_band(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.band_invites;
begin
  if (select auth.uid()) is null then raise exception 'no autenticado'; end if;
  select * into inv from public.band_invites where code = p_code and expires_at > now();
  if not found then raise exception 'código inválido o vencido'; end if;
  insert into public.band_members (band_id, profile_id, role, guest_until)
  values (inv.band_id, (select auth.uid()), inv.role, case when inv.guest_days is not null then current_date + inv.guest_days end)
  on conflict (band_id, profile_id) do update set role = excluded.role, guest_until = excluded.guest_until
    where (public.band_members.guest_until is not null and public.band_members.guest_until < current_date)
       or (public.band_members.role = 'guest' and excluded.role in ('member', 'admin'));
  return inv.band_id;
end $$;

create or replace function public.conversations() returns table (
  other_id uuid, display_name text, avatar_path text, instruments text[], city text, state text, unread bigint, last_at timestamptz, last_body text
) language sql stable security definer set search_path = '' as $$
  select o.id, o.display_name, o.avatar_path, o.instruments, o.city,
         case when c.status = 'accepted' then 'accepted' when c.initiated_by = (select auth.uid()) then 'request_out' else 'request_in' end,
         (select count(*) from public.direct_messages d where d.sender = o.id and d.recipient = (select auth.uid()) and d.read_at is null),
         (select max(d.created_at) from public.direct_messages d where (d.sender = o.id and d.recipient = (select auth.uid())) or (d.sender = (select auth.uid()) and d.recipient = o.id)),
         (select d.body from public.direct_messages d where (d.sender = o.id and d.recipient = (select auth.uid())) or (d.sender = (select auth.uid()) and d.recipient = o.id) order by d.created_at desc limit 1)
  from public.dm_contacts c
  join public.profiles o on o.id = case when c.lo = (select auth.uid()) then c.hi else c.lo end
  where ((select auth.uid()) in (c.lo, c.hi)) and c.status <> 'declined'
    and not public.are_friends((select auth.uid()), o.id);
$$;
revoke all on function public.conversations from public, anon;
grant execute on function public.conversations to authenticated;
