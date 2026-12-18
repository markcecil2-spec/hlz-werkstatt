-- HLZ Werkstatt: Nachlieferungen / Reklamationen (Fotos vom Kunden, Grund, Bezug zur Bestellung)
-- Einmal im Supabase SQL Editor ausführen (nach schema.sql und update-status.sql). Kann erneut ausgeführt werden.

alter table public.werkstatt_auftrag add column if not exists art   text not null default 'auftrag';
alter table public.werkstatt_auftrag add column if not exists grund text;   -- Teil fehlt / Beschädigt / Falsch geliefert / Sonstiges
alter table public.werkstatt_auftrag add column if not exists bezug text;   -- Referenz der ursprünglichen Bestellung
alter table public.werkstatt_auftrag drop constraint if exists werkstatt_auftrag_art_check;
alter table public.werkstatt_auftrag add constraint werkstatt_auftrag_art_check check (art in ('auftrag','nachlieferung'));

-- Dokumente: zusätzlich bis zu 4 Kundenfotos (JPEG, vom Browser verkleinert)
alter table public.werkstatt_dokument drop constraint if exists werkstatt_dokument_art_check;
alter table public.werkstatt_dokument add constraint werkstatt_dokument_art_check
  check (art in ('lieferschein','etikett','foto1','foto2','foto3','foto4'));

create or replace function public.wz_json(a public.werkstatt_auftrag)
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(a) || jsonb_build_object(
    'hat_lieferschein', exists(select 1 from public.werkstatt_dokument d where d.auftrag_id = a.id and d.art = 'lieferschein'),
    'hat_etikett',      exists(select 1 from public.werkstatt_dokument d where d.auftrag_id = a.id and d.art = 'etikett'),
    'fotos', (select coalesce(jsonb_agg(d.art order by d.art), '[]'::jsonb) from public.werkstatt_dokument d where d.auftrag_id = a.id and d.art like 'foto%'));
$$;
revoke all on function public.wz_json(public.werkstatt_auftrag) from public, anon, authenticated;

create or replace function public.werkstatt_speichern(p_token text, p_daten jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare new_id bigint;
begin
  if public.wz_rolle(p_token) is distinct from 'mark' then raise exception 'kein_zugang'; end if;
  if coalesce(p_daten->>'referenz','') = '' then raise exception 'referenz_fehlt'; end if;
  insert into public.werkstatt_auftrag as a
    (referenz, kanal, lieferschein_nr, bestelldatum, kunde, adresse, artikel, nachricht, notiz, sendungsnr, versandart, frist, art, grund, bezug)
  values (
    p_daten->>'referenz', p_daten->>'kanal', p_daten->>'lieferschein_nr', nullif(p_daten->>'bestelldatum','')::date,
    p_daten->>'kunde', p_daten->>'adresse', coalesce(p_daten->'artikel','[]'::jsonb), p_daten->>'nachricht',
    p_daten->>'notiz', p_daten->>'sendungsnr', p_daten->>'versandart', nullif(p_daten->>'frist','')::date,
    coalesce(nullif(p_daten->>'art',''), 'auftrag'), p_daten->>'grund', p_daten->>'bezug')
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
    grund = coalesce(excluded.grund, a.grund),
    bezug = coalesce(excluded.bezug, a.bezug),
    geaendert_am = now()
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.werkstatt_dokument_speichern(p_token text, p_auftrag bigint, p_art text, p_dateiname text, p_b64 text)
returns void language plpgsql security definer set search_path = public as $$
declare b bytea;
begin
  if public.wz_rolle(p_token) is distinct from 'mark' then raise exception 'kein_zugang'; end if;
  if p_art not in ('lieferschein','etikett','foto1','foto2','foto3','foto4') then raise exception 'nicht_erlaubt'; end if;
  b := decode(p_b64, 'base64');
  if length(b) > 5000000 then raise exception 'zu_gross'; end if;
  insert into public.werkstatt_dokument (auftrag_id, art, dateiname, pdf, groesse)
    values (p_auftrag, p_art, p_dateiname, b, length(b))
  on conflict (auftrag_id, art) do update set dateiname = excluded.dateiname, pdf = excluded.pdf,
    groesse = excluded.groesse, hochgeladen_am = now();
end $$;
