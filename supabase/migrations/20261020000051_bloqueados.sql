-- Lista de personas que bloqueaste (con nombre, aunque su perfil no sea público) y forma de desbloquear. Repetible.
create or replace function public.my_blocks() returns table (blocked uuid, display_name text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.blocked, coalesce(p.display_name, 'Músico'), b.created_at
  from public.user_blocks b left join public.profiles p on p.id = b.blocked
  where b.blocker = (select auth.uid())
  order by b.created_at desc;
$$;
revoke all on function public.my_blocks from public, anon;
grant execute on function public.my_blocks to authenticated;

create or replace function public.unblock_user(p uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.user_blocks where blocker = (select auth.uid()) and blocked = p;
$$;
revoke all on function public.unblock_user from public, anon;
grant execute on function public.unblock_user to authenticated;

-- Una sala de ensayos (o una de sus salas) con reservas por venir o devoluciones pendientes no se puede borrar: se perdería el rastro del dinero
-- y la banda se quedaría sin el ensayo sin aviso. Primero hay que cancelar esas reservas o resolver las devoluciones. Repetible.
create or replace function public.venue_open_bookings(p_venue uuid, p_room uuid default null) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.bookings b
  where b.venue_id = p_venue and (p_room is null or b.room_id = p_room)
    and ((b.status in ('requested', 'confirmed') and b.ends_at > now()) or b.pay_status = 'refund_due');
$$;
revoke all on function public.venue_open_bookings from public, anon, authenticated;

create or replace function public.protect_venue_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.venue_open_bookings(old.id) > 0 then
    raise exception 'la sala tiene reservas activas o devoluciones pendientes: resuélvelas antes de borrarla';
  end if;
  return old;
end $$;
drop trigger if exists venues_protect_delete on public.venues;
create trigger venues_protect_delete before delete on public.venues for each row execute function public.protect_venue_delete();

create or replace function public.protect_room_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.venue_open_bookings(old.venue_id, old.id) > 0 then
    raise exception 'la sala tiene reservas activas o devoluciones pendientes: resuélvelas antes de borrarla';
  end if;
  return old;
end $$;
drop trigger if exists venue_rooms_protect_delete on public.venue_rooms;
create trigger venue_rooms_protect_delete before delete on public.venue_rooms for each row execute function public.protect_room_delete();

-- Antes de borrar la cuenta o una sala se comprueba (sin borrar nada) que no queden reservas por venir ni devoluciones pendientes.
create or replace function public.check_delete_account() returns void
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'no autenticado'; end if;
  if exists (select 1 from public.band_members m where m.profile_id = uid and m.role = 'owner'
             and exists (select 1 from public.band_members o where o.band_id = m.band_id and o.profile_id <> uid)) then
    raise exception 'traspasa tus bandas antes de borrar la cuenta';
  end if;
  if exists (select 1 from public.venues v where v.owner_id = uid and public.venue_open_bookings(v.id) > 0) then
    raise exception 'tu sala tiene reservas activas o devoluciones pendientes: resuélvelas antes de borrar la cuenta';
  end if;
end $$;
revoke all on function public.check_delete_account from public, anon;
grant execute on function public.check_delete_account to authenticated;

create or replace function public.check_delete_venue(p_venue uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.venues v where v.id = p_venue and v.owner_id = (select auth.uid())) then raise exception 'no es tu sala'; end if;
  if public.venue_open_bookings(p_venue) > 0 then
    raise exception 'la sala tiene reservas activas o devoluciones pendientes: resuélvelas antes de borrarla';
  end if;
end $$;
revoke all on function public.check_delete_venue from public, anon;
grant execute on function public.check_delete_venue to authenticated;

-- Confirmar una solicitud que ya empezó (o que empieza en minutos con pago pendiente) la dejaba con el plazo de pago vencido y se cancelaba sola.
create or replace function public.respond_booking(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v public.venues;
begin
  if p_status not in ('confirmed', 'rejected') then raise exception 'respuesta inválida'; end if;
  select * into b from public.bookings where id = p_id for update;
  if not found or b.status <> 'requested' then raise exception 'la solicitud ya no está pendiente'; end if;
  if not public.owns_venue(b.venue_id) then raise exception 'solo el dueño de la sala puede responder'; end if;
  select * into v from public.venues where id = b.venue_id;
  if p_status = 'confirmed' and b.starts_at <= now() then raise exception 'la reserva ya empezó: recházala o pide una nueva'; end if;
  if p_status = 'confirmed' and v.pay_required and b.total_amount is not null and b.starts_at < now() + interval '20 minutes' then
    raise exception 'la reserva empieza en menos de 20 minutos y no alcanza el plazo de pago: recházala o pide una nueva';
  end if;
  update public.bookings set
    status = p_status, response_note = left(nullif(trim(p_note), ''), 300), responded_at = now(),
    pay_status = case when p_status = 'confirmed' and v.pay_required and b.total_amount is not null then 'awaiting' else pay_status end,
    pay_due_at = case when p_status = 'confirmed' and v.pay_required and b.total_amount is not null then least(now() + make_interval(hours => v.pay_hold_hours), b.starts_at - interval '10 minutes') else pay_due_at end
  where id = p_id;
  if p_status = 'confirmed' then perform public.booking_to_event(p_id); end if;
end $$;
