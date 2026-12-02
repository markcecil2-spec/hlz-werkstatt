-- HLZ Werkstatt: Aufträge für Thomas
-- Einmal komplett im Supabase SQL Editor ausführen. Kann gefahrlos erneut ausgeführt werden.
-- Zugriff läuft NUR über die Funktionen unten; jede prüft den Geheimlink (Token).
-- Tabellen haben Row Level Security ohne Policies: direkt lesen/schreiben geht nicht.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.werkstatt_zugang (
  hash  text primary key,                       -- sha256 des Tokens, nie der Token selbst
  rolle text not null check (rolle in ('mark','thomas')),
  name  text
);

create table if not exists public.werkstatt_auftrag (
  id             bigint generated always as identity primary key,
  referenz       text not null unique,          -- Etsy-Nr. oder Shopify "#1947"
  kanal          text,
  lieferschein_nr text,
  bestelldatum   date,
  kunde          text,
  adresse        text,
  artikel        jsonb not null default '[]'::jsonb,  -- [{nr, text, menge}]
  nachricht      text,                          -- Kundennachricht aus Billbee
  notiz          text,                          -- Marks Zusatz für Thomas
  sendungsnr     text,
  versandart     text,
  frist          date,
  status         text not null default 'entwurf' check (status in ('entwurf','neu','arbeit','versandt')),
  angelegt_am    timestamptz not null default now(),
  freigegeben_am timestamptz,
  geoeffnet_am   timestamptz,
  arbeit_am      timestamptz,
  versandt_am    timestamptz,
  geaendert_am   timestamptz not null default now()
);

create table if not exists public.werkstatt_dokument (
  auftrag_id bigint not null references public.werkstatt_auftrag(id) on delete cascade,
  art        text not null check (art in ('lieferschein','etikett')),
  dateiname  text,
  pdf        bytea not null,
  groesse    int,
  hochgeladen_am timestamptz not null default now(),
  primary key (auftrag_id, art)
);

alter table public.werkstatt_zugang   enable row level security;
alter table public.werkstatt_auftrag  enable row level security;
alter table public.werkstatt_dokument enable row level security;
revoke all on public.werkstatt_zugang, public.werkstatt_auftrag, public.werkstatt_dokument from anon, authenticated;

-- ---------- interne Hilfe ----------
create or replace function public.wz_rolle(p_token text)
returns text language sql stable security definer set search_path = public, extensions as $$
  select rolle from public.werkstatt_zugang
  where hash = encode(extensions.digest(coalesce(p_token,''), 'sha256'), 'hex');
$$;
revoke all on function public.wz_rolle(text) from public, anon, authenticated;

create or replace function public.wz_json(a public.werkstatt_auftrag)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(a) || jsonb_build_object(
    'hat_lieferschein', exists(select 1 from public.werkstatt_dokument d where d.auftrag_id = a.id and d.art = 'lieferschein'),
    'hat_etikett',      exists(select 1 from public.werkstatt_dokument d where d.auftrag_id = a.id and d.art = 'etikett'));
$$;
revoke all on function public.wz_json(public.werkstatt_auftrag) from public, anon, authenticated;

-- ---------- für beide ----------
create or replace function public.werkstatt_wer(p_token text)
returns text language sql stable security definer set search_path = public as $$
  select public.wz_rolle(p_token);
$$;

create or replace function public.werkstatt_liste(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r text := public.wz_rolle(p_token); res jsonb;
begin
  if r is null then raise exception 'kein_zugang'; end if;
  if r = 'mark' then
    -- PDFs 60 Tage nach dem Versand löschen, Aufträge bleiben
    delete from public.werkstatt_dokument d using public.werkstatt_auftrag a
      where d.auftrag_id = a.id and a.status = 'versandt' and a.versandt_am < now() - interval '60 days';
    select coalesce(jsonb_agg(public.wz_json(a) order by a.angelegt_am desc), '[]'::jsonb) into res
      from public.werkstatt_auftrag a
      where a.status <> 'versandt' or a.versandt_am > now() - interval '120 days';
  else
    select coalesce(jsonb_agg(public.wz_json(a) order by a.frist nulls last, a.freigegeben_am), '[]'::jsonb) into res
      from public.werkstatt_auftrag a
      where a.status in ('neu','arbeit') or (a.status = 'versandt' and a.versandt_am > now() - interval '14 days');
  end if;
  return res;
end $$;

create or replace function public.werkstatt_dokument_holen(p_token text, p_auftrag bigint, p_art text)
returns text language plpgsql security definer set search_path = public as $$
declare r text := public.wz_rolle(p_token); st text; b bytea;
begin
  if r is null then raise exception 'kein_zugang'; end if;
  select status into st from public.werkstatt_auftrag where id = p_auftrag;
  if st is null or (r = 'thomas' and st = 'entwurf') then raise exception 'nicht_gefunden'; end if;
  select pdf into b from public.werkstatt_dokument where auftrag_id = p_auftrag and art = p_art;
  if b is null then raise exception 'nicht_gefunden'; end if;
  return encode(b, 'base64');
end $$;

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

-- ---------- nur Thomas ----------
create or replace function public.werkstatt_geoeffnet(p_token text, p_auftrag bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.wz_rolle(p_token) is distinct from 'thomas' then return; end if;
  update public.werkstatt_auftrag set geoeffnet_am = now()
    where id = p_auftrag and geoeffnet_am is null and status <> 'entwurf';
end $$;

-- ---------- nur Mark ----------
create or replace function public.werkstatt_speichern(p_token text, p_daten jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare new_id bigint;
begin
  if public.wz_rolle(p_token) is distinct from 'mark' then raise exception 'kein_zugang'; end if;
  if coalesce(p_daten->>'referenz','') = '' then raise exception 'referenz_fehlt'; end if;
  insert into public.werkstatt_auftrag as a
    (referenz, kanal, lieferschein_nr, bestelldatum, kunde, adresse, artikel, nachricht, notiz, sendungsnr, versandart, frist)
  values (
    p_daten->>'referenz', p_daten->>'kanal', p_daten->>'lieferschein_nr', nullif(p_daten->>'bestelldatum','')::date,
    p_daten->>'kunde', p_daten->>'adresse', coalesce(p_daten->'artikel','[]'::jsonb), p_daten->>'nachricht',
    p_daten->>'notiz', p_daten->>'sendungsnr', p_daten->>'versandart', nullif(p_daten->>'frist','')::date)
  on conflict (referenz) do update set
    kanal = coalesce(excluded.kanal, a.kanal),
    lieferschein_nr = coalesce(excluded.lieferschein_nr, a.lieferschein_nr),
    bestelldatum = coalesce(excluded.bestelldatum, a.bestelldatum),
    kunde = coalesce(excluded.kunde, a.kunde),
    adresse = coalesce(excluded.adresse, a.adresse),
    artikel = case when excluded.artikel = '[]'::jsonb then a.artikel else excluded.artikel end,
    nachricht = coalesce(excluded.nachricht, a.nachricht),
    notiz = coalesce(excluded.notiz, a.notiz),
    sendungsnr = coalesce(excluded.sendungsnr, a.sendungsnr),
    versandart = coalesce(excluded.versandart, a.versandart),
    frist = coalesce(excluded.frist, a.frist),
    geaendert_am = now()
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.werkstatt_aendern(p_token text, p_auftrag bigint, p_notiz text, p_frist date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.werkstatt_auftrag;
begin
  if public.wz_rolle(p_token) is distinct from 'mark' then raise exception 'kein_zugang'; end if;
  update public.werkstatt_auftrag set notiz = nullif(p_notiz,''), frist = p_frist, geaendert_am = now()
    where id = p_auftrag returning * into a;
  return public.wz_json(a);
end $$;

create or replace function public.werkstatt_dokument_speichern(p_token text, p_auftrag bigint, p_art text, p_dateiname text, p_b64 text)
returns void language plpgsql security definer set search_path = public as $$
declare b bytea;
begin
  if public.wz_rolle(p_token) is distinct from 'mark' then raise exception 'kein_zugang'; end if;
  if p_art not in ('lieferschein','etikett') then raise exception 'nicht_erlaubt'; end if;
  b := decode(p_b64, 'base64');
  if length(b) > 5000000 then raise exception 'zu_gross'; end if;
  insert into public.werkstatt_dokument (auftrag_id, art, dateiname, pdf, groesse)
    values (p_auftrag, p_art, p_dateiname, b, length(b))
  on conflict (auftrag_id, art) do update set dateiname = excluded.dateiname, pdf = excluded.pdf,
    groesse = excluded.groesse, hochgeladen_am = now();
end $$;

create or replace function public.werkstatt_loeschen(p_token text, p_auftrag bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.wz_rolle(p_token) is distinct from 'mark' then raise exception 'kein_zugang'; end if;
  delete from public.werkstatt_auftrag where id = p_auftrag;
end $$;

-- Weckruf, damit das Gratisprojekt nicht pausiert (GitHub Action, 2x pro Woche)
create or replace function public.werkstatt_ping()
returns int language sql stable as $$ select 1 $$;

revoke all on function public.werkstatt_wer(text), public.werkstatt_liste(text),
  public.werkstatt_dokument_holen(text,bigint,text), public.werkstatt_status(text,bigint,text),
  public.werkstatt_geoeffnet(text,bigint), public.werkstatt_speichern(text,jsonb),
  public.werkstatt_aendern(text,bigint,text,date), public.werkstatt_dokument_speichern(text,bigint,text,text,text),
  public.werkstatt_loeschen(text,bigint), public.werkstatt_ping() from public;
grant execute on function public.werkstatt_wer(text), public.werkstatt_liste(text),
  public.werkstatt_dokument_holen(text,bigint,text), public.werkstatt_status(text,bigint,text),
  public.werkstatt_geoeffnet(text,bigint), public.werkstatt_speichern(text,jsonb),
  public.werkstatt_aendern(text,bigint,text,date), public.werkstatt_dokument_speichern(text,bigint,text,text,text),
  public.werkstatt_loeschen(text,bigint), public.werkstatt_ping() to anon, authenticated;
