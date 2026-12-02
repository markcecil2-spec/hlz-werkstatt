// Frist-Vorschlag: Thomas hat 5 Arbeitstage ab Bestelldatum (Mo–Fr ohne gesetzliche Feiertage in Sachsen).
// Der Bestelltag selbst zählt nicht mit. 24.12. und 31.12. gelten als Arbeitstage.
(function () {
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const cache = {};
  function ostern(j) { // Gaußsche Osterformel
    const a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const monat = Math.floor((h + l - 7 * m + 114) / 31), tag = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(j, monat - 1, tag, 12);
  }
  function feiertage(j) {
    if (cache[j]) return cache[j];
    const o = ostern(j), plus = (n) => { const d = new Date(o); d.setDate(d.getDate() + n); return iso(d); };
    const bus = new Date(j, 10, 22, 12); // Buß- und Bettag: Mittwoch vor dem 23.11.
    while (bus.getDay() !== 3) bus.setDate(bus.getDate() - 1);
    return (cache[j] = new Set([
      `${j}-01-01`, plus(-2), plus(1), `${j}-05-01`, plus(39), plus(50),
      `${j}-10-03`, `${j}-10-31`, iso(bus), `${j}-12-25`, `${j}-12-26`,
    ]));
  }
  const istArbeitstag = (d) => d.getDay() !== 0 && d.getDay() !== 6 && !feiertage(d.getFullYear()).has(iso(d));
  function plusArbeitstage(start, n) { // start: "JJJJ-MM-TT" oder Date
    const d = typeof start === "string" ? new Date(start + "T12:00:00") : new Date(start);
    d.setHours(12, 0, 0, 0);
    for (let z = 0; z < n; ) { d.setDate(d.getDate() + 1); if (istArbeitstag(d)) z++; }
    return iso(d);
  }
  window.Arbeitstage = { plusArbeitstage, istArbeitstag, feiertage };
})();
