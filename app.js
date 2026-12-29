// HLZ Werkstatt – Mark lädt Billbee-PDFs hoch, Thomas druckt und meldet "In Arbeit" / "Verschickt".
(function () {
  "use strict";
  const CFG = window.WERKSTATT_CONFIG || {};
  const $ = (s, r = document) => r.querySelector(s);
  const main = $("#main");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const IC = {
    up: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>',
    print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
    tag: '<path d="M3 12V3h9l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    hammer: '<path d="m14 6 4 4M3 21l9-9M12 4l6 6-3 3-6-6z"/>',
    truck: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6z"/>',
    chev: '<path d="m9 5 7 7-7 7"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    back: '<path d="M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  };
  const ic = (n, c = "ic") => `<svg class="${c}" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
  const ST = { entwurf: "Entwurf", neu: "Neu", arbeit: "In Arbeit", versandt: "Verschickt" };
  const pill = (s) => `<span class="pill p-${s}"><i></i>${ST[s] || s}</span>`;
  const heute = () => new Date().toISOString().slice(0, 10);
  const plusTage = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const fmtD = (iso) => (iso ? new Date(String(iso).slice(0, 10) + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) : "–");
  function wann(ts) {
    if (!ts) return "";
    const d = new Date(ts), jetzt = new Date();
    const zeit = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    const tage = Math.round((new Date(jetzt.toDateString()) - new Date(d.toDateString())) / 864e5);
    if (tage === 0) return "heute " + zeit;
    if (tage === 1) return "gestern " + zeit;
    return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + " " + zeit;
  }
  const ort = (a) => { const z = String(a.adresse || "").split("\n").filter(Boolean); const plz = z.find((x) => /\b\d{4,5}\b/.test(x)); return plz || z[z.length - 1] || ""; };
  const menge = (x) => (x.menge && x.menge !== "1" ? x.menge + " × " : "");
  const titel = (a, list) => {
    const art = list || a.artikel || [];
    if (!art.length) return a.referenz;
    const erst = art[0];
    const kurz = (erst.nr || erst.text.split(/[,|–-]/)[0]).trim();
    return menge(erst) + kurz + (art.length > 1 ? ` + ${art.length - 1} weitere` : "");
  };
  function toast(t, undo) {
    const el = $("#toast");
    el.textContent = t;
    if (undo) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "toast-btn"; b.textContent = undo.label;
      b.onclick = () => { el.classList.remove("on", "act"); undo.fn(); };
      el.append(" ", b);
    }
    el.classList.toggle("act", !!undo);
    el.classList.add("on");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("on", "act"), undo ? 15000 : 3800);
  }

  // ---------- Zugang aus dem Link (#m=… für Mark, #t=… für Thomas) ----------
  const hash = new URLSearchParams(location.hash.slice(1));
  let token = hash.get("m") || hash.get("t");
  try {
    if (token) localStorage.setItem("werkstattToken", token);
    else token = localStorage.getItem("werkstattToken");
  } catch (_) {}

  // ---------- Verbindung ----------
  const testmodus = !CFG.SUPABASE_URL;
  async function rpc(fn, args) {
    if (testmodus) return Test.rpc(fn, args);
    const h = { apikey: CFG.SUPABASE_KEY, "Content-Type": "application/json" };
    if (/^eyJ/.test(CFG.SUPABASE_KEY)) h.Authorization = "Bearer " + CFG.SUPABASE_KEY;
    const r = await fetch(`${CFG.SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: h, body: JSON.stringify({ p_token: token, ...args }) });
    const t = await r.text();
    let j = null;
    try { j = t ? JSON.parse(t) : null; } catch (_) {}
    if (!r.ok) {
      const msg = (j && (j.message || j.hint)) || t || "HTTP " + r.status;
      throw new Error(msg);
    }
    return j;
  }
  function fehlerText(e) {
    const m = String((e && e.message) || e);
    if (/kein_zugang/.test(m)) return "Dieser Link ist nicht (mehr) gültig.";
    if (/nicht_gefunden/.test(m)) return "Nicht gefunden – vielleicht wurde der Auftrag gelöscht.";
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "Keine Verbindung. Bitte Internet prüfen und nochmal versuchen.";
    return "Fehler: " + m;
  }

  // Testmodus: alles nur im Browser, für die Entwicklung
  const Test = {
    docs: new Map(),
    load() { try { return JSON.parse(localStorage.getItem("werkstattTest") || "[]"); } catch (_) { return []; } },
    save(a) { try { localStorage.setItem("werkstattTest", JSON.stringify(a)); } catch (_) {} },
    rolle(t) { return t === "mark-test" ? "mark" : t === "thomas-test" ? "thomas" : null; },
    async rpc(fn, a) {
      const r = this.rolle(a && a.p_token !== undefined ? a.p_token : token);
      if (fn === "werkstatt_wer") return r;
      if (!r) throw new Error("kein_zugang");
      let L = this.load();
      const mit = (x) => ({ ...x, hat_lieferschein: this.docs.has(x.id + ":lieferschein"), hat_etikett: this.docs.has(x.id + ":etikett"), fotos: ["foto1", "foto2", "foto3", "foto4"].filter((k) => this.docs.has(x.id + ":" + k)) });
      const jetzt = new Date().toISOString();
      if (fn === "werkstatt_liste") return (r === "mark" ? L : L.filter((x) => x.status !== "entwurf")).map(mit);
      if (fn === "werkstatt_speichern") {
        if (r !== "mark") throw new Error("kein_zugang");
        const d = a.p_daten; let x = L.find((y) => y.referenz === d.referenz);
        if (!x) { x = { id: Date.now() % 1e9 + L.length, status: "entwurf", angelegt_am: jetzt }; L.unshift(x); }
        Object.assign(x, d, { geaendert_am: jetzt }); this.save(L); return x.id;
      }
      if (fn === "werkstatt_dokument_speichern") { this.docs.set(a.p_auftrag + ":" + a.p_art, a.p_b64); return null; }
      if (fn === "werkstatt_dokument_holen") { const b = this.docs.get(a.p_auftrag + ":" + a.p_art); if (!b) throw new Error("nicht_gefunden"); return b; }
      const x = L.find((y) => y.id === a.p_auftrag); if (!x) throw new Error("nicht_gefunden");
      if (fn === "werkstatt_status") {
        x.status = a.p_status;
        if (a.p_status === "neu") x.freigegeben_am = x.freigegeben_am || jetzt;
        if (a.p_status === "arbeit") x.arbeit_am = jetzt;
        x.versandt_am = a.p_status === "versandt" ? jetzt : null;
        this.save(L); return mit(x);
      }
      if (fn === "werkstatt_geoeffnet") { if (r === "thomas" && !x.geoeffnet_am) { x.geoeffnet_am = jetzt; this.save(L); } return null; }
      if (fn === "werkstatt_aendern") { x.notiz = a.p_notiz; x.frist = a.p_frist; this.save(L); return mit(x); }
      if (fn === "werkstatt_loeschen") { this.save(L.filter((y) => y !== x)); return null; }
      throw new Error("unbekannt: " + fn);
    },
  };

  // ---------- Zustand ----------
  const S = { rolle: null, liste: [], filter: "offen", offen: null, confirm: null, gedruckt: {}, fund: null, arbeitet: false, entwurf: {}, loeschArmed: null, zuletzt: null, nach: null, foto: {} };
  const byId = (id) => S.liste.find((x) => x.id === id);

  async function laden(still) {
    try {
      S.liste = (await rpc("werkstatt_liste", {})) || [];
      S.zuletzt = new Date();
      $("#sync").textContent = "Stand " + S.zuletzt.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      render();
    } catch (e) {
      if (!still) zeigeFehler(fehlerText(e));
      else $("#sync").textContent = "Keine Verbindung";
    }
  }
  function zeigeFehler(t) { main.innerHTML = `<div class="hint bad">${ic("info")}<div>${esc(t)}</div></div>`; }

  // ---------- PDF öffnen ----------
  async function oeffnePdf(id, art) {
    const fenster = window.open("", "_blank"); // sofort öffnen, sonst blockiert der Browser
    try {
      if (fenster) fenster.document.write("<p style='font:16px sans-serif;padding:20px'>PDF wird geladen …</p>");
      const b64 = await rpc("werkstatt_dokument_holen", { p_auftrag: id, p_art: art });
      const bin = atob(String(b64).replace(/\s/g, ""));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      if (fenster) fenster.location.href = url;
      else { const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.download = `${art}-${id}.pdf`; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
      return true;
    } catch (e) {
      if (fenster) fenster.close();
      toast(fehlerText(e));
      return false;
    }
  }

  // ================= MARK =================
  function renderMark() {
    const n = (k) => S.liste.filter((o) => o.status === k).length;
    const entwuerfe = S.liste.filter((o) => o.status === "entwurf");
    const list = S.liste.filter((o) => o.status !== "entwurf").filter((o) => S.filter === "alle" || (S.filter === "offen" ? o.status !== "versandt" : o.status === "versandt"));
    main.innerHTML = `
    ${testmodus ? `<div class="hint">${ic("info")}<div><b>Testmodus:</b> noch keine Verbindung zu Supabase. Alles bleibt nur in diesem Browser.</div></div>` : ""}
    <div class="pagehead"><h1>Werkstatt Thomas</h1><div class="sub">Was Thomas gerade hat und was schon raus ist.</div></div>
    <div class="stats">
      <div class="stat s-neu"><span class="bx p-neu">${ic("inbox")}</span><div><b>${n("neu")}</b><span>noch nicht angefangen</span></div></div>
      <div class="stat s-arbeit"><span class="bx p-arbeit">${ic("hammer")}</span><div><b>${n("arbeit")}</b><span>in Arbeit</span></div></div>
      <div class="stat s-versandt"><span class="bx p-versandt">${ic("truck")}</span><div><b>${n("versandt")}</b><span>verschickt</span></div></div>
    </div>
    <div class="card">
      <div class="row spread"><h2>Neue Unterlagen aus Billbee</h2><span class="muted small">Lieferscheine (Sammel-PDF) und Etiketten zusammen reinziehen</span></div>
      ${S.fund ? fundHtml() : `<label class="drop" id="drop">${ic("up")}<b>PDFs hier reinziehen oder antippen</b><span>Die App ordnet Lieferschein und Etikett über die Bestellnummer zu.</span><input type="file" id="datei" accept="application/pdf,.pdf" multiple aria-label="PDFs auswählen"></label>`}
      <div id="fortschritt" class="muted small" aria-live="polite"></div>
    </div>
    ${S.nach ? nachFormHtml() : `<div class="card"><div class="row spread"><div><h2>Beschwerde / Nachlieferung</h2><div class="muted small">Etwas fehlt oder kam kaputt an? Thomas liefert nach.</div></div><button class="btn-main" data-nach-neu="1">${ic("back")} Nachlieferung anlegen</button></div></div>`}
    ${entwuerfe.length ? `<div class="card"><div class="row spread"><h2>Entwürfe – Thomas sieht sie noch nicht</h2><button class="btn-main" data-freigabe-alle="1">${ic("check")} Alle an Thomas geben</button></div><div class="list">${entwuerfe.map(liMark).join("")}</div></div>` : ""}
    ${S.nachFreigabe ? bescheidHtml() : ""}
    <div class="card">
      <div class="row spread"><h2>Aufträge bei Thomas</h2>
        <div class="filters" role="group" aria-label="Filter">${[["offen", "Offen"], ["versandt", "Verschickt"], ["alle", "Alle"]].map(([k, l]) => `<button data-filter="${k}" aria-pressed="${S.filter === k}">${l}</button>`).join("")}</div></div>
      <div class="list">${list.map(liMark).join("") || `<div class="muted">${S.filter === "versandt" ? "Noch nichts verschickt." : "Gerade nichts offen."}</div>`}</div>
    </div>`;
    verbindeDrop();
  }

  function liMark(o) {
    const auf = S.offen === o.id;
    const nach = istNach(o);
    const fehlt = [!nach && !o.hat_lieferschein && "Lieferschein", !o.hat_etikett && "Etikett"].filter(Boolean);
    const info =
      o.status === "entwurf" ? "noch nicht freigegeben"
      : o.status === "neu" ? (o.geoeffnet_am ? "Thomas hat es angesehen " + wann(o.geoeffnet_am) : "an Thomas " + wann(o.freigegeben_am) + " · noch nicht geöffnet")
      : o.status === "arbeit" ? "in Arbeit seit " + wann(o.arbeit_am)
      : "verschickt " + wann(o.versandt_am);
    const spaet = o.frist && o.status !== "versandt" && o.frist < heute();
    let det = "";
    if (auf) {
      const armed = S.loeschArmed === o.id;
      det = `<div class="ldet">
        ${o.nachricht || o.notiz ? `<div class="extras">${o.nachricht ? `<b>Nachricht vom Kunden</b><p>${esc(o.nachricht)}</p>` : ""}${o.notiz ? `<b style="margin-top:.4rem">Deine Notiz für Thomas</b><p>${esc(o.notiz)}</p>` : ""}</div>` : ""}
        ${fotoHtml(o)}
        <ul class="artl">${(fuerThomas(o) ? thomasArtikel(o) : (o.artikel || [])).map((x) => `<li>${esc(menge(x))}<b>${esc(x.nr)}</b> ${esc(x.text)}</li>`).join("")}</ul>
        ${fuerThomas(o) && (o.artikel || []).length > thomasArtikel(o).length ? `<div class="muted small">+ ${(o.artikel || []).length - thomasArtikel(o).length} weitere${(o.artikel || []).length - thomasArtikel(o).length > 1 ? "" : "r"} Artikel machst du selbst: ${esc((o.artikel || []).filter((x) => !istThomas(x)).map((x) => x.nr || x.text.slice(0, 30)).join(", "))}</div>` : ""}
        <dl class="kv"><dt>Kunde</dt><dd>${esc(String(o.adresse || o.kunde || "").replace(/\n/g, ", "))}</dd>
          <dt>${nach ? "Zur Bestellung" : "Bestellung"}</dt><dd>${nach ? esc(o.bezug || "") + " · " + esc(o.grund || "") : esc(o.referenz) + " · " + esc(o.kanal || "") + (o.bestelldatum ? " · " + fmtD(o.bestelldatum) : "")}</dd>
          ${o.sendungsnr ? `<dt>Sendung</dt><dd>${esc(o.versandart || "")} · <a href="${trackingUrl(o.sendungsnr)}" target="_blank" rel="noopener">${esc(o.sendungsnr)}</a></dd>` : ""}</dl>
        <div class="row">
          ${nach ? "" : `<button data-pdf="lieferschein" data-id="${o.id}" ${o.hat_lieferschein ? "" : "disabled"}>${ic("doc")} Lieferschein</button>`}
          <button data-pdf="etikett" data-id="${o.id}" ${o.hat_etikett ? "" : "disabled"}>${ic("tag")} Etikett</button>
          ${nach ? `<label class="btn small" title="Etikett aus Billbee nachreichen">${ic("up")} ${o.hat_etikett ? "Etikett ersetzen" : "Etikett hinzufügen"}<input type="file" accept="application/pdf,.pdf" data-etikett-nach="${o.id}" hidden></label>` : ""}
        </div>
        <div class="fields">
          <label>${nach ? "Was Thomas nachliefern soll" : "Notiz für Thomas"}<textarea class="f" id="notiz-${o.id}" rows="2" placeholder="z. B. Dübel beilegen">${esc(o.notiz || "")}</textarea></label>
          <label>Raus bis<input class="f" type="date" id="frist-${o.id}" value="${esc(o.frist || "")}"></label>
        </div>
        <div class="row">
          <button class="btn-main" data-aendern="${o.id}">Speichern</button>
          <label class="small muted" style="display:flex;gap:6px;align-items:center">Status
            <select class="f" style="width:auto" data-setstatus="${o.id}">${Object.entries(ST).map(([k, l]) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <button class="btn-bad ${armed ? "armed" : ""}" data-loeschen="${o.id}">${armed ? "Wirklich löschen?" : "Löschen"}</button>
        </div>
      </div>`;
    }
    return `<div class="li s-${o.status}${nach ? " nach" : ""}"><button class="lsum" data-auf="${o.id}" aria-expanded="${auf}">
      <span class="t">${nach ? `<span class="nachtag">NACHLIEFERUNG</span> <span class="mono muted">${esc(o.bezug || o.referenz)}</span> ${esc(o.grund || "")}` : `<span class="mono muted">${esc(o.referenz)}</span> ${esc(titel(o, fuerThomas(o) ? thomasArtikel(o) : null))}`}</span>${pill(o.status)}
      <span class="s">${esc(o.kunde || "")}${ort(o) ? ", " + esc(ort(o)) : ""} · ${o.frist ? `<span style="${spaet ? "color:var(--bad);font-weight:600" : ""}">raus bis ${fmtD(o.frist)}</span> · ` : ""}${esc(info)}${o.nachricht && !nach ? " · <b style='color:var(--walnut)'>Kundenwunsch</b>" : ""}${!fuerThomas(o) ? " · <b style='color:var(--warn)'>nicht für Thomas</b>" : ""}${fehlt.length ? ` · <b style="color:var(--bad)">${fehlt.join(" + ")} fehlt</b>` : ""}</span>
    </button>${det}</div>`;
  }
  function trackingUrl(nr) {
    return /^[A-Z]{2}\d+[A-Z]{2}$/.test(nr)
      ? "https://www.deutschepost.de/de/s/sendungsverfolgung.html?piececode=" + encodeURIComponent(nr)
      : "https://www.dhl.de/de/privatkunden/pakete-empfangen/verfolgen.html?piececode=" + encodeURIComponent(nr);
  }

  // ---------- Upload ----------
  function verbindeDrop() {
    const d = $("#drop"); if (!d) return;
    ["dragenter", "dragover"].forEach((ev) => d.addEventListener(ev, (e) => { e.preventDefault(); d.classList.add("over"); }));
    ["dragleave", "drop"].forEach((ev) => d.addEventListener(ev, () => d.classList.remove("over")));
    d.addEventListener("drop", (e) => { e.preventDefault(); verarbeite([...e.dataTransfer.files]); });
    $("#datei").addEventListener("change", (e) => verarbeite([...e.target.files]));
  }
  async function verarbeite(files) {
    if (!files.length) return;
    if (!window.pdfjsLib || !window.PDFLib) { toast("PDF-Werkzeuge nicht geladen – Seite neu laden."); return; }
    const fp = $("#fortschritt");
    try {
      const erg = await PdfLesen.leseDateien(files, (t) => { if (fp) fp.textContent = "Lese " + t; });
      const vorhanden = new Map(S.liste.map((o) => [o.referenz, o]));
      erg.auftraege.forEach((a) => { a._vorhanden = vorhanden.get(a.referenz) || null; a.frist = (a._vorhanden && a._vorhanden.frist) || Arbeitstage.plusArbeitstage(a.bestelldatum || new Date(), 5); a.notiz = (a._vorhanden && a._vorhanden.notiz) || ""; a._mit = true; });
      S.fund = erg;
      render();
    } catch (e) {
      console.error(e);
      if (fp) fp.textContent = "";
      toast("Die PDFs konnten nicht gelesen werden: " + (e.message || e));
    }
  }
  function fundHtml() {
    const f = S.fund;
    const a = f.auftraege;
    const warn = [];
    if (f.etikettenOhneLieferschein.length) warn.push(`${f.etikettenOhneLieferschein.length} Etikett(en) ohne passenden Lieferschein: ${f.etikettenOhneLieferschein.map((e) => esc(e.daten.referenz || e.name)).join(", ")}`);
    if (f.unbekannt.length) warn.push(`Nicht erkannt: ${f.unbekannt.map(esc).join(", ")}`);
    return `
      ${warn.length ? `<div class="hint">${ic("info")}<div>${warn.join("<br>")}</div></div>` : ""}
      ${a.length ? `<div class="muted small">${a.length} ${a.length > 1 ? "Aufträge" : "Auftrag"} gefunden. Kurz prüfen, bei Bedarf Notiz ergänzen, dann an Thomas geben.</div>` : `<div class="hint bad">${ic("info")}<div>Kein Lieferschein erkannt. Bitte die Lieferschein-PDF aus Billbee mit reinziehen.</div></div>`}
      <div class="found">${a.map((x, i) => `
        <div class="fa ${!x._et || !x.referenz ? "warn" : ""}">
          <div class="fa-head"><b>${esc(titel(x))}</b><label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-mit="${i}" ${x._mit ? "checked" : ""}> übernehmen</label></div>
          <div class="muted small">${esc(x.referenz || "Referenz fehlt")} · ${esc(x.kanal || "")} · ${esc(x.kunde || "")}${ort(x) ? ", " + esc(ort(x)) : ""}</div>
          <ul class="artl">${x.artikel.map((y) => `<li${istThomas(y) ? "" : " class=\"muted\""}>${esc(menge(y))}<b>${esc(y.nr)}</b> ${esc(y.text)}${istThomas(y) ? "" : " <i>(macht Mark)</i>"}</li>`).join("")}</ul>
          ${x.nachricht ? `<div class="extras"><b>Nachricht vom Kunden</b><p>${esc(x.nachricht)}</p></div>` : ""}
          <div class="chips">
            <span class="chip ok">${ic("check")} Lieferschein${x._ls.length > 1 ? ` (${x._ls.length} Seiten)` : ""}</span>
            ${x._et ? `<span class="chip ok">${ic("check")} Etikett · ${esc(x.versandart)}</span>` : `<span class="chip no">${ic("x")} Etikett fehlt</span>`}
            ${x._vorhanden ? `<span class="chip q">schon vorhanden – wird aktualisiert</span>` : ""}
          </div>
          <div class="fields">
            <label>Notiz für Thomas<textarea class="f" data-fnotiz="${i}" rows="2" placeholder="z. B. Dübel beilegen, extra gut verpacken">${esc(x.notiz)}</textarea></label>
            <label title="Vorschlag: 5 Arbeitstage ab Bestelldatum, änderbar">Raus bis (5 Arbeitstage)<input class="f" type="date" data-ffrist="${i}" value="${esc(x.frist)}"></label>
          </div>
        </div>`).join("")}</div>
      <div class="row">
        ${a.length ? `<button class="btn-main" id="fundGo" ${S.arbeitet ? "disabled" : ""}>${ic("check")} An Thomas geben</button><button id="fundEntwurf" ${S.arbeitet ? "disabled" : ""}>Nur speichern</button>` : ""}
        <button id="fundWeg" ${S.arbeitet ? "disabled" : ""}>Verwerfen</button>
      </div>`;
  }
  async function fundSpeichern(freigeben) {
    const f = S.fund;
    // Eingaben übernehmen
    document.querySelectorAll("[data-fnotiz]").forEach((el) => (f.auftraege[+el.dataset.fnotiz].notiz = el.value.trim()));
    document.querySelectorAll("[data-ffrist]").forEach((el) => (f.auftraege[+el.dataset.ffrist].frist = el.value));
    const auswahl = f.auftraege.filter((x) => x._mit && x.referenz);
    if (!auswahl.length) { toast("Nichts ausgewählt."); return; }
    S.arbeitet = true; render();
    const fp = () => $("#fortschritt");
    const neueRefs = [];
    try {
      let n = 0;
      for (const x of auswahl) {
        n++;
        if (fp()) fp().textContent = `Speichere ${n} von ${auswahl.length}: ${x.referenz}`;
        const daten = { referenz: x.referenz, kanal: x.kanal, lieferschein_nr: x.lieferschein_nr, bestelldatum: x.bestelldatum, kunde: x.kunde, adresse: x.adresse, artikel: x.artikel, nachricht: x.nachricht, notiz: x.notiz || null, sendungsnr: x.sendungsnr || null, versandart: x.versandart || null, frist: x.frist || null };
        const id = await rpc("werkstatt_speichern", { p_daten: daten });
        if (x.notiz === "" && x._vorhanden && x._vorhanden.notiz) await rpc("werkstatt_aendern", { p_auftrag: id, p_notiz: "", p_frist: x.frist || null });
        const ls = await PdfLesen.baue(f.quellen, x._ls);
        await rpc("werkstatt_dokument_speichern", { p_auftrag: id, p_art: "lieferschein", p_dateiname: `Lieferschein ${x.referenz}.pdf`, p_b64: ls });
        if (x._et) {
          const et = await PdfLesen.baue(f.quellen, [x._et]);
          await rpc("werkstatt_dokument_speichern", { p_auftrag: id, p_art: "etikett", p_dateiname: x._et.name, p_b64: et });
        }
        if (freigeben && (!x._vorhanden || x._vorhanden.status === "entwurf")) await rpc("werkstatt_status", { p_auftrag: id, p_status: "neu" });
        if (fuerThomas(x)) neueRefs.push(titel(x, thomasArtikel(x)));
      }
      S.fund = null;
      if (freigeben && neueRefs.length) { S.nachFreigabe = neueRefs; mailAnThomas(neueRefs); }
      toast(freigeben ? (auswahl.length > 1 ? `${auswahl.length} Aufträge stehen jetzt bei Thomas.` : "Der Auftrag steht jetzt bei Thomas.") : "Als Entwurf gespeichert.");
    } catch (e) {
      toast(fehlerText(e));
    } finally {
      S.arbeitet = false;
      await laden();
    }
  }
  // E-Mail an Thomas über ein kleines Google-Skript (MAIL_URL in config.js). Empfänger steht nur im Skript.
  async function mailAnThomas(items) {
    const url = (window.WERKSTATT_CONFIG || {}).MAIL_URL;
    if (!url) { S.mail = null; return; }
    S.mail = "sende"; render();
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ items, k: token }) }); // k: Skript prüft damit, dass der Aufruf von Mark kommt
      const j = await r.json();
      S.mail = j && j.ok ? "ok" : "fehler";
    } catch (e) {
      // Antwort evtl. wegen Browser-Sperre nicht lesbar – Mail kann trotzdem raus sein
      S.mail = "unklar";
    }
    render();
  }
  function mailZeile() {
    const m = {
      sende: ["", "E-Mail an Thomas wird verschickt …"],
      ok: ["ok", "E-Mail an Thomas ist raus ✓"],
      unklar: ["", "E-Mail ausgelöst – Bestätigung nicht lesbar, schau kurz im Gmail unter „Gesendet“."],
      fehler: ["warn", "E-Mail an Thomas ging nicht raus – bitte unten per WhatsApp schicken."],
    }[S.mail];
    return m ? `<p class="mail-status ${m[0]}">${m[1]}</p>` : "";
  }
  function bescheidHtml() {
    const text = `Hallo Thomas, ${S.nachFreigabe.length === 1 ? "ein neuer Auftrag ist" : S.nachFreigabe.length + " neue Aufträge sind"} in deiner Liste:\n${S.nachFreigabe.map((t) => "• " + t).join("\n")}\n\nAlles zum Drucken findest du dort. Danke!`;
    return `<div class="card" style="border-color:var(--accent)"><div class="row spread"><h2>Thomas Bescheid geben</h2><button data-bescheid-zu="1" aria-label="Schließen">${ic("x")}</button></div>
      ${mailZeile()}
      <textarea class="f" id="bescheidText" rows="5">${esc(text)}</textarea>
      <div class="row"><a class="btn btn-main" id="waLink" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">${ic("chat")} Per WhatsApp schicken</a><button id="bescheidKopie">Text kopieren</button></div></div>`;
  }

  // ================= NACHLIEFERUNG / BESCHWERDE =================
  const GRUENDE = ["Teil fehlt", "Beschädigt / kaputt", "Falsch geliefert", "Sonstiges"];
  const nachOrig = () => { const b = (S.nach && S.nach.bezug || "").trim(); return b ? S.liste.find((o) => o.art !== "nachlieferung" && o.referenz === b) : null; };
  const dateiB64 = (f) => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = fail; r.readAsDataURL(f); });
  async function bildKlein(f) { // Foto auf max. 1280 px verkleinern (JPEG), damit es klein bleibt
    const bmp = await createImageBitmap(f);
    const s = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.82).split(",")[1];
  }
  async function nachFotosLesen(files) {
    if (!S.nach) return;
    for (const f of files) {
      if (S.nach.fotos.length >= 4) { toast("Mehr als 4 Fotos sind nicht nötig."); break; }
      try { S.nach.fotos.push({ name: f.name, b64: await bildKlein(f) }); } catch (_) { toast("Das Bild „" + f.name + "“ konnte nicht gelesen werden."); }
    }
    render();
  }
  async function nachEtikettLesen(f) {
    if (!f || !S.nach) return;
    S.nach.etikett = { name: f.name, b64: await dateiB64(f) };
    render();
  }
  async function etikettNachreichen(id, f) {
    if (!f) return;
    try { await rpc("werkstatt_dokument_speichern", { p_auftrag: id, p_art: "etikett", p_dateiname: f.name, p_b64: await dateiB64(f) }); toast("Etikett gespeichert."); await laden(true); }
    catch (e) { toast(fehlerText(e)); }
  }
  function nachFormHtml() {
    const n = S.nach, orig = nachOrig();
    const refs = S.liste.filter((o) => !istNach(o));
    const sperre = n.arbeitet ? "disabled" : "";
    return `<div class="card" style="border-color:var(--bad)">
      <div class="row spread"><h2>Nachlieferung für Thomas</h2><button data-nach-zu="1" aria-label="Abbrechen" ${sperre}>${ic("x")}</button></div>
      <div class="fields">
        <label>Zu welcher Bestellung?<input class="f" data-n="bezug" list="nachRefs" value="${esc(n.bezug)}" placeholder="z. B. #1947" autocomplete="off"></label>
        <label>Was ist los?<select class="f" data-n="grund">${GRUENDE.map((g) => `<option ${n.grund === g ? "selected" : ""}>${esc(g)}</option>`).join("")}</select></label>
      </div>
      <datalist id="nachRefs">${refs.map((o) => `<option value="${esc(o.referenz)}">${esc(o.kunde || "")}</option>`).join("")}</datalist>
      ${orig ? `<div class="muted small">Gefunden: <b>${esc(orig.kunde || "")}</b>${ort(orig) ? ", " + esc(ort(orig)) : ""} · ${esc(titel(orig, thomasArtikel(orig).length ? thomasArtikel(orig) : null))}</div>`
        : n.bezug.trim() ? `<label>Kunde (Bestellung nicht in der App)<input class="f" data-n="kunde" value="${esc(n.kunde)}" placeholder="Name, Ort"></label>` : ""}
      <label>Was soll Thomas nachliefern?<textarea class="f" data-n="anweisung" rows="3" placeholder="z. B. Befestigungsmaterial für Position 2 und 2 neue Halter (verbogen, siehe Foto)">${esc(n.anweisung)}</textarea></label>
      <label>Kundennachricht (am besten komplett aus der Mail einfügen, damit Thomas alles nachvollziehen kann)<textarea class="f" data-n="beschwerde" rows="7" placeholder="Text aus der Kundenmail oder Etsy-Nachricht hier einfügen">${esc(n.beschwerde)}</textarea></label>
      <div class="nfotos">
        ${n.fotos.map((f, i) => `<span class="nfoto"><img src="data:image/jpeg;base64,${f.b64}" alt="Foto ${i + 1}"><button data-nfoto-weg="${i}" aria-label="Foto entfernen">${ic("x")}</button></span>`).join("")}
        ${n.fotos.length < 4 ? `<label class="drop nfoto-add">${ic("up")}<b>Fotos vom Kunden</b><span>antippen oder reinziehen</span><input type="file" id="nachFotos" accept="image/*" multiple aria-label="Fotos auswählen"></label>` : ""}
      </div>
      ${n.etikett
        ? `<div class="chips"><span class="chip ok">${ic("check")} Etikett: ${esc(n.etikett.name)}</span><button class="small" data-netikett-weg="1">entfernen</button></div>`
        : `<label class="drop nfoto-add" style="min-height:0;padding:.8rem">${ic("tag")}<b>Neues Versandetikett aus Billbee (PDF, optional)</b><span>kannst du auch später nachreichen</span><input type="file" id="nachEtikett" accept="application/pdf,.pdf" aria-label="Etikett auswählen"></label>`}
      <div class="fields"><label>Raus bis (2 Arbeitstage)<input class="f" type="date" data-n="frist" value="${esc(n.frist)}"></label></div>
      <div class="row"><button class="btn-main" data-nach-go="1" ${sperre}>${ic("check")} An Thomas geben</button><button data-nach-entwurf="1" ${sperre}>Nur speichern</button><button data-nach-zu="1" ${sperre}>Abbrechen</button></div>
      ${n.arbeitet ? `<div class="muted small">Speichere …</div>` : ""}
    </div>`;
  }
  async function nachSpeichern(freigeben) {
    const n = S.nach, orig = nachOrig(), bezug = n.bezug.trim();
    if (!bezug) { toast("Bitte die Bestellnummer eintragen."); return; }
    if (!n.anweisung.trim()) { toast("Bitte schreiben, was Thomas nachliefern soll."); return; }
    n.arbeitet = true; render();
    try {
      let ref = bezug + " Nachlieferung", k = 1;
      while (S.liste.some((o) => o.referenz === ref)) ref = bezug + " Nachlieferung " + ++k;
      const id = await rpc("werkstatt_speichern", { p_daten: {
        referenz: ref, kanal: "Nachlieferung", art: "nachlieferung", grund: n.grund, bezug,
        kunde: orig ? orig.kunde : (n.kunde.trim() || null), adresse: orig ? orig.adresse : null,
        artikel: orig ? thomasArtikel(orig) : [], nachricht: n.beschwerde.trim() || null, notiz: n.anweisung.trim(), frist: n.frist || null,
      } });
      for (let i = 0; i < n.fotos.length; i++) await rpc("werkstatt_dokument_speichern", { p_auftrag: id, p_art: "foto" + (i + 1), p_dateiname: `Foto ${i + 1}.jpg`, p_b64: n.fotos[i].b64 });
      if (n.etikett) await rpc("werkstatt_dokument_speichern", { p_auftrag: id, p_art: "etikett", p_dateiname: n.etikett.name, p_b64: n.etikett.b64 });
      if (freigeben) await rpc("werkstatt_status", { p_auftrag: id, p_status: "neu" });
      S.nach = null;
      if (freigeben) { const t = `NACHLIEFERUNG zu ${bezug}: ${n.grund} – ${n.anweisung.trim().slice(0, 100)}`; S.nachFreigabe = [t]; mailAnThomas([t]); }
      toast(freigeben ? "Die Nachlieferung steht jetzt bei Thomas." : "Als Entwurf gespeichert.");
    } catch (e) {
      n.arbeitet = false; toast(fehlerText(e)); render(); return;
    }
    await laden();
  }
  function fotoHtml(o) {
    if (!(o.fotos || []).length) return "";
    return `<div class="nfotos">${o.fotos.map((k) => { const u = S.foto[o.id + ":" + k]; return u ? `<a class="nfoto" href="${u}" target="_blank" rel="noopener" title="Foto vergrößern"><img src="${u}" alt="Foto vom Kunden"></a>` : `<span class="nfoto muted">lädt …</span>`; }).join("")}</div>`;
  }
  async function ladeFotos(o) {
    let neu = false;
    for (const k of o.fotos || []) {
      const key = o.id + ":" + k;
      if (key in S.foto) continue;
      S.foto[key] = "";
      try { S.foto[key] = URL.createObjectURL(new Blob([b64Bytes(await rpc("werkstatt_dokument_holen", { p_auftrag: o.id, p_art: k }))], { type: "image/jpeg" })); neu = true; }
      catch (_) { delete S.foto[key]; }
    }
    if (neu) render();
  }

  // ================= THOMAS (PC-Ansicht) =================
  const PRODUKTE = (window.PRODUKTE || []).slice().sort((a, b) => b[0].length - a[0].length);
  const produktName = (nr) => { const n = String(nr || "").toUpperCase(); const p = PRODUKTE.find(([k]) => n.startsWith(k)); return p ? p[1] : ""; };
  // Nur Artikel, die Thomas herstellt (siehe produkte.js)
  const istThomas = (x) => !!produktName(x.nr);
  const thomasArtikel = (o) => (o.artikel || []).filter(istThomas);
  const istNach = (o) => o.art === "nachlieferung";
  const fuerThomas = (o) => istNach(o) || thomasArtikel(o).length > 0;
  function artZeile(x) {
    if (!x.nr) return esc(menge(x)) + esc(String(x.text || "").slice(0, 80));
    const rest = [produktName(x.nr), x.kurz].filter(Boolean).join(" · ");
    return `${esc(menge(x))}<b>${esc(x.nr)}</b>${rest ? ` <span class="muted">${esc(rest)}</span>` : ""}`;
  }
  S.sel = new Set(); S.aufT = new Set();
  const b64Bytes = (b64) => { const bin = atob(String(b64).replace(/\s/g, "")); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

  function renderThomas() {
    const offen = S.liste.filter((o) => (o.status === "neu" || o.status === "arbeit") && fuerThomas(o));
    const raus = S.liste.filter((o) => o.status === "versandt" && fuerThomas(o));
    for (const id of [...S.sel]) if (!offen.some((o) => o.id === id)) S.sel.delete(id);
    const gewaehlt = offen.filter((o) => S.sel.has(o.id));
    const nL = gewaehlt.filter((o) => o.hat_lieferschein).length;
    const nE = gewaehlt.filter((o) => o.hat_etikett).length;
    main.innerHTML = `
    ${testmodus ? `<div class="hint">${ic("info")}<div><b>Testmodus</b></div></div>` : ""}
    <div class="pc">
      <div class="row spread"><div><h1 style="font-size:1.7rem">Hallo Thomas</h1><div class="muted">Auftrag aufklappen, drucken, dann „In Arbeit“ und „Verschickt“ drücken.</div></div><div class="muted">${offen.length} ${offen.length === 1 ? "Auftrag" : "Aufträge"} offen</div></div>
      ${offen.length ? `<div class="tbar">
        <label class="tchk"><input type="checkbox" id="selAlle" ${gewaehlt.length === offen.length ? "checked" : ""}> Alle auswählen</label>
        <span class="muted small">${gewaehlt.length} ausgewählt</span>
        <div class="row" style="margin-left:auto">
          <button class="btn-main" data-druck="lieferschein" ${nL ? "" : "disabled"}>${ic("print")} Lieferscheine drucken (${nL})</button>
          <button class="btn-main" data-druck="etikett" ${nE ? "" : "disabled"}>${ic("tag")} Etiketten drucken (${nE})</button>
        </div></div>` : ""}
      <div class="tliste">${offen.map(tKarte).join("") || `<div class="card muted">Gerade nichts zu tun.</div>`}</div>
      ${raus.length ? `<div class="tsec">Verschickt (letzte 14 Tage)</div><div class="card s-versandt"><div class="list">${raus.map(tZeile).join("")}</div></div>` : ""}
    </div>`;
  }
  function tKarte(o) {
    const auf = S.aufT.has(o.id);
    const neu = o.status === "neu" && !o.geoeffnet_am;
    const pr = S.gedruckt[o.id] || {};
    const conf = S.confirm === o.id;
    const art = thomasArtikel(o);
    const fremd = (o.artikel || []).length - art.length;
    const nach = istNach(o);
    const wunsch = !nach && (o.nachricht || o.notiz);
    const kopf = `<div class="tk-row">
      <input type="checkbox" class="tsel" data-sel="${o.id}" ${S.sel.has(o.id) ? "checked" : ""} aria-label="Auftrag ${esc(o.referenz)} auswählen">
      <button class="tk-sum" data-tauf="${o.id}" aria-expanded="${auf}">
        <span class="txt"><span class="t">${nach ? `<span class="nachtag">NACHLIEFERUNG</span> ${esc(o.grund || "")}` : esc(titel(o, art))}</span><span class="s"><span class="mono">${esc(nach ? (o.bezug || o.referenz) : o.referenz)}</span>${nach && art.length ? " · " + esc(titel(o, art)) : ""} · ${esc(o.kunde || "")}${ort(o) ? ", " + esc(ort(o)) : ""} · raus bis <b>${fmtD(o.frist)}</b>${wunsch ? ' · <b style="color:var(--walnut)">Wunsch beachten</b>' : ""}</span></span>
        ${neu ? '<span class="pill p-neu">NEU</span>' : pill(o.status)}${ic("chev", "ic chev")}
      </button></div>`;
    const body = !auf ? "" : `<div class="tk-grid">
        <div class="tk-info">
          ${nach ? `<div class="nachbox"><b>Das musst du nachliefern</b><p style="font-size:1.1rem">${esc(o.notiz || "–")}</p>${o.nachricht ? `<b style="margin-top:.5rem">Nachricht vom Kunden</b><p>${esc(o.nachricht)}</p>` : ""}</div>${fotoHtml(o)}` : ""}
          ${wunsch ? `<div class="extras">${o.nachricht ? `<b>Wunsch vom Kunden</b><p>${esc(o.nachricht)}</p>` : ""}${o.notiz ? `<b style="margin-top:.4rem">Von Mark</b><p>${esc(o.notiz)}</p>` : ""}</div>` : ""}
          ${nach && art.length ? `<div class="muted small" style="margin-bottom:-6px">Betrifft Bestellung ${esc(o.bezug || "")}:</div>` : ""}
          <ul class="tart">${art.map((x) => `<li>${artZeile(x)}</li>`).join("")}</ul>
          ${fremd > 0 ? `<div class="muted small">+ ${fremd} weiter${fremd > 1 ? "e" : "er"} Artikel macht Mark (nicht herstellen)</div>` : ""}
          <dl class="kv"><dt>Raus bis</dt><dd><b>${fmtD(o.frist)}</b></dd><dt>An</dt><dd>${esc(o.kunde || "")}${ort(o) ? ", " + esc(ort(o)) : ""}</dd><dt>Versand</dt><dd>${esc(o.versandart || "–")}</dd></dl>
        </div>
        <div class="tk-act">
          <div class="tsec" style="padding:0">Drucken</div>
          ${nach && !o.hat_lieferschein ? "" : `<button class="pbtn ${pr.lieferschein ? "done" : ""}" data-pdf="lieferschein" data-id="${o.id}" ${o.hat_lieferschein ? "" : "disabled"}>${ic("print")}<span>Lieferschein<small>A4${pr.lieferschein ? " · geöffnet ✓" : ""}${o.hat_lieferschein ? "" : " · fehlt noch"}</small></span></button>`}
          <button class="pbtn ${pr.etikett ? "done" : ""}" data-pdf="etikett" data-id="${o.id}" ${o.hat_etikett ? "" : "disabled"}>${ic("tag")}<span>Versandetikett<small>Etikettendrucker${pr.etikett ? " · geöffnet ✓" : ""}${o.hat_etikett ? "" : " · fehlt noch"}</small></span></button>
          <div class="tsec" style="padding:8px 0 0">Stand</div>
          ${conf
            ? `<div class="confirm"><b>Paket ist wirklich raus?</b><div class="row"><button class="btn-main" data-ja="${o.id}">Ja, verschickt</button><button data-nein="1">Nein</button></div></div>`
            : `<div class="sbtns">
                <button data-st="${o.status === "arbeit" ? "neu" : "arbeit"}" data-id="${o.id}" aria-pressed="${o.status === "arbeit"}" title="${o.status === "arbeit" ? "Nochmal drücken nimmt „In Arbeit“ zurück" : "Auftrag angefangen"}">${ic("hammer")}In Arbeit${o.status === "arbeit" ? " ✓" : ""}</button>
                <button data-st="versandt" data-id="${o.id}">${ic("truck")}Verschickt</button></div>`}
        </div>
      </div>`;
    return `<section class="tk s-${o.status} ${neu ? "isnew" : ""} ${auf ? "open" : ""} ${nach ? "nach" : ""}" aria-label="Auftrag ${esc(o.referenz)}">${kopf}${body}</section>`;
  }
  function tZeile(o) {
    return `<div class="tz"><div class="tz-t">${istNach(o) ? `<span class="nachtag">NACHLIEFERUNG</span> <span class="mono muted">${esc(o.bezug || o.referenz)}</span> ${esc(o.grund || "")}` : `<span class="mono muted">${esc(o.referenz)}</span> ${esc(titel(o, thomasArtikel(o)))}`}<div class="muted small">${esc(o.kunde || "")}${ort(o) ? ", " + esc(ort(o)) : ""} · verschickt ${esc(wann(o.versandt_am))}</div></div>
      <div class="row">${istNach(o) ? "" : `<button class="small" data-pdf="lieferschein" data-id="${o.id}" ${o.hat_lieferschein ? "" : "disabled"}>${ic("doc")} Lieferschein</button>`}<button class="small" data-pdf="etikett" data-id="${o.id}" ${o.hat_etikett ? "" : "disabled"}>${ic("tag")} Etikett</button><button class="small" data-zurueck="${o.id}" title="War doch noch nicht verschickt">${ic("back")} Doch nicht verschickt</button></div></div>`;
  }
  // Alle ausgewählten Lieferscheine bzw. Etiketten zu EINEM PDF zusammenfügen und öffnen
  async function druckeAuswahl(art) {
    const ids = S.liste.filter((o) => (o.status === "neu" || o.status === "arbeit") && fuerThomas(o) && S.sel.has(o.id) && (art === "lieferschein" ? o.hat_lieferschein : o.hat_etikett)).map((o) => o.id);
    if (!ids.length) { toast("Erst Aufträge ankreuzen."); return; }
    if (!window.PDFLib) { toast("PDF-Werkzeug nicht geladen – Seite neu laden."); return; }
    const fenster = window.open("", "_blank");
    try {
      if (fenster) fenster.document.write("<p style='font:16px sans-serif;padding:20px'>PDF wird zusammengestellt …</p>");
      const { PDFDocument } = PDFLib;
      const neu = await PDFDocument.create();
      for (const id of ids) {
        const src = await PDFDocument.load(b64Bytes(await rpc("werkstatt_dokument_holen", { p_auftrag: id, p_art: art })), { ignoreEncryption: true });
        (await neu.copyPages(src, src.getPageIndices())).forEach((p) => neu.addPage(p));
      }
      const url = URL.createObjectURL(new Blob([await neu.save()], { type: "application/pdf" }));
      if (fenster) fenster.location.href = url;
      else { const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.download = `${art}-sammel.pdf`; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 180000);
      ids.forEach((id) => ((S.gedruckt[id] = S.gedruckt[id] || {})[art] = true));
      toast(`${ids.length} ${art === "lieferschein" ? "Lieferschein(e)" : "Etikett(en)"} in einem PDF geöffnet.`);
      render();
    } catch (e) {
      if (fenster) fenster.close();
      toast(fehlerText(e));
    }
  }

  // ================= Ablauf =================
  function render() {
    if (S.rolle === "mark") renderMark();
    else if (S.rolle === "thomas") renderThomas();
  }
  async function aktion(fn, args, okText, undo) {
    try { const r = await rpc(fn, args); if (okText) toast(okText, undo); await laden(true); return r; }
    catch (e) { toast(fehlerText(e)); }
  }

  document.addEventListener("click", async (e) => {
    const b = e.target.closest("button,[data-mit]");
    if (!b) return;
    const d = b.dataset;
    if (d.filter) { S.filter = d.filter; render(); return; }
    if (d.tauf) {
      const id = +d.tauf;
      if (S.aufT.has(id)) S.aufT.delete(id);
      else {
        S.aufT.add(id);
        const o = byId(id);
        if (o && o.status === "neu" && !o.geoeffnet_am) { o.geoeffnet_am = new Date().toISOString(); rpc("werkstatt_geoeffnet", { p_auftrag: id }).catch(() => {}); }
      }
      render();
      { const o2 = byId(+d.tauf); if (o2 && (o2.fotos || []).length) ladeFotos(o2); }
      return;
    }
    if (d.druck) { druckeAuswahl(d.druck); return; }
    if (d.zurueck) { await aktion("werkstatt_status", { p_auftrag: +d.zurueck, p_status: "arbeit" }, "Zurück in „In Arbeit“"); return; }
    if (d.auf) {
      const id = +d.auf;
      S.offen = S.offen === id ? null : id; S.confirm = null; S.loeschArmed = null;
      render();
      const o = byId(id);
      if (S.offen === id && o && (o.fotos || []).length) ladeFotos(o);
      if (S.rolle === "thomas" && S.offen === id && o && !o.geoeffnet_am) { o.geoeffnet_am = new Date().toISOString(); rpc("werkstatt_geoeffnet", { p_auftrag: id }).catch(() => {}); }
      return;
    }
    if (d.pdf) { const ok = await oeffnePdf(+d.id, d.pdf); if (ok) { (S.gedruckt[d.id] = S.gedruckt[d.id] || {})[d.pdf] = true; render(); } return; }
    if (d.st) {
      if (d.st === "versandt") { S.confirm = +d.id; render(); return; }
      await aktion("werkstatt_status", { p_auftrag: +d.id, p_status: d.st }, d.st === "neu" ? "„In Arbeit“ zurückgenommen" : "Danke! Mark sieht: In Arbeit");
      return;
    }
    if (d.ja) { S.confirm = null; S.offen = null; const id = +d.ja; await aktion("werkstatt_status", { p_auftrag: id, p_status: "versandt" }, "Danke! Mark sieht: Verschickt.", { label: "Rückgängig", fn: () => aktion("werkstatt_status", { p_auftrag: id, p_status: "arbeit" }, "Zurück in „In Arbeit“") }); return; }
    if (d.nein) { S.confirm = null; render(); return; }
    if (d.aendern) {
      const id = +d.aendern;
      await aktion("werkstatt_aendern", { p_auftrag: id, p_notiz: $("#notiz-" + id).value.trim(), p_frist: $("#frist-" + id).value || null }, "Gespeichert");
      return;
    }
    if (d.loeschen) {
      const id = +d.loeschen;
      if (S.loeschArmed !== id) { S.loeschArmed = id; render(); return; }
      S.loeschArmed = null; S.offen = null;
      await aktion("werkstatt_loeschen", { p_auftrag: id }, "Gelöscht");
      return;
    }
    if (d.freigabeAlle) {
      const ent = S.liste.filter((o) => o.status === "entwurf");
      for (const o of ent) { try { await rpc("werkstatt_status", { p_auftrag: o.id, p_status: "neu" }); } catch (err) { toast(fehlerText(err)); break; } }
      const melden = ent.filter(fuerThomas).map((o) => (istNach(o) ? `NACHLIEFERUNG zu ${o.bezug}: ${o.grund}` : titel(o, thomasArtikel(o))));
      if (melden.length) { S.nachFreigabe = melden; mailAnThomas(melden); }
      await laden(true); toast("Stehen jetzt bei Thomas.");
      return;
    }
    if (d.bescheidZu) { S.nachFreigabe = null; render(); return; }
    if (b.id === "bescheidKopie") {
      const ta = $("#bescheidText");
      try { await navigator.clipboard.writeText(ta.value); toast("Text kopiert"); } catch (_) { ta.select(); toast("Text markiert – mit Strg+C kopieren"); }
      return;
    }
    if (d.nachNeu) { S.nach = { bezug: "", grund: GRUENDE[0], anweisung: "", beschwerde: "", kunde: "", frist: Arbeitstage.plusArbeitstage(new Date(), 2), fotos: [], etikett: null, arbeitet: false }; render(); return; }
    if (d.nachZu) { S.nach = null; render(); return; }
    if (d.nfotoWeg !== undefined) { S.nach.fotos.splice(+d.nfotoWeg, 1); render(); return; }
    if (d.netikettWeg) { S.nach.etikett = null; render(); return; }
    if (d.nachGo) { nachSpeichern(true); return; }
    if (d.nachEntwurf) { nachSpeichern(false); return; }
    if (b.id === "fundGo") { fundSpeichern(true); return; }
    if (b.id === "fundEntwurf") { fundSpeichern(false); return; }
    if (b.id === "fundWeg") { S.fund = null; render(); return; }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.sel !== undefined) { const id = +t.dataset.sel; t.checked ? S.sel.add(id) : S.sel.delete(id); render(); return; }
    if (t.id === "selAlle") { const ids = S.liste.filter((o) => (o.status === "neu" || o.status === "arbeit") && fuerThomas(o)).map((o) => o.id); S.sel = t.checked ? new Set(ids) : new Set(); render(); return; }
    if (t.id === "nachFotos") { nachFotosLesen([...t.files]); return; }
    if (t.id === "nachEtikett") { nachEtikettLesen(t.files[0]); return; }
    if (t.dataset.etikettNach) { etikettNachreichen(+t.dataset.etikettNach, t.files[0]); return; }
    if (t.dataset.n && S.nach) { S.nach[t.dataset.n] = t.value; if (t.dataset.n === "bezug") render(); return; }
    if (t.dataset.mit !== undefined && S.fund) S.fund.auftraege[+t.dataset.mit]._mit = t.checked;
    if (t.dataset.setstatus) aktion("werkstatt_status", { p_auftrag: +t.dataset.setstatus, p_status: t.value }, "Status geändert");
  });
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.n && S.nach) { S.nach[t.dataset.n] = t.value; return; }
    if (t.id === "bescheidText") { const a = $("#waLink"); if (a) a.href = "https://wa.me/?text=" + encodeURIComponent(t.value); }
  });

  // Start
  (async function start() {
    if (!token) { zeigeFehler("Bitte den persönlichen Link benutzen, den Mark dir geschickt hat."); return; }
    try { S.rolle = await rpc("werkstatt_wer", {}); }
    catch (e) { zeigeFehler(fehlerText(e)); return; }
    if (!S.rolle) { zeigeFehler("Dieser Link ist nicht (mehr) gültig."); return; }
    $("#wer").textContent = S.rolle === "mark" ? "Übersicht für Mark" : "Aufträge für Thomas";
    document.title = S.rolle === "mark" ? "Werkstatt – Mark" : "Werkstatt";
    await laden();
    const darf = () => !document.hidden && !S.fund && !S.nach && !S.arbeitet && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "");
    setInterval(() => { if (darf()) laden(true); }, 60000);
    document.addEventListener("visibilitychange", () => { if (darf()) laden(true); });
    window.addEventListener("hashchange", () => location.reload());
  })();
})();
