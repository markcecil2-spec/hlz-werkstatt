-- Update 02.12.2026: Thomas darf den Stand zurücknehmen
create or replace function public.werkstatt_status(p_token text, p_auftrag bigint, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r text := public.wz_rolle(p_token); a public.werkstatt_auftrag;
begin
  if r is null then raise exception 'kein_zugang'; end if;
  select * into a from public.werkstatt_auftrag where id = p_auftrag;
  if a.id is null then raise exception 'nicht_gefunden'; end if;
  if r = 'thomas' then
    if a.status = 'entwurf' then raise exception 'nicht_gefunden'; end if;
    -- Thomas darf vor- und zurückstellen (Vertippen!): neu <-> arbeit <-> versandt, aber nie auf Entwurf
    if p_status not in ('neu','arbeit','versandt') then raise exception 'nicht_erlaubt'; end if;
    if p_status = 'neu' and a.status <> 'arbeit' then raise exception 'nicht_erlaubt'; end if;
  elsif p_status not in ('entwurf','neu','arbeit','versandt') then
    raise exception 'nicht_erlaubt';
  end if;
  update public.werkstatt_auftrag set
    status = p_status,
    freigegeben_am = case when p_status = 'neu' then coalesce(freigegeben_am, now()) else freigegeben_am end,
    arbeit_am   = case when p_status = 'arbeit' then now() when p_status in ('entwurf','neu') then null else arbeit_am end,
    versandt_am = case when p_status = 'versandt' then now() else null end,
    geaendert_am = now()
  where id = p_auftrag returning * into a;
  return public.wz_json(a);
end $$;
