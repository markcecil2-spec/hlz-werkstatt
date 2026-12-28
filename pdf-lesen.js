// Liest Billbee-PDFs (Sammel-Lieferschein + DHL/Post-Etiketten) und ordnet sie über die Referenz einander zu.
// Läuft komplett im Browser: pdf.js liest den Text, pdf-lib baut je Auftrag eigene PDFs.
(function () {
  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();

  // Textstücke einer Seite zu Zeilen gruppieren (y von oben nach unten, x von links nach rechts)
  function zeilen(items) {
    const its = items
      .filter((i) => clean(i.str))
      .map((i) => ({ str: clean(i.str), x: i.transform[4], y: i.transform[5], w: i.width || 0 }))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const out = [];
    for (const it of its) {
      const z = out.find((l) => Math.abs(l.y - it.y) < 2.5);
      if (z) z.items.push(it);
      else out.push({ y: it.y, items: [it] });
    }
    out.forEach((l) => {
      l.items.sort((a, b) => a.x - b.x);
      l.text = l.items.map((i) => i.str).join(" ");
    });
    return out.sort((a, b) => b.y - a.y);
  }
  const alle = (zs) => zs.flatMap((z) => z.items);
  // Wert rechts neben einer Beschriftung auf derselben Zeile
  function rechtsVon(zs, label, minX) {
    for (const z of zs) {
      const l = z.items.find((i) => i.str === label && (minX == null || i.x >= minX));
      if (l) {
        const v = z.items.filter((i) => i.x > l.x + 1).map((i) => i.str).join(" ");
        if (v) return { wert: clean(v), x: l.x, y: z.y };
      }
    }
    return null;
  }

  function istEtikett(text) {
    return /(Sendungsnummer|Shipment No|Sendungsref|Reference No\.)/i.test(text) && /(Leitcode|Routingcode|Abrechnungsnr|Billing No)/i.test(text);
  }
  function istLieferschein(zs) {
    const t = zs.map((z) => z.text).join(" ");
    return /Lieferschein/.test(t) && /\bReferenz\b/.test(t);
  }

  function leseEtikett(zs) {
    const text = zs.map((z) => z.text).join(" \n ");
    const ref = (text.match(/(?:Sendungsref\.?|Reference No\.?)\s*:?\s*\(?Y?\)?\s*(#?[A-Za-z0-9-]{3,})/i) || [])[1];
    let snr = (text.match(/Sendungsnummer\s*:?\s*\(00\)\s*(\d{10,})/i) || [])[1];
    if (snr) snr = "00" + snr; // so wie im Dateinamen und in der DHL-Sendungsverfolgung
    if (!snr) snr = (text.match(/Shipment No\.?\s*:?\s*([A-Z]{2}\s?\d[\d\s]{6,}\s?[A-Z]{2})/i) || [])[1];
    if (!snr) snr = (text.match(/\b([A-Z]{2}\d{9}[A-Z]{2})\b/) || [])[1];
    if (!snr) { const m = text.match(/\b([A-Z]{2})\s(\d{3})\s(\d{3})\s(\d{3})\s([A-Z]{2})\b/); if (m) snr = m.slice(1).join(""); }
    const kopf = zs.find((z) => /PAKET|WARENPOST|PÄCKCHEN|KLEINPAKET|BRIEF/i.test(z.text));
    const art = kopf ? clean(kopf.text.replace(/Deutsche Post/i, "")) : "Etikett";
    return { referenz: ref ? ref.trim() : null, sendungsnr: snr ? snr.replace(/\s+/g, "") : null, versandart: art };
  }

  // Kurzfassung für die Werkstatt: nur das, was Thomas zusätzlich zur Artikelnummer wissen muss
  // (Hakenfarbe, Farbe, Gravur …). Maße, die schon in der Nummer stecken, fallen weg.
  const FARBEN = /^(schwarz|weiß|weiss|braun|natur|anthrazit|grau|messing|silber|gold|kupfer|bronze|rot|blau|grün|gelb|black|white|brown|nature|oak|dark|light|dunkel|hell)\b/i;
  function kurzfassung(nr, zeilen) {
    if (!zeilen || !zeilen.length) return "";
    const imNr = (zahl) => new RegExp("(^|\\D)" + zahl + "(\\D|$)").test(nr);
    const teile = [];
    const titel = zeilen.join(" ");
    const hatHaken = /haken|hook/i.test(titel);
    const dazu = (t) => { t = clean(t); if (t && !teile.includes(t)) teile.push(t); };
    // 1) Etsy: Zeilen der Form "Schlüssel: Wert"
    const attr = zeilen.filter((z) => /^[^:]{2,40}:\s*\S/.test(z));
    for (const z of attr) {
      const m = z.match(/^([^:]{2,40}):\s*(.+)$/);
      const key = m[1].trim(), val = m[2].trim();
      if (/width|breite|größe|groesse|size|länge|laenge|length/i.test(key)) {
        const zahl = (val.match(/\d+/) || [])[0];
        if (zahl && imNr(zahl)) continue; // steht schon in der Nummer
        dazu(zahl && /^\d+$/.test(val) ? val + " cm" : val);
      } else if (/hakenfarbe|hook colou?r/i.test(key)) dazu("Haken " + val);
      else dazu(key.replace(/\s*\(.*?\)\s*/g, " ").trim() + " " + val);
    }
    // 2) Shopify: letzte Zeile wiederholt die Variante, z. B. "80 cm / Schwarz"
    if (!attr.length && zeilen.length > 1) {
      const letzte = zeilen[zeilen.length - 1];
      const davor = zeilen.slice(0, -1).join(" ");
      if (letzte.length <= 40 && davor.endsWith(letzte)) {
        for (let teil of letzte.split("/")) {
          teil = teil.trim();
          const cm = teil.match(/^(\d+)\s*cm$/i);
          if (cm && imNr(cm[1])) continue;
          if (/^(default title|standard)$/i.test(teil)) continue;
          dazu(hatHaken && FARBEN.test(teil) ? "Haken " + teil : teil);
        }
      }
    }
    return teile.join(" · ");
  }

  function leseLieferschein(zs) {
    const ref = rechtsVon(zs, "Referenz");
    const minX = ref ? ref.x - 5 : null;
    const nr = rechtsVon(zs, "Lieferschein", minX);
    const datum = rechtsVon(zs, "Bestelldatum", minX);
    const zahlart = rechtsVon(zs, "Zahlart", minX);
    const referenz = ref ? ref.wert : null;

    // Empfänger: Zeilen unter der Absenderzeile, links, bis zur Überschrift "Lieferschein"
    const absender = zs.find((z) => /HLZLaden\s*-/.test(z.text) || /-\s*\d{5}\s+\S+$/.test(z.text) && /straße|str\./i.test(z.text));
    const ueberschrift = zs.find((z) => z.items.some((i) => i.str === "Lieferschein" && (minX == null || i.x < minX - 20)));
    const adr = [];
    if (absender) {
      for (const z of zs) {
        if (z.y >= absender.y - 1) continue;
        if (ueberschrift && z.y <= ueberschrift.y + 1) break;
        if (nr && Math.abs(z.y - nr.y) < 3) break;
        const links = z.items.filter((i) => minX == null || i.x < minX - 20).map((i) => i.str).join(" ");
        if (links) adr.push(clean(links));
        if (adr.length >= 7) break;
      }
    }

    // Artikeltabelle
    const kopf = zs.find((z) => z.items.some((i) => i.str === "Pos") && z.items.some((i) => i.str === "Anzahl"));
    const artikel = [];
    let ende = null;
    if (kopf) {
      const colX = (n) => (kopf.items.find((i) => i.str === n) || {}).x;
      const nummerX = colX("Nummer"), artikelX = colX("Artikel"), anzahlX = colX("Anzahl");
      ende = zs.find((z) => z.y < kopf.y && (/^Nachrichten\b/.test(z.text) || /^Vielen Dank/.test(z.text)));
      let akt = null, letzteY = kopf.y;
      for (const z of zs) {
        if (z.y >= kopf.y - 1) continue;
        if (ende && z.y <= ende.y + 1) break;
        // Große Lücke = Tabelle zu Ende. Sonst rutscht bei zweiseitigen Lieferscheinen die Fußzeile in die letzte Zeile.
        if (letzteY - z.y > 45) break;
        letzteY = z.y;
        const pos = z.items.find((i) => i.x < nummerX - 4 && /^\d{1,3}$/.test(i.str));
        if (pos) {
          akt = { nr: "", text: [], zeilen: [], menge: "" };
          artikel.push(akt);
        }
        if (!akt) continue;
        const zeile = [];
        for (const i of z.items) {
          if (i === pos) continue;
          if (i.x >= anzahlX - 30 && /^\d+([.,]\d+)?$/.test(i.str)) akt.menge = i.str.replace(/,00$/, "").replace(",", ".");
          else if (i.x >= artikelX - 4) { akt.text.push(i.str); zeile.push(i.str); }
          else if (i.x >= nummerX - 4) akt.nr += (akt.nr ? " " : "") + i.str;
        }
        if (zeile.length) akt.zeilen.push(clean(zeile.join(" ")));
      }
    }
    const art = artikel
      .map((a) => ({ nr: clean(a.nr), text: clean(a.text.join(" ")), menge: a.menge || "1", kurz: kurzfassung(clean(a.nr), a.zeilen) }))
      .filter((a) => a.text && !(/^(Discount|Rabatt)\b/i.test(a.text) && !a.nr) && !/^(Versand|Shipping)\b/i.test(a.text));

    // Kundennachrichten
    const nachrichten = [];
    const nk = zs.find((z) => /^Nachrichten\b/.test(z.text));
    if (nk) {
      const dank = zs.find((z) => z.y < nk.y && /^Vielen Dank/.test(z.text));
      const teil = zs.filter((z) => z.y < nk.y - 1 && (!dank || z.y > dank.y + 1)).map((z) => z.text).join(" ");
      const stuecke = clean(teil).split(/(?=\b\d{2}\.\d{2}\.\s+[^:]{1,60}:)/);
      for (const s of stuecke) {
        const t = clean(s.replace(/^\d{2}\.\d{2}\.\s+[^:]{1,60}:\s*/, ""));
        if (t) nachrichten.push(t);
      }
    }

    const z = zahlart ? zahlart.wert : "";
    const kanal = /etsy/i.test(z) ? "Etsy" : /ebay/i.test(z) ? "eBay" : referenz && referenz.startsWith("#") ? "Shopify" : z ? "Shop" : "";
    let bestelldatum = null;
    if (datum) {
      const m = datum.wert.match(/(\d{2})\.(\d{2})\.(\d{4})/);
      if (m) bestelldatum = `${m[3]}-${m[2]}-${m[1]}`;
    }
    return {
      referenz,
      lieferschein_nr: nr ? nr.wert : null,
      bestelldatum,
      kanal,
      kunde: adr[0] || null,
      adresse: adr.join("\n") || null,
      artikel: art,
      nachricht: nachrichten.join("\n\n") || null,
    };
  }

  // Hauptfunktion: Dateien rein, Aufträge raus
  async function leseDateien(files, fortschritt) {
    const quellen = []; // {name, bytes}
    const lieferscheine = []; // {daten, seiten:[{q, p}]}
    const etiketten = []; // {daten, q, p, name}
    const unbekannt = [];
    for (const f of files) {
      if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) { unbekannt.push(f.name + " (keine PDF)"); continue; }
      const bytes = new Uint8Array(await f.arrayBuffer());
      const q = quellen.push({ name: f.name, bytes }) - 1;
      const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      let letzterLS = null;
      for (let p = 1; p <= doc.numPages; p++) {
        if (fortschritt) fortschritt(`${f.name}: Seite ${p} von ${doc.numPages}`);
        const page = await doc.getPage(p);
        const tc = await page.getTextContent();
        const zs = zeilen(tc.items);
        const text = zs.map((z) => z.text).join(" ");
        if (istLieferschein(zs)) {
          letzterLS = { daten: leseLieferschein(zs), seiten: [{ q, p: p - 1 }] };
          lieferscheine.push(letzterLS);
        } else if (istEtikett(text)) {
          etiketten.push({ daten: leseEtikett(zs), q, p: p - 1, name: f.name });
          letzterLS = null;
        } else if (letzterLS) {
          // Folgeseite eines langen Lieferscheins
          letzterLS.seiten.push({ q, p: p - 1 });
          const extra = leseLieferschein(zs);
          if (extra.artikel.length) letzterLS.daten.artikel.push(...extra.artikel);
          if (extra.nachricht) letzterLS.daten.nachricht = [letzterLS.daten.nachricht, extra.nachricht].filter(Boolean).join("\n\n");
        } else {
          unbekannt.push(`${f.name}, Seite ${p}${text ? "" : " (kein Text lesbar)"}`);
        }
      }
    }
    // Zuordnen über die Referenz
    const norm = (r) => String(r || "").replace(/^#/, "").replace(/\s+/g, "").toLowerCase();
    const auftraege = lieferscheine.map((ls) => ({ ...ls.daten, _ls: ls.seiten, _et: null }));
    const ohneLS = [];
    for (const e of etiketten) {
      const a = e.daten.referenz && auftraege.find((x) => norm(x.referenz) === norm(e.daten.referenz) && !x._et);
      if (a) {
        a._et = { q: e.q, p: e.p, name: e.name };
        a.sendungsnr = e.daten.sendungsnr;
        a.versandart = e.daten.versandart;
      } else ohneLS.push(e);
    }
    return { quellen, auftraege, etikettenOhneLieferschein: ohneLS, unbekannt };
  }

  // Seiten aus den Quell-PDFs in ein neues PDF kopieren → base64
  const cache = new Map();
  async function baue(quellen, seiten) {
    const { PDFDocument } = PDFLib;
    const neu = await PDFDocument.create();
    for (const s of seiten) {
      let src = cache.get(quellen[s.q]);
      if (!src) { src = await PDFDocument.load(quellen[s.q].bytes, { ignoreEncryption: true }); cache.set(quellen[s.q], src); }
      const [kopie] = await neu.copyPages(src, [s.p]);
      neu.addPage(kopie);
    }
    const bytes = await neu.save();
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  window.PdfLesen = { leseDateien, baue, _zeilen: zeilen, _leseLieferschein: leseLieferschein, _leseEtikett: leseEtikett };
})();
