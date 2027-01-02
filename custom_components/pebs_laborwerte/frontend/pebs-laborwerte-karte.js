/*
 * peBs Laborwerte – Karte für Home Assistant
 *
 * type: custom:pebs-laborwerte-karte
 * titel: Laborwerte           # optional
 * person: Anna                # optional: diese Person zuerst (sonst die zuletzt gewählte bzw. die angemeldete)
 *
 * Alle Daten kommen von der Integration „peBs Laborwerte“ (Dienst pebs_laborwerte.daten, nur für Administratoren): je
 * Person der neueste Stand jedes Laborwerts mit seinem Datum, die früheren aufgeklappt darunter, und die Befunde. Die
 * Befunde liest Claude über den peBs Assistenten. Sprünge aus anderen peBs-Karten:
 * window.pebsLaborwerte.oeffnen(hass, { befund | dokument | person }) bzw. ?pebs_labor=<Befund> oder
 * ?pebs_labor_person=<Name>. Quelle: peBs (MIT-Lizenz)
 */
(() => {
  const TAG = "pebs-laborwerte-karte";
  const VERSION = "1.12.1";
  if (customElements.get(TAG)) return;
  const DOMAIN = "pebs_laborwerte";
  const HERKUNFT = "peBs Laborwerte";
  const PARAM = "pebs_labor";
  const PARAM_PERSON = "pebs_labor_person";
  const SPEICHER = "pebs-laborwerte-person"; // zuletzt gewählte Person (nur in diesem Browser)
  const OHNE = "~ohne"; // Reiter für Befunde ohne Person (die Integration liefert sie unter „“)
  const QUELLE_TEXT = { assistent: "ausgewertet im peBs Assistenten", lesen: "von Claude gelesen (Werte lesen)" };
  const VON_TEXT = { hand: "von dir zugeordnet", assistent: "laut peBs Assistent", claude: "von Claude erkannt", haushalt: "einzige Person im Haushalt" };
  const MARKE = { hoch: ["↑", "über dem Referenzbereich"], niedrig: ["↓", "unter dem Referenzbereich"] };

  // ------------------------------------------------------------------ Hilfen
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const NB = "\u00a0";
  const datum = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "–");
  const zeit = (iso) => (iso ? `${datum(iso.slice(0, 10))} ${iso.slice(11, 16)}` : "–");
  const pfadOk = (p) => typeof p === "string" && p.length <= 300 && /^\/[^/\\\s<>"'`][^\\\s<>"'`]*$/.test(p);
  const navigieren = (pfad) => {
    history.pushState(null, "", pfad);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  };
  const norm = (s) => String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  const passt = (text, suche) => {
    const w = norm(suche).split(/\s+/).filter(Boolean);
    const t = norm(text);
    return w.every((x) => t.includes(x));
  };
  const wertText = (x) => [x?.wert, x?.einheit].filter(Boolean).join(NB);
  const anzahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
  const personName = (p) => (p === OHNE || p === "" ? "Ohne Zuordnung" : p);
  const zielZahl = (n) => n.toLocaleString("de-DE", { maximumFractionDigits: 3, useGrouping: false });
  const zielText = (z) => `${z.von !== null && z.bis !== null ? `${zielZahl(z.von)}–${zielZahl(z.bis)}` : z.bis !== null ? `höchstens ${zielZahl(z.bis)}` : `mindestens ${zielZahl(z.von)}`} ${z.einheit || ""}`.trim();
  const ZIEL_LAGE = { im: ["erreicht", "mdi:check", "gruen"], hoch: ["darüber", "mdi:arrow-up", "orange"], niedrig: ["darunter", "mdi:arrow-down", "orange"] };
  const vonDaten = (p) => (p === OHNE ? "" : p); // Reiter → Schlüssel in daten.werte

  const STIL = `
    :host { display:block; }
    ha-card { overflow:hidden; overflow:clip; position:relative; --lw-hoch:#d9480f; --lw-niedrig:#1c6fd1; }
    ha-card.dunkel { --lw-hoch:#ff8a4c; --lw-niedrig:#5aa2f0; }
    /* Home Assistant sperrt im Dashboard das Markieren (hui-root: user-select:none) – Texte der Karte wieder markierbar */
    ha-card { -webkit-user-select:text; user-select:text; -webkit-touch-callout:default; }
    button, select, label, summary, .chips, .tabs, .tip { -webkit-user-select:none; user-select:none; }
    .kopf { display:flex; align-items:center; gap:10px; padding:14px 16px 4px; }
    .kopf > ha-icon { color:var(--primary-color); }
    .kopf .t { font-size:1.2rem; font-weight:600; flex:1; min-width:0; }
    .kopf .stand { font-size:.74rem; font-weight:400; color:var(--secondary-text-color); }
    .kopf button.rund { border:0; background:transparent; color:var(--secondary-text-color); border-radius:50%; width:38px; height:38px; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; padding:0; flex:none; }
    .kopf button.rund:hover, .kopf button.rund.an { background:rgba(127,127,127,.12); color:var(--primary-color); }
    .kopf button.rund ha-icon { --mdc-icon-size:22px; }
    .tabs { display:flex; gap:2px; overflow-x:auto; scrollbar-width:none; padding:0 12px; border-bottom:1px solid var(--divider-color); }
    .tabs::-webkit-scrollbar { display:none; }
    .tabs button { font:inherit; font-size:.86rem; border:0; background:transparent; color:var(--secondary-text-color); padding:9px 10px 8px; cursor:pointer; display:inline-flex; align-items:center; gap:5px; border-bottom:2px solid transparent; white-space:nowrap; }
    .tabs button.an { color:var(--primary-color); border-bottom-color:var(--primary-color); font-weight:600; }
    .tabs button ha-icon { --mdc-icon-size:18px; }
    .tabs .zahl { font-size:.7rem; background:rgba(127,127,127,.18); color:var(--secondary-text-color); border-radius:8px; padding:0 5px; font-weight:700; }
    .tabs .zahl.offen { background:#f47230; color:#fff; }
    @media (max-width: 520px) { .tabs { padding:0 6px; } .tabs button ha-icon { display:none; } .tabs button { padding:9px 7px 8px; font-size:.84rem; } }
    .inhalt { padding:8px 16px 16px; }
    .leiste { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin:6px 0 8px; }
    .chips { display:flex; gap:5px; flex-wrap:wrap; }
    .chips button, button.chip { font:inherit; font-size:.8rem; border:1px solid var(--divider-color); background:transparent; color:var(--primary-text-color); border-radius:14px; padding:4px 11px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; }
    .chips button.an { background:var(--primary-color); border-color:var(--primary-color); color:var(--text-primary-color, #fff); }
    .chips button ha-icon, button.chip ha-icon { --mdc-icon-size:16px; }
    .suche { flex:1; min-width:150px; }
    .suche input, .feld input, .feld select { font:inherit; font-size:.88rem; padding:7px 9px; border-radius:10px; border:1px solid var(--divider-color); background:var(--card-background-color); color:var(--primary-text-color); width:100%; box-sizing:border-box; }
    .uebersicht { font-size:.8rem; color:var(--secondary-text-color); margin:2px 0 6px; display:flex; flex-wrap:wrap; gap:4px 12px; }
    .uebersicht b { color:var(--primary-text-color); font-weight:600; }
    h4.gruppe { font-size:.86rem; margin:14px 0 2px; padding:5px 8px; border-radius:8px; background:var(--secondary-background-color, rgba(127,127,127,.08)); display:flex; align-items:center; gap:6px; }
    h4.gruppe ha-icon { --mdc-icon-size:17px; color:var(--primary-color); }
    h4.gruppe .r { margin-left:auto; font-weight:400; font-size:.74rem; color:var(--secondary-text-color); }
    .zeile { display:grid; grid-template-columns:minmax(0, 1fr) auto; gap:1px 10px; padding:8px 4px; align-items:baseline; }
    .zeile.klickbar { cursor:pointer; border-radius:8px; }
    .zeile.klickbar:hover { background:rgba(127,127,127,.06); }
    .zeile .n { font-size:.92rem; font-weight:500; overflow-wrap:anywhere; display:flex; align-items:center; gap:6px; min-width:0; }
    .zeile .n ha-icon { --mdc-icon-size:18px; color:var(--secondary-text-color); flex:none; }
    .zeile .b { font-weight:700; font-variant-numeric:tabular-nums; white-space:nowrap; text-align:right; }
    .zeile .u { grid-column:1 / -1; font-size:.76rem; color:var(--secondary-text-color); overflow-wrap:anywhere; }
    .hoch { color:var(--lw-hoch); } .niedrig { color:var(--lw-niedrig); }
    .pfeil { font-weight:700; margin-left:3px; }
    .eintrag { border-bottom:1px solid var(--divider-color); }
    .eintrag:last-child { border-bottom:0; }
    .eintrag.markiert { background:rgba(var(--rgb-primary-color, 3, 169, 244), .07); border-radius:10px; }
    .eintrag > .det { padding:0 4px 10px; font-size:.84rem; }
    .box { background:var(--secondary-background-color, rgba(127,127,127,.06)); border-radius:12px; padding:8px 10px; margin:6px 0; }
    .marke { display:inline-flex; align-items:center; gap:3px; font-size:.7rem; font-weight:600; padding:1px 7px; border-radius:8px; background:rgba(127,127,127,.15); color:var(--secondary-text-color); white-space:nowrap; }
    .marke ha-icon { --mdc-icon-size:12px; }
    .marke.orange { background:rgba(244,114,48,.15); color:#c2410c; }
    .marke.blau { background:rgba(37,125,224,.14); color:#257de0; }
    .knoepfe { display:flex; gap:6px; flex-wrap:wrap; margin-top:8px; }
    button.k { font:inherit; font-size:.8rem; border:1px solid var(--divider-color); background:var(--card-background-color); color:var(--primary-text-color); border-radius:14px; padding:4px 11px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; }
    button.k ha-icon { --mdc-icon-size:16px; }
    button.k.haupt { background:var(--primary-color); color:var(--text-primary-color, #fff); border-color:var(--primary-color); }
    button.k.rot { color:var(--error-color, #db4437); border-color:currentColor; }
    button.link { background:none; border:none; padding:0; font:inherit; color:var(--primary-color); cursor:pointer; text-decoration:underline; text-align:left; }
    .form { border:1px solid var(--primary-color); border-radius:12px; padding:10px; margin:8px 0; background:var(--card-background-color); cursor:default; }
    .form h4 { margin:0 0 6px; font-size:.9rem; display:flex; align-items:center; gap:6px; }
    .feld { display:grid; grid-template-columns:repeat(auto-fill, minmax(min(200px, 100%), 1fr)); gap:8px; margin:6px 0; }
    .feld label { font-size:.74rem; color:var(--secondary-text-color); display:block; }
    .feld label > span { display:block; margin-bottom:2px; }
    .feld .breit { grid-column:1 / -1; }
    .pchips { display:flex; flex-wrap:wrap; gap:5px; margin:4px 0; }
    .pchips button { font:inherit; font-size:.8rem; border:1px solid var(--divider-color); background:transparent; color:var(--primary-text-color); border-radius:14px; padding:4px 10px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; }
    .pchips button.an { background:var(--primary-color); border-color:var(--primary-color); color:var(--text-primary-color, #fff); }
    table { width:100%; border-collapse:collapse; font-size:.84rem; margin-top:4px; }
    th, td { padding:5px 4px; border-bottom:1px solid var(--divider-color); text-align:left; vertical-align:top; }
    th { font-size:.74rem; color:var(--secondary-text-color); font-weight:600; }
    td.z, th.z { text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }
    tr.aus td { opacity:.5; text-decoration:line-through; }
    .klein { font-size:.78rem; color:var(--secondary-text-color); }
    .leer { color:var(--secondary-text-color); font-size:.86rem; padding:14px 0; text-align:center; }
    .lade { padding:24px; text-align:center; color:var(--secondary-text-color); }
    .fehlertext { color:var(--error-color, #db4437); font-size:.84rem; }
    .meldung { margin:6px 16px; padding:7px 10px; border-radius:10px; background:var(--secondary-background-color, rgba(127,127,127,.08)); font-size:.84rem; }
    .hinweis { border-left:4px solid var(--primary-color); padding:8px 10px; margin:8px 0; border-radius:8px; background:var(--secondary-background-color, rgba(127,127,127,.06)); font-size:.86rem; display:flex; gap:8px; align-items:flex-start; }
    .hinweis > ha-icon { --mdc-icon-size:20px; color:var(--primary-color); flex:none; margin-top:1px; }
    .hinweis.offen { border-color:#f47230; } .hinweis.offen > ha-icon { color:#f47230; }
    .hinweis .t { font-weight:600; }
    .einst { border:1px dashed var(--divider-color); border-radius:12px; padding:8px 12px; margin:8px 0 10px; }
    .einst h4 { margin:10px 0 4px; font-size:.9rem; display:flex; gap:6px; align-items:center; }
    .einst .qz { display:grid; grid-template-columns:minmax(0, 1fr) auto; gap:2px 10px; padding:6px 0; border-bottom:1px solid var(--divider-color); font-size:.84rem; }
    .einst .qz:last-of-type { border-bottom:0; }
    .einst .qz .u { grid-column:1 / -1; font-size:.76rem; color:var(--secondary-text-color); }
    .aus { opacity:.55; }
    .tip { position:absolute; z-index:5; pointer-events:none; background:var(--card-background-color, #fff); color:var(--primary-text-color); border:1px solid var(--divider-color); border-radius:8px; padding:6px 8px; font-size:.78rem; box-shadow:0 2px 8px rgba(0,0,0,.18); max-width:260px; display:none; line-height:1.45; }
    a { color:var(--primary-color); }
    .zeile .u.std { color:var(--primary-text-color); opacity:.8; }
    .verlauf { margin:8px 0 10px; }
    .verlauf svg { display:block; max-width:100%; height:auto; overflow:visible; }
    .verlauf text { font-size:11px; fill:var(--secondary-text-color); font-variant-numeric:tabular-nums; }
    .verlauf text.wert { fill:var(--primary-text-color); font-weight:600; font-size:12px; paint-order:stroke; stroke:var(--card-background-color, #fff); stroke-width:3px; }
    .verlauf .zone { fill:#2e9e5b; opacity:.15; } .verlauf .grenze { stroke:#2e9e5b; stroke-width:1; stroke-dasharray:4 3; }
    .verlauf .achse { stroke:var(--divider-color); stroke-width:1; }
    .verlauf .linie { fill:none; stroke:var(--primary-color); stroke-width:2; stroke-linejoin:round; }
    .verlauf .punkt { fill:var(--primary-color); stroke:var(--card-background-color, #fff); stroke-width:2; }
    .verlauf .punkt.hoch { fill:var(--lw-hoch); } .verlauf .punkt.niedrig { fill:var(--lw-niedrig); }
    .verlauf .treffer { fill:transparent; cursor:pointer; }
    .verlauf .legende { display:flex; flex-wrap:wrap; gap:3px 12px; font-size:.76rem; color:var(--secondary-text-color); margin-top:2px; }
    .verlauf .legende i { display:inline-block; width:14px; height:9px; border-radius:2px; background:rgba(46,158,91,.25); margin-right:4px; }
    .wissen h5 { margin:10px 0 2px; font-size:.84rem; display:flex; align-items:center; gap:5px; }
    .wissen h5:first-child { margin-top:2px; }
    .wissen h5 ha-icon { --mdc-icon-size:16px; color:var(--primary-color); }
    .wissen ul { margin:0; padding-left:18px; line-height:1.45; }
    .wissen .spalten { display:grid; grid-template-columns:repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap:0 18px; }
    .marke.gruen { background:rgba(46,158,91,.16); color:#1f7a45; } .dunkel .marke.gruen { color:#6fd39a; }
    .dunkel .marke.orange { color:#ff9d66; }
    /* Kleines Fragezeichen am Abschnitt (gleich in allen peBs-Karten mit Abschnitts-Erklärungen) */
    .hk-knopf { flex: none; align-self: center; width: 40px; height: 40px; margin: -9px -8px -9px auto; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--success-color, #43a047); cursor: pointer; display: inline-grid; place-items: center; font: inherit; vertical-align: middle; }
    .hk-knopf ha-icon, h2 .hk-knopf ha-icon, h3 .hk-knopf ha-icon, h4 .hk-knopf ha-icon { --mdc-icon-size: 22px; color: var(--success-color, #43a047); }
    .hk-knopf:hover, .hk-knopf:focus-visible { background: color-mix(in srgb, var(--success-color, #43a047) 18%, transparent); outline: none; }
    .hk-kopf { display: flex; align-items: center; gap: 6px; }
    .hk-text { margin: 6px 0 8px; border: 2px solid var(--success-color, #43a047); border-radius: 10px; overflow: hidden; background: color-mix(in srgb, var(--success-color, #43a047) 9%, var(--card-background-color, #fff)); font-weight: 400; text-align: left; }
    .hk-text[hidden] { display: none; }
    .hk-inhalt { padding: 8px 12px; font-size: 13px; line-height: 1.45; color: var(--primary-text-color); }
    .hk-inhalt ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; } .hk-inhalt p { margin: 6px 0 0; } .hk-inhalt b { font-weight: 600; }
    .hk-zu { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; margin: 0; padding: 2px 12px; border: 0; border-radius: 0; background: var(--success-color, #43a047); color: #fff; font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; text-align: left; --mdc-icon-size: 16px; }
    .hk-zu ha-icon { color: #fff; --mdc-icon-size: 16px; }
    details.pebs-hilfe { border:1px dashed var(--divider-color); border-radius:10px; padding:6px 10px; margin:6px 0 8px; }
    details.pebs-hilfe > summary { cursor:pointer; list-style:none; display:flex; gap:6px; align-items:center; color:var(--primary-color); font-size:.86rem; font-weight:500; }
    details.pebs-hilfe > summary::-webkit-details-marker { display:none; }
    details.pebs-hilfe > summary ha-icon { --mdc-icon-size:18px; flex:none; }
    details.pebs-hilfe .pebs-hilfe-pfeil { margin-left:auto; transition:transform .2s; }
    details.pebs-hilfe[open] .pebs-hilfe-pfeil { transform:rotate(180deg); }
    .pebs-hilfe-text { font-size:.84rem; line-height:1.45; padding-top:6px; color:var(--primary-text-color); }
    .pebs-hilfe-text ul { margin:0; padding-left:18px; display:flex; flex-direction:column; gap:5px; }
    .pebs-hilfe-text p { margin:6px 0 0; } .pebs-hilfe-text b { font-weight:600; }
    @media (prefers-reduced-motion: reduce) { details.pebs-hilfe .pebs-hilfe-pfeil { transition:none; } }
  `;

  // ------------------------------------------------------------------ Position halten (gleich in allen peBs-Karten)
  // Was man antippt, bleibt beim Neuzeichnen der Karte genau an seiner Stelle auf dem Bildschirm – auch wenn sie kurz
  // nachlädt (solange hält die Karte ihre Höhe). Verschwindet es (z. B. ein erledigter Eintrag), rückt das Nächste an
  // seine Stelle. Zeichnet die Karte ohne Tippen neu (neue Daten), bleibt stehen, was oben im Bild ist. Rollt man selbst
  // (Wischen, Mausrad, Tasten), tippt man außerhalb der Karte oder ändert sich die Größe des Bildes (Tastatur auf dem
  // Handy), hält der Baustein nichts mehr fest; Elemente in einem Fenster über der Seite hält er nie. Von selbst rollt
  // eine Karte nie mehr ganz nach oben: PebsPosition.zeigen(el) bringt Aufgeklapptes nur so weit ins Bild, dass sein
  // Anfang zu sehen ist ({ ganz: true }: das ganze Element, wenn es passt); nur Sprünge aus einer anderen Karte dürfen
  // mit { oben: true } an den oberen Rand. Erkannt werden Elemente am Merkmal (data-…, id, name, for, href; sonst Tag und
  // Klassen) und ihrer Nummer darunter – so übersteht der Halt das Neuzeichnen (innerHTML).
  // „Weitere zeigen“ (Attribut data-pebs-weiter am Knopf, bei Umschaltern nur im zugeklappten Zustand): gehalten wird,
  // was über dem Knopf steht, nicht der Knopf oder das Nächste – neue Zeilen wachsen nach unten, die Ansicht bleibt stehen.
  // Einbinden: PebsPosition.anbinden(this.shadowRoot) direkt nach attachShadow; mehrfaches Anbinden schadet nicht.
  class PebsPosition {
    static anbinden(wurzel) {
      if (!wurzel || typeof MutationObserver === "undefined" || typeof wurzel.addEventListener !== "function") return null;
      let p = PebsPosition.gebunden.get(wurzel);
      if (!p) {
        try {
          p = new PebsPosition(wurzel);
        } catch (_e) {
          return null; // Tests ohne echtes DOM: ohne Halt
        }
        PebsPosition.gebunden.set(wurzel, p);
      }
      return p;
    }

    // Element ins Bild bringen, ohne zu springen: nur wenn sein Anfang nicht zu sehen ist, und nur so weit wie nötig.
    static zeigen(el, { oben = false, ganz = false, glatt = true } = {}) {
      if (!el?.isConnected || typeof el.getBoundingClientRect !== "function") return;
      for (const w of [el.shadowRoot, el.getRootNode?.()]) {
        const p = w && PebsPosition.gebunden.get(w);
        if (!p) continue;
        p.loslassen(); // die Karte will selbst dorthin – nichts mehr festhalten …
        p.frei = Date.now() + 1200; // … auch nicht beim gleich folgenden Neuzeichnen
      }
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) return;
      const kopf = PebsPosition.kopf(el);
      const hoehe = window.innerHeight || document.documentElement.clientHeight || 0;
      let dy = 0;
      if (oben || r.top < kopf) dy = r.top - kopf - 8;
      else {
        // so viel vom Anfang soll zu sehen sein: ein Drittel des Bildes – mit ganz das ganze Element, wenn es passt
        const passt = ganz && r.height <= hoehe - kopf - 16;
        const anfang = passt ? r.height : Math.min(r.height, Math.max(80, (hoehe - kopf) * 0.33));
        if (r.top + anfang > hoehe) dy = Math.min(r.top + anfang - hoehe + 8, r.top - kopf - 8);
      }
      if (Math.abs(dy) >= 1) PebsPosition.rollen(el, dy, glatt);
    }

    // Unterkante der Kopfleiste von Home Assistant (Titel und Tabs) – darunter beginnt das Sichtbare
    static kopf(start) {
      let n = start;
      for (let i = 0; i < 40 && n; i += 1) {
        const host = n.getRootNode?.()?.host;
        if (!host) break;
        if (host.localName === "hui-root") {
          const r = host.shadowRoot?.querySelector(".header")?.getBoundingClientRect();
          if (r) return r.height > 0 ? Math.max(0, r.bottom) : 0;
          break;
        }
        n = host;
      }
      try {
        const h = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height"));
        return Number.isFinite(h) && h > 0 ? h : 56;
      } catch (_e) {
        return 56;
      }
    }

    // Der Bereich, in dem die Karte rollt (in Home Assistant meist die ganze Seite)
    static rollbar(start) {
      for (let n = start; n;) {
        n = n.assignedSlot || n.parentElement || n.parentNode?.host || null;
        if (!n || n === document.body || n === document.documentElement) break;
        let oy = "";
        try {
          oy = getComputedStyle(n).overflowY;
        } catch (_e) {
          oy = "";
        }
        if (["auto", "scroll", "overlay"].includes(oy) && n.scrollHeight > n.clientHeight + 1) return n;
      }
      return document.scrollingElement || document.documentElement;
    }

    // Rollen; gibt den Bereich zurück und wie weit er sich (sofort) bewegt hat
    static rollen(start, dy, glatt = false) {
      const s = PebsPosition.rollbar(start);
      const vorher = s.scrollTop;
      let ruhig = false;
      try {
        ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch (_e) {
        ruhig = false;
      }
      try {
        s.scrollBy({ top: dy, behavior: glatt && !ruhig ? "smooth" : "instant" });
      } catch (_e) {
        s.scrollTop += dy;
      }
      return { s, bewegt: s.scrollTop - vorher };
    }

    // Merkmal eines Elements, das das Neuzeichnen übersteht (leer: keins)
    static merkmal(el) {
      if (!el || el.nodeType !== 1 || !el.attributes) return "";
      const teile = [];
      for (const a of el.attributes) {
        const stark = (a.name.startsWith("data-") && !a.name.startsWith("data-pebs")) ||
          ["id", "name", "for", "href"].includes(a.name);
        if (stark && a.value.length <= 300) teile.push(`[${a.name}="${window.CSS.escape(a.value)}"]`);
      }
      if (teile.length) return el.localName + teile.join("");
      const klassen = [...(el.classList || [])].filter((k) => !/^(auf|zu|offen|aktiv|an|aus|busy|laeuft|neu|gewaehlt|markiert)$/.test(k));
      return klassen.length ? el.localName + klassen.map((k) => `.${window.CSS.escape(k)}`).join("") : "";
    }

    static global() {
      if (PebsPosition.angemeldet) return;
      PebsPosition.angemeldet = true;
      const nutzer = () => {
        const t = Date.now();
        for (const p of PebsPosition.alle) {
          if (!p.wurzel.host?.isConnected) PebsPosition.alle.delete(p); // kommt beim nächsten Tippen wieder dazu
          p.bewegt = t;
          p.loslassen();
        }
      };
      let startY = null;
      window.addEventListener("wheel", nutzer, { passive: true, capture: true });
      window.addEventListener("touchstart", (ev) => { startY = ev.touches?.[0]?.clientY ?? null; }, { passive: true, capture: true });
      window.addEventListener("touchmove", (ev) => {
        const y = ev.touches?.[0]?.clientY;
        if (startY === null || y === undefined || Math.abs(y - startY) > 10) nutzer(); // kleines Zittern beim Tippen zählt nicht
      }, { passive: true, capture: true });
      window.addEventListener("keydown", (ev) => {
        const t = ev.composedPath?.()[0];
        if (t && (t.isContentEditable || ["input", "textarea", "select"].includes(t.localName))) return;
        if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(ev.key)) nutzer();
      }, true);
      // Ein Tipp außerhalb einer Karte (auch auf die Bildlaufleiste) beendet ihren Halt
      window.addEventListener("pointerdown", (ev) => {
        const pfad = ev.composedPath?.() || [];
        for (const p of PebsPosition.alle) if (!pfad.includes(p.wurzel)) p.loslassen();
      }, { passive: true, capture: true });
      // Tastatur auf dem Handy, Drehen, anderes Fenster: das Bild ändert sich – der Browser rollt dann selbst
      window.addEventListener("resize", nutzer, { passive: true });
      window.visualViewport?.addEventListener("resize", nutzer, { passive: true });
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.halt = null; // nach dem Tippen: { kette, seit, ende, max, hoehe }
      this.oben = null; // ohne Tippen: was oben im Bild ist
      this.bewegt = 0;
      this.gerollt = 0;
      this.min = null;
      this.box = null;
      this.uhr = null;
      this.bild = 0;
      this.frei = 0; // bis dahin hält der Baustein nichts fest (die Karte rollt selbst, zeigen)
      const merken = (ev) => this.tippen(ev);
      wurzel.addEventListener("pointerdown", merken, true);
      wurzel.addEventListener("click", merken, true);
      wurzel.addEventListener("change", merken, true);
      wurzel.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") merken(ev); }, true);
      PebsPosition.global();
      this.zeichnenAbfangen();
      this.beob = new MutationObserver(() => this.neu());
      this.beob.observe(wurzel, { childList: true, subtree: true });
    }

    // Zeichnet die Karte alles neu (wurzel.innerHTML = …), ist die neue ha-card einen Moment lang leer. Der Browser
    // rollte dann ganz nach oben. Deshalb vorher die Höhe festhalten; neu() gibt sie wieder frei.
    zeichnenAbfangen() {
      const art = typeof ShadowRoot === "undefined" ? null : Object.getOwnPropertyDescriptor(ShadowRoot.prototype, "innerHTML")
        || Object.getOwnPropertyDescriptor(window.Element?.prototype || {}, "innerHTML");
      if (!art?.set || !(this.wurzel instanceof ShadowRoot)) return;
      const p = this;
      Object.defineProperty(this.wurzel, "innerHTML", {
        configurable: true,
        get() { return art.get.call(this); },
        set(html) {
          const host = this.host;
          if (!p.min && host?.isConnected && host.style) {
            const h = host.getBoundingClientRect().height;
            if (h && PebsPosition.rollbar(host).scrollTop >= 1) {
              p.min = { alt: host.style.minHeight };
              host.style.minHeight = `${Math.round(h)}px`;
            }
          }
          art.set.call(this, html);
        },
      });
    }

    // Die neue ha-card, solange sie ihren Inhalt noch nicht zeigt (Lit zeichnet erst im nächsten Schritt)
    unfertig() {
      const k = this.wurzel.querySelector("ha-card");
      return k?.shadowRoot && !k.shadowRoot.querySelector("slot") ? k : null;
    }

    tippen(ev) {
      const jetzt = Date.now();
      if (ev.type !== "pointerdown" && this.halt && jetzt - this.halt.seit < 800) return; // schon gemerkt
      const host = this.wurzel.host;
      if (!host?.isConnected) return;
      const pfad = ev.composedPath?.() || [];
      const ziel = pfad.find((n) => n?.nodeType === 1 && n.getRootNode?.() === this.wurzel);
      const kette = [];
      for (let el = ziel; el && kette.length < 8; el = el.parentElement) {
        const k = this.eintrag(el);
        if (k) kette.push(k);
      }
      // Eindeutige Merkmale (data-…, id) zuerst: Klassen allein treffen nach dem Aufklappen leicht die nächste Zeile
      kette.sort((a, b) => b.sel.includes("[") - a.sel.includes("["));
      const oben = this.obenFinden();
      if (oben) kette.push(oben); // zur Not: was oben im Bild ist
      const weiter = pfad.find((n) => n?.nodeType === 1 && n.hasAttribute?.("data-pebs-weiter"));
      const fest = weiter ? this.darueber(weiter) : null;
      if (fest) kette.splice(0, kette.length, fest);
      if (!kette.length) return;
      PebsPosition.alle.add(this);
      this.anschliessen();
      this.mindestEnde();
      this.halt = { kette, seit: jetzt, ende: jetzt + PebsPosition.FENSTER, max: jetzt + PebsPosition.MAX,
        hoehe: host.getBoundingClientRect().height || 0 };
      this.wecker();
    }

    // Was über einem Knopf „Weitere zeigen“ steht (am Knopf hochsteigen, bis davor etwas mit Merkmal kommt)
    darueber(knopf) {
      for (let n = knopf; n && n.getRootNode?.() === this.wurzel; n = n.parentElement) {
        const oben = n.getBoundingClientRect().top;
        for (let v = n.previousElementSibling; v; v = v.previousElementSibling) {
          const k = v.getBoundingClientRect().bottom <= oben + 1 ? this.eintrag(v) : null;
          if (k) return { ...k, danach: null, davor: null };
        }
      }
      return null;
    }

    eintrag(el) {
      const sel = PebsPosition.merkmal(el);
      if (!sel) return null;
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) return null;
      return { sel, nr: this.nummer(el, sel), top: r.top, danach: this.nachbar(el, "nextElementSibling"),
        davor: this.nachbar(el, "previousElementSibling") };
    }

    nachbar(el, richtung) {
      let n = el[richtung];
      for (let i = 0; n && i < 6; i += 1, n = n[richtung]) {
        const sel = PebsPosition.merkmal(n);
        const r = n.getBoundingClientRect();
        if (sel && (r.height || r.width)) return { sel, nr: this.nummer(n, sel), top: r.top };
      }
      return null;
    }

    nummer(el, sel) {
      try {
        return Math.max(0, [...this.wurzel.querySelectorAll(sel)].indexOf(el));
      } catch (_e) {
        return 0;
      }
    }

    finden(sel, nr) {
      try {
        return this.wurzel.querySelectorAll(sel)[nr] || null;
      } catch (_e) {
        return null;
      }
    }

    // Nach dem Neuzeichnen (MutationObserver – noch vor dem nächsten Bild)
    neu(versuch = 0) {
      const jetzt = Date.now();
      if (this.halt && jetzt > this.halt.ende) this.loslassen(false);
      const host = this.wurzel.host;
      if (!host?.isConnected) {
        this.mindestEnde();
        return;
      }
      const karte = versuch < 5 ? this.unfertig() : null;
      if (karte) { // erst messen, wenn die ha-card fertig ist – noch vor dem nächsten Bild, notfalls im nächsten
        const weiter = () => this.neu(versuch + 1);
        if (versuch < 4) Promise.resolve(karte.updateComplete).then(weiter, weiter);
        else requestAnimationFrame(weiter);
        return;
      }
      PebsPosition.alle.add(this);
      this.anschliessen(); // ab jetzt merkt sich der Baustein beim Rollen, was oben im Bild ist
      if (jetzt < this.frei) {
        // die Karte rollt gerade selbst (zeigen) – nichts festhalten
      } else if (this.halt) {
        this.halt.ende = Math.min(this.halt.max, Math.max(this.halt.ende, jetzt + PebsPosition.NACHLAUF));
        this.mindestHalten(); // erst die Höhe halten, dann messen – sonst rollt der Browser schon nach oben
        if (this.halten(this.halt.kette, true)) this.mindestEnde();
        this.wecker();
      } else if (this.oben && jetzt - this.bewegt > 400 && jetzt - this.gerollt > 200) {
        this.halten([this.oben], false); // nicht, während die Seite noch rollt (Schwung nach dem Wischen)
      }
      if (!this.halt) this.mindestEnde();
      this.oben = this.obenFinden();
    }

    halten(kette, tipp) {
      for (const k of kette) {
        let el = this.finden(k.sel, k.nr);
        let soll = k.top;
        if (!el && k.danach) el = this.finden(k.danach.sel, k.danach.nr); // das Nächste rückt an die Stelle
        if (!el && k.davor) {
          el = this.finden(k.davor.sel, k.davor.nr);
          soll = k.davor.top;
        }
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (!r.height && !r.width) continue;
        const dy = r.top - soll;
        if (Math.abs(dy) < 1) return true;
        const { s, bewegt } = PebsPosition.rollen(this.wurzel.host, dy, false);
        if (Math.abs(bewegt) >= 1 && Math.abs(el.getBoundingClientRect().top - r.top) < 0.5) {
          // bleibt beim Rollen stehen (z. B. in einem Fenster über der Seite): zurück, das Nächste versuchen
          try {
            s.scrollBy({ top: -bewegt, behavior: "instant" });
          } catch (_e) {
            s.scrollTop -= bewegt;
          }
          continue;
        }
        return true;
      }
      return !tipp;
    }

    // Was oben im Bild ist (nur wenn die Karte oben aus dem Bild ragt)
    obenFinden() {
      const host = this.wurzel.host;
      if (!host?.isConnected || typeof this.wurzel.elementFromPoint !== "function") return null;
      const kopf = PebsPosition.kopf(host);
      const h = host.getBoundingClientRect();
      if (h.top >= kopf || h.bottom <= kopf + 20) return null;
      const x = Math.min(Math.max(h.left + h.width / 2, 1), (window.innerWidth || 1) - 1);
      let el = this.wurzel.elementFromPoint(x, kopf + 12);
      for (; el && el.getRootNode?.() === this.wurzel; el = el.parentElement) {
        const k = this.eintrag(el);
        if (k) return k;
      }
      return null;
    }

    anschliessen() {
      const s = PebsPosition.rollbar(this.wurzel.host);
      if (s === this.box) return;
      const auf = s === document.scrollingElement || s === document.documentElement ? window : s;
      if (this.box) (this.box === document.scrollingElement || this.box === document.documentElement ? window : this.box)
        .removeEventListener("scroll", this.beimRollen);
      this.beimRollen = this.beimRollen || (() => {
        this.gerollt = Date.now();
        if (this.bild) return;
        this.bild = requestAnimationFrame(() => {
          this.bild = 0;
          if (!this.halt) this.oben = this.obenFinden();
        });
      });
      auf.addEventListener("scroll", this.beimRollen, { passive: true });
      this.box = s;
    }

    mindestHalten() {
      const host = this.wurzel.host;
      if (this.min || !host?.style || !this.halt?.hoehe) return;
      this.min = { alt: host.style.minHeight };
      host.style.minHeight = `${Math.round(this.halt.hoehe)}px`;
    }

    mindestEnde() {
      const host = this.wurzel.host;
      if (!this.min) return;
      if (host?.style) host.style.minHeight = this.min.alt;
      this.min = null;
    }

    wecker() {
      clearTimeout(this.uhr);
      const h = this.halt;
      if (!h) return;
      this.uhr = setTimeout(() => {
        if (this.halt === h && Date.now() >= h.ende) this.loslassen();
        else if (this.halt === h) this.wecker();
      }, Math.max(50, h.ende - Date.now() + 20));
    }

    loslassen(freigeben = true) {
      this.halt = null;
      clearTimeout(this.uhr);
      if (freigeben) this.mindestEnde();
    }
  }
  PebsPosition.gebunden = new WeakMap();
  PebsPosition.alle = new Set();
  PebsPosition.angemeldet = false;
  PebsPosition.FENSTER = 2500; // so lange nach dem Tippen hält der Baustein fest …
  PebsPosition.NACHLAUF = 1500; // … und nach jedem Neuzeichnen noch so lange (die Antwort des Diensts kommt später) …
  PebsPosition.MAX = 10000; // … höchstens aber so lange

  // ------------------------------------------------------------------ Rückmeldung beim Speichern (gleich in allen peBs-Karten)
  // Der gedrückte Knopf blinkt „Wird gespeichert …“, danach steht dort „✓ Gespeichert“ oder „✗ Nicht gespeichert“ mit dem
  // Grund darunter. Der Zustand hängt am Merkmal des Knopfs (Aktion, Formular, Kennung, Beschriftung) und übersteht so
  // das Neuzeichnen der Karte. arbeit() meldet: false = nicht gespeichert, Text = nicht gespeichert mit Grund,
  // Fehler werfen = nicht gespeichert mit Fehlertext, null = abgebrochen bzw. Rückfrage (keine Anzeige),
  // alles andere = gespeichert.
  class PebsSpeichern {
    constructor(wurzel) {
      this.wurzel = wurzel;
      this.stand = null;
      this.geaendert = new Set();
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsSpeichern.STIL);
        wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
      } catch (e) {
        /* ohne eigenen Stil: nur der Text am Knopf wechselt */
      }
      this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
    }

    static merkmal(knopf) {
      const attr = (el) => [...el.attributes]
        .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name))
        .map((a) => `${a.name}=${a.value}`).join(",");
      const teile = [`${knopf.tagName}[${attr(knopf)}]`];
      const form = knopf.closest("form");
      if (form) {
        teile.push(`form[${attr(form)}]`);
        form.querySelectorAll('input[type="hidden"]').forEach((i) => teile.push(`${i.name}=${i.value}`));
      }
      for (let el = knopf.parentElement; el; el = el.parentElement) {
        const d = el.dataset || {};
        if (el !== form && (d.id || d.key || d.uid)) {
          teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
          break;
        }
      }
      teile.push(knopf._pebsSp ? knopf._pebsSp.text : (knopf.textContent || "").trim());
      return teile.join("|");
    }

    // arbeit ausführen und den Stand am Knopf zeigen; texte: {laeuft, ok, fehler} ersetzt die Standardtexte
    async speichern(knopf, arbeit, texte = {}) {
      if (!knopf || !knopf.isConnected) return arbeit();
      const merkmal = PebsSpeichern.merkmal(knopf);
      if (this.stand && this.stand.merkmal === merkmal && this.stand.phase === "laeuft") return undefined; // läuft schon
      this.beenden();
      const s = {
        merkmal, phase: "laeuft", grund: "",
        texte: { laeuft: "Wird gespeichert …", ok: "✓ Gespeichert", fehler: "✗ Nicht gespeichert", ...texte },
      };
      this.stand = s;
      this.anwenden();
      const beginn = Date.now();
      let ergebnis;
      let grund = "";
      try {
        ergebnis = await arbeit();
      } catch (e) {
        ergebnis = false;
        grund = String(e?.message || e || "");
      }
      if (ergebnis === null && !grund) {
        if (this.stand === s) this.beenden();
        return null;
      }
      if (typeof ergebnis === "string") grund = ergebnis;
      const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
      const rest = 450 - (Date.now() - beginn); // „Wird gespeichert …“ kurz sichtbar lassen
      if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
      if (this.stand !== s) return ergebnis;
      s.phase = ok ? "ok" : "fehler";
      s.grund = ok ? "" : grund;
      this.anwenden();
      clearTimeout(this.uhr);
      this.uhr = setTimeout(() => {
        if (this.stand === s) this.beenden();
      }, ok ? 2500 : 6000);
      return ergebnis;
    }

    anwenden() {
      const s = this.stand;
      if (!s || !this.wurzel) return;
      this.beobachter?.disconnect();
      try {
        for (const k of this.wurzel.querySelectorAll("button")) {
          const merk = k._pebsSp ? k._pebsSp.merkmal : PebsSpeichern.merkmal(k);
          if (merk === s.merkmal) this.zeigen(k, s);
        }
      } finally {
        this.beobachter?.observe(this.wurzel, { childList: true, subtree: true });
      }
    }

    zeigen(k, s) {
      if (!k._pebsSp) {
        k._pebsSp = { merkmal: s.merkmal, html: k.innerHTML, text: (k.textContent || "").trim(), phase: "" };
        this.geaendert.add(k);
      }
      if (k._pebsSp.phase === s.phase) return;
      k._pebsSp.phase = s.phase;
      k.classList.remove("pebs-sp-laeuft", "pebs-sp-ok", "pebs-sp-fehler");
      k.classList.add(`pebs-sp-${s.phase}`);
      k.textContent = s.texte[s.phase];
      if (s.phase === "laeuft") k.setAttribute("aria-busy", "true");
      else k.removeAttribute("aria-busy");
      // Liegt der Knopf nach dem Neuzeichnen in einem zugeklappten Bereich, steht der Stand an dessen Überschrift
      let zu = null;
      for (let el = k.parentElement; el && el !== this.wurzel; el = el.parentElement) {
        if (el.tagName === "DETAILS" && !el.open) zu = el;
      }
      const ueberschrift = zu && zu.querySelector(":scope > summary");
      k._pebsSpMarke?.remove();
      k._pebsSpMarke = null;
      if (ueberschrift) {
        const m = document.createElement("span");
        m.className = `pebs-sp-marke pebs-sp-${s.phase}`;
        m.textContent = s.texte[s.phase];
        ueberschrift.appendChild(m);
        k._pebsSpMarke = m;
      }
      k._pebsSpGrund?.remove();
      if (s.phase === "fehler" && s.grund) {
        const g = document.createElement("span");
        g.className = "pebs-sp-grund";
        g.setAttribute("role", "alert");
        g.textContent = s.grund;
        if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
        else k.insertAdjacentElement("afterend", g);
        k._pebsSpGrund = g;
      }
    }

    beenden() {
      clearTimeout(this.uhr);
      this.stand = null;
      this.beobachter?.disconnect();
      for (const k of this.geaendert) {
        k._pebsSpGrund?.remove();
        k._pebsSpMarke?.remove();
        if (k.isConnected && k._pebsSp) {
          k.innerHTML = k._pebsSp.html;
          k.classList.remove("pebs-sp-laeuft", "pebs-sp-ok", "pebs-sp-fehler");
          k.removeAttribute("aria-busy");
        }
        delete k._pebsSp;
        delete k._pebsSpGrund;
        delete k._pebsSpMarke;
      }
      this.geaendert.clear();
    }
  }
  PebsSpeichern.STIL = `
    .pebs-sp-laeuft { pointer-events:none; cursor:progress; animation:pebs-sp-blinken .9s ease-in-out infinite; }
    .pebs-sp-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
    .pebs-sp-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important; }
    .pebs-sp-marke { display:inline-block; margin-left:8px; padding:1px 8px; border-radius:10px; font-size:.78rem; font-weight:600; vertical-align:middle; }
    .pebs-sp-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
    @keyframes pebs-sp-blinken { 50% { opacity:.35; } }
    @media (prefers-reduced-motion: reduce) { .pebs-sp-laeuft { animation:none; opacity:.6; } }
  `;

  // ------------------------------------------------------------------ Animierter Aktualisieren-Knopf (gleich in allen peBs-Karten)
  // Knöpfe, die Daten neu holen, tragen data-pebs-ak. Gedrückt dreht sich das ⟳, ein Lichtstreifen läuft über den Knopf und
  // dort steht „Wird aktualisiert …“; danach steht kurz „Aktualisiert“ mit ✓ (grün) oder „Nicht aktualisiert“ (rot, Grund
  // darunter). Läuft eine Aktualisierung im Hintergrund (Zeitplan, anderes Gerät), setzt die Karte data-pebs-ak="laeuft" –
  // dann dreht sich der Knopf ebenso (ohne ✓ am Ende). Der Zustand hängt am Merkmal des Knopfs (Aktion,
  // Kennung, Beschriftung) und übersteht das Neuzeichnen der Karte; die Drehung läuft dabei ohne Sprung weiter. Eigene
  // Texte: data-pebs-ak-text="Wird eingelesen …|Eingelesen|Nicht eingelesen" am Knopf oder optionen beim Drücken.
  // Einbinden: PebsAktualisieren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  // Drücken: PebsAktualisieren.anbinden(wurzel).aktualisieren(knopf, arbeit, optionen). arbeit() meldet: false = nicht
  // aktualisiert, Text = nicht aktualisiert mit Grund, Fehler werfen = nicht aktualisiert mit Fehlertext, null = abgebrochen
  // (keine Anzeige), alles andere = aktualisiert. optionen: { laeuft, ok, fehler } ersetzt die Texte; warten (ms, Standard
  // 15 s): so lange weiterdrehen, wie die Karte den Knopf danach noch als laufend zeigt.
  class PebsAktualisieren {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let a = PebsAktualisieren.gebunden.get(wurzel);
      if (!a) {
        a = new PebsAktualisieren(wurzel);
        PebsAktualisieren.gebunden.set(wurzel, a);
      }
      return a;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.staende = new Map(); // Merkmal → { phase, beginn, texte, grund }
      this.extern = new Map(); // Merkmal → Beginn einer Aktualisierung, die die Karte als laufend zeigt
      this.geaendert = new Set();
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsAktualisieren.STIL);
        wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
      } catch (e) {
        /* ohne eigenen Stil: nur Symbol und Text wechseln */
      }
      this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
      this.anwenden();
    }

    static merkmal(knopf) {
      if (knopf._pebsAk) return knopf._pebsAk.merkmal;
      const attr = (el) => [...el.attributes]
        .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name) && !a.name.startsWith("data-pebs-"))
        .map((a) => `${a.name}=${a.value}`).join(",");
      const teile = [`${knopf.tagName}[${attr(knopf)}]`];
      for (let el = knopf.parentElement; el; el = el.parentElement) {
        const d = el.dataset || {};
        if (d.id || d.key || d.uid) {
          teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
          break;
        }
      }
      teile.push((knopf.textContent || "").trim());
      return teile.join("|");
    }

    static texte(knopf, s) {
      const [laeuft, ok, fehler] = String(knopf.getAttribute("data-pebs-ak-text") || "").split("|");
      const eigen = Object.fromEntries(Object.entries({ laeuft, ok, fehler }).filter(([, t]) => t));
      return { ...PebsAktualisieren.TEXTE, ...eigen, ...(s ? s.texte : {}) };
    }

    // Zeigt die Karte den Knopf (nach dem Neuzeichnen) als laufend?
    laeuftExtern(merkmal) {
      if (typeof this.wurzel.querySelectorAll !== "function") return false;
      return [...this.wurzel.querySelectorAll('[data-pebs-ak="laeuft"]')].some((k) => PebsAktualisieren.merkmal(k) === merkmal);
    }

    // arbeit ausführen und den Stand am Knopf zeigen
    async aktualisieren(knopf, arbeit, optionen = {}) {
      if (!knopf || !knopf.isConnected) return arbeit();
      if (!knopf.hasAttribute("data-pebs-ak")) knopf.setAttribute("data-pebs-ak", "");
      const merkmal = PebsAktualisieren.merkmal(knopf);
      const alt = this.staende.get(merkmal);
      if (alt && alt.phase === "laeuft") return undefined; // läuft schon
      clearTimeout(alt?.uhr);
      const { warten = 15000, ...texte } = optionen || {};
      const s = { merkmal, phase: "laeuft", beginn: this.extern.get(merkmal) ?? Date.now(), grund: "", texte };
      this.staende.set(merkmal, s);
      this.anwenden();
      const start = Date.now();
      let ergebnis;
      let grund = "";
      try {
        ergebnis = await arbeit();
      } catch (e) {
        ergebnis = false;
        grund = String(e?.message || e || "");
      }
      if (ergebnis === null && !grund) {
        if (this.staende.get(merkmal) === s) this.loesen(merkmal);
        return null;
      }
      if (typeof ergebnis === "string") grund = ergebnis;
      const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
      const rest = 1000 - (Date.now() - start); // mindestens eine Umdrehung – man sieht, dass der Druck ankam
      if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
      // Zeigt die Karte noch „läuft“ (Arbeit im Hintergrund), weiterdrehen, bis sie fertig meldet
      const bis = Date.now() + warten;
      while (ok && this.staende.get(merkmal) === s && Date.now() < bis && this.laeuftExtern(merkmal)) {
        await new Promise((fertig) => setTimeout(fertig, 250));
      }
      if (this.staende.get(merkmal) !== s) return ergebnis;
      this.extern.delete(merkmal); // das ✓ kommt von hier, nicht noch einmal vom Ende im Hintergrund
      s.phase = ok ? "ok" : "fehler";
      s.grund = ok ? "" : grund;
      this.anwenden();
      s.uhr = setTimeout(() => {
        if (this.staende.get(merkmal) === s) this.loesen(merkmal);
      }, ok ? 2200 : 6000);
      return ergebnis;
    }

    loesen(merkmal) {
      clearTimeout(this.staende.get(merkmal)?.uhr);
      this.staende.delete(merkmal);
      this.anwenden();
    }

    anwenden() {
      if (!this.wurzel || typeof this.wurzel.querySelectorAll !== "function") return;
      this.beobachter?.disconnect();
      try {
        const jetzt = Date.now();
        const knoepfe = [...this.wurzel.querySelectorAll("[data-pebs-ak]")];
        const gesehen = new Map(); // Merkmal → läuft laut Karte
        for (const k of knoepfe) {
          const m = PebsAktualisieren.merkmal(k);
          gesehen.set(m, gesehen.get(m) || k.getAttribute("data-pebs-ak") === "laeuft");
        }
        // Lauf im Hintergrund zu Ende (oder Knopf nicht mehr zu sehen): einfach wieder normal – das ✓ gibt es nur nach dem Drücken
        for (const m of this.extern.keys()) {
          if (!gesehen.get(m)) this.extern.delete(m);
        }
        for (const [m, laeuft] of gesehen) {
          if (laeuft && !this.extern.has(m)) this.extern.set(m, this.staende.get(m)?.beginn ?? jetzt);
        }
        for (const k of this.geaendert) {
          if (!k.isConnected) {
            k._pebsAkGrund?.remove();
            this.geaendert.delete(k);
          }
        }
        for (const k of knoepfe) {
          const m = PebsAktualisieren.merkmal(k);
          const s = this.staende.get(m);
          const phase = s ? s.phase : this.extern.has(m) ? "laeuft" : "";
          this.zeigen(k, phase, s, s?.beginn ?? this.extern.get(m) ?? jetzt);
        }
      } finally {
        this.beobachter?.observe(this.wurzel, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-pebs-ak"] });
      }
    }

    zeigen(k, phase, s, beginn) {
      if (!phase) {
        if (k._pebsAk) this.zuruecksetzen(k);
        return;
      }
      const grund = phase === "fehler" && s ? s.grund : "";
      if (!k._pebsAk) {
        k._pebsAk = {
          merkmal: PebsAktualisieren.merkmal(k), html: k.innerHTML, phase: "", grund: "",
          titel: k.getAttribute("title"), aria: k.getAttribute("aria-label"),
        };
        this.geaendert.add(k);
      }
      if (k._pebsAk.phase === phase && k._pebsAk.grund === grund) return;
      if (phase === "laeuft" && k._pebsAk.phase !== "laeuft") {
        k.style.setProperty("--pebs-ak-phase", `-${(Date.now() - beginn) % 1000}ms`); // Drehung ohne Sprung fortsetzen
      }
      k._pebsAk.phase = phase;
      k._pebsAk.grund = grund;
      const texte = PebsAktualisieren.texte(k, s);
      const vorlage = document.createElement("template");
      vorlage.innerHTML = k._pebsAk.html;
      const inhalt = vorlage.content;
      const symbol = { laeuft: "mdi:refresh", ok: "mdi:check", fehler: "mdi:alert-circle-outline" }[phase];
      let ikon = inhalt.querySelector("ha-icon");
      if (!ikon) {
        ikon = document.createElement("ha-icon");
        const anderes = inhalt.querySelector("ha-svg-icon, svg");
        if (anderes) anderes.replaceWith(ikon);
        else inhalt.prepend(ikon);
      }
      ikon.setAttribute("icon", symbol);
      ikon.classList.add("pebs-ak-ikon");
      // Beschriftung: der erste Text außerhalb des Symbols bekommt den neuen Text (Leerzeichen davor und danach bleiben),
      // weitere Texte werden leer
      let beschriftet = false;
      const gang = document.createTreeWalker(inhalt, NodeFilter.SHOW_TEXT);
      for (let t = gang.nextNode(); t; t = gang.nextNode()) {
        if (ikon.contains(t) || !t.nodeValue.trim()) continue;
        const [, vor, , nach] = t.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
        t.nodeValue = beschriftet ? "" : vor + texte[phase] + nach;
        beschriftet = true;
      }
      k.replaceChildren(inhalt);
      k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler");
      k.classList.add(`pebs-ak-${phase}`);
      k.classList.toggle("pebs-ak-rund", !beschriftet);
      if (phase === "laeuft") k.setAttribute("aria-busy", "true");
      else k.removeAttribute("aria-busy");
      const titel = grund ? `${texte[phase]}: ${grund}` : texte[phase];
      k.setAttribute("title", titel);
      if (!beschriftet) k.setAttribute("aria-label", titel);
      k._pebsAkGrund?.remove();
      k._pebsAkGrund = null;
      if (grund && beschriftet) {
        const g = document.createElement("span");
        g.className = "pebs-ak-grund";
        g.setAttribute("role", "alert");
        g.textContent = grund;
        if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
        else k.insertAdjacentElement("afterend", g);
        k._pebsAkGrund = g;
      }
    }

    zuruecksetzen(k) {
      const a = k._pebsAk;
      k._pebsAkGrund?.remove();
      k.innerHTML = a.html;
      k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler", "pebs-ak-rund");
      k.removeAttribute("aria-busy");
      k.style.removeProperty("--pebs-ak-phase");
      if (a.titel === null) k.removeAttribute("title");
      else k.setAttribute("title", a.titel);
      if (a.aria === null) k.removeAttribute("aria-label");
      else k.setAttribute("aria-label", a.aria);
      delete k._pebsAk;
      delete k._pebsAkGrund;
      this.geaendert.delete(k);
    }
  }
  PebsAktualisieren.gebunden = new WeakMap();
  PebsAktualisieren.TEXTE = { laeuft: "Wird aktualisiert …", ok: "Aktualisiert", fehler: "Nicht aktualisiert" };
  PebsAktualisieren.STIL = `
    [data-pebs-ak] { transition:transform .12s ease, background-color .25s ease, border-color .25s ease, color .25s ease; }
    [data-pebs-ak]:active { transform:scale(.94); }
    [data-pebs-ak] ha-icon { display:inline-flex; transition:transform .45s ease; }
    @media (hover: hover) {
      [data-pebs-ak]:not(.pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler, :disabled):hover ha-icon { transform:rotate(180deg); }
    }
    .pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler { position:relative; overflow:hidden; opacity:1 !important; }
    .pebs-ak-laeuft { pointer-events:none; cursor:progress; }
    .pebs-ak-laeuft .pebs-ak-ikon { animation:pebs-ak-drehen 1s linear infinite; animation-delay:var(--pebs-ak-phase, 0ms); }
    .pebs-ak-laeuft:not(.pebs-ak-rund)::after {
      content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
      background:linear-gradient(105deg, transparent 30%, rgba(255,255,255,.5) 50%, transparent 70%) no-repeat;
      background:linear-gradient(105deg, transparent 30%, color-mix(in srgb, currentColor 40%, transparent) 50%, transparent 70%) no-repeat;
      background-size:250% 100%; animation:pebs-ak-streifen 1.4s ease-in-out infinite;
    }
    .pebs-ak-laeuft.pebs-ak-rund { color:var(--primary-color, #03a9f4) !important; animation:pebs-ak-puls 1.2s ease-out infinite; }
    .pebs-ak-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
    .pebs-ak-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important;
      animation:pebs-ak-wackeln .45s ease-in-out; }
    .pebs-ak-ok .pebs-ak-ikon { animation:pebs-ak-hupf .5s cubic-bezier(.3, 1.6, .5, 1) both; }
    .pebs-ak-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
    @keyframes pebs-ak-drehen { to { transform:rotate(360deg); } }
    @keyframes pebs-ak-streifen { from { background-position:130% 0; } to { background-position:-30% 0; } }
    @keyframes pebs-ak-puls {
      from { box-shadow:0 0 0 0 rgba(3, 169, 244, .45); box-shadow:0 0 0 0 color-mix(in srgb, var(--primary-color, #03a9f4) 45%, transparent); }
      to { box-shadow:0 0 0 10px rgba(3, 169, 244, 0); box-shadow:0 0 0 10px color-mix(in srgb, var(--primary-color, #03a9f4) 0%, transparent); }
    }
    @keyframes pebs-ak-hupf { from { transform:scale(.2) rotate(-120deg); opacity:0; } to { transform:none; opacity:1; } }
    @keyframes pebs-ak-wackeln { 20%, 60% { transform:translateX(-3px); } 40%, 80% { transform:translateX(3px); } }
    @media (prefers-reduced-motion: reduce) {
      .pebs-ak-laeuft .pebs-ak-ikon { animation-duration:2.5s; }
      .pebs-ak-laeuft::after, .pebs-ak-laeuft.pebs-ak-rund, .pebs-ak-ok .pebs-ak-ikon, .pebs-ak-fehler { animation:none; }
    }
  `;

  // ------------------------------------------------------------------ Zeile „Zuletzt aktualisiert“ (gleich in allen peBs-Karten)
  // Steht neben jedem Aktualisieren-Knopf: immer mit Datum und Uhrzeit, z. B. „Zuletzt aktualisiert: 27.12.2026, 17:13 Uhr“.
  // zeit: ISO-Text, Millisekunden oder leer (dann „noch nie“). Reiner Text ohne HTML.
  const pebsStand = (zeit) => {
    const d = new Date(typeof zeit === "string" ? zeit.trim().replace(/^(\d{4}-\d{2}-\d{2}) (?=\d)/, "$1T") : zeit || NaN);
    if (Number.isNaN(d.getTime())) return "Zuletzt aktualisiert: noch nie";
    const z = (n) => String(n).padStart(2, "0");
    return `Zuletzt aktualisiert: ${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}, ${z(d.getHours())}:${z(d.getMinutes())} Uhr`;
  };
  // ------------------------------------------------------------------ Ende „Animierter Aktualisieren-Knopf“

  // ------------------------------------------------------------------ Suchfeld bleibt beim Tippen stehen
  // Mit innerHTML verlor ein Suchfeld nach jedem Buchstaben den Cursor (die Tastatur schloss sich). Deshalb:
  // einsetzen() lässt das Suchfeld, in das gerade getippt wird, samt seinen Vorfahren stehen und ersetzt nur alles daneben
  // (passt der Aufbau nicht, wie bisher alles). setzen() wählt ein neu gezeichnetes Feld wieder aus – notfalls einen
  // Schritt später, denn die neue ha-card zeigt ihren Inhalt erst, wenn Lit gezeichnet hat; vorher wirkt focus() nicht.
  class PebsFeld {
    static einsetzen(w, html, sel) {
      const feld = sel ? w.activeElement : null;
      let vorlage = null;
      let neu = null;
      if (feld?.localName === "input" && feld.type === "search" && feld.matches(sel)) {
        vorlage = document.createElement("template");
        vorlage.innerHTML = html;
        neu = vorlage.content.querySelector(sel);
      }
      const kette = (el, wurzel) => { const k = []; for (let n = el; n && n !== wurzel; n = n.parentNode) k.unshift(n); return k; };
      const alt = neu ? kette(feld, w) : [];
      const ziel = neu ? kette(neu, vorlage.content) : [];
      if (!alt.length || alt.length !== ziel.length || alt.some((n, i) => n.localName !== ziel[i].localName)) {
        w.innerHTML = html;
        return;
      }
      let eltern = w;
      let neueEltern = vorlage.content;
      alt.forEach((bleibt, i) => {
        const ersatz = ziel[i];
        for (const n of [...eltern.childNodes]) if (n !== bleibt) n.remove();
        const kinder = [...neueEltern.childNodes];
        const stelle = kinder.indexOf(ersatz);
        for (const n of kinder.slice(0, stelle)) eltern.insertBefore(n, bleibt);
        for (const n of kinder.slice(stelle + 1)) eltern.appendChild(n);
        // Merkmale übernehmen; das Feld selbst bleibt, wie es ist, und eigene Elemente wie ha-card behalten ihre
        if (bleibt !== feld) {
          if (!bleibt.localName.includes("-")) for (const a of [...bleibt.attributes]) if (!ersatz.hasAttribute(a.name)) bleibt.removeAttribute(a.name);
          for (const a of [...ersatz.attributes]) if (bleibt.getAttribute(a.name) !== a.value) bleibt.setAttribute(a.name, a.value);
        }
        eltern = bleibt;
        neueEltern = ersatz;
      });
    }

    static setzen(w, el, a = null, b = a) {
      if (!el || w.activeElement === el) return;
      const versuch = () => {
        el.focus({ preventScroll: true });
        if (w.activeElement !== el) return false;
        try { if (a !== null && a !== undefined) el.setSelectionRange(a, b); } catch (_e) { /* nicht jedes Feld */ }
        return true;
      };
      if (versuch()) return;
      Promise.resolve(w.querySelector("ha-card")?.updateComplete).then(() => {
        if (el.isConnected && !w.activeElement) versuch();
      });
    }
  }

  // ------------------------------------------------------------------ Auswahllisten von A bis Z (gleich in allen peBs-Karten)
  // Regel des Nutzers (30.12.2026): Auswahllisten sind alphabetisch von A bis Z sortiert – deutsch, Groß/klein egal, Umlaute
  // beim Grundbuchstaben, Zahlen nach ihrem Wert. Sortiert werden alle <datalist> (Vorschläge beim Tippen) und jedes
  // <select> mit dem Attribut data-pebs-az. Oben bleiben Einträge mit leerem Wert („alle“, „automatisch“, „bitte wählen“),
  // unten Einträge zum Neuanlegen (Wert beginnt mit „+“ oder „__“, oder ist „-“). Die Auswahl bleibt erhalten. Kein
  // data-pebs-az bekommen Listen mit eigener Reihenfolge: Zeiträume, Jahre, Sortierung, Zustand, Einheiten, Stufen.
  // Eine <datalist> mit eigener Reihenfolge bekommt data-pebs-az="aus".
  // Einbinden: PebsAz.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  class PebsAz {
    static vergleich(a, b) {
      return String(a ?? "").localeCompare(String(b ?? ""), "de", { sensitivity: "base", numeric: true });
    }

    static ordnen(wurzel) {
      for (const liste of wurzel.querySelectorAll("select[data-pebs-az], datalist")) {
        if (liste.getAttribute("data-pebs-az") === "aus") continue;
        const wahl = liste.tagName === "SELECT";
        const vorher = wahl ? liste.value : null;
        let bewegt = false;
        for (const eltern of [liste, ...liste.querySelectorAll("optgroup")]) {
          const alt = [...eltern.children].filter((o) => o.tagName === "OPTION");
          if (alt.length < 2) continue;
          const neu = alt.map((o, i) => {
            const wert = o.hasAttribute("value") ? o.getAttribute("value") : o.textContent.trim();
            const rang = !wahl ? 1 : wert === "" ? 0 : /^(\+|__)|^-$/.test(wert) ? 2 : 1;
            return { o, i, rang, text: (wahl ? o.textContent : wert || o.textContent).trim() };
          }).sort((a, b) => a.rang - b.rang || (a.rang === 1 ? PebsAz.vergleich(a.text, b.text) : 0) || a.i - b.i).map((x) => x.o);
          if (neu.every((o, i) => o === alt[i])) continue;
          const platz = alt.map((o) => { const p = document.createComment(""); eltern.replaceChild(p, o); return p; });
          platz.forEach((p, i) => eltern.replaceChild(neu[i], p));
          bewegt = true;
        }
        if (bewegt && wahl && liste.value !== vorher) liste.value = vorher;
      }
    }

    static anbinden(wurzel) {
      if (!wurzel || PebsAz.gebunden.has(wurzel) || typeof MutationObserver === "undefined") return;
      PebsAz.gebunden.add(wurzel);
      const beobachter = new MutationObserver(() => lauf());
      const lauf = () => {
        beobachter.disconnect(); // das eigene Umsortieren nicht wieder beobachten
        try { PebsAz.ordnen(wurzel); } catch (_e) { /* eine Liste, die sich nicht sortieren lässt, bleibt, wie sie ist */ }
        beobachter.observe(wurzel, { childList: true, subtree: true });
      };
      lauf();
    }
  }
  PebsAz.gebunden = new WeakSet();
  // ------------------------------------------------------------------ Ende „Auswahllisten von A bis Z“

  // ------------------------------------------------------------------ ✕ zum Leeren (gleich in allen peBs-Karten)
  // Jedes Eingabe- und Suchfeld (Text, Zahl, Suche, E-Mail, Telefon, Passwort, mehrzeilig) zeigt rechts ein ✕, sobald etwas
  // drinsteht: in Suchfeldern immer, in den anderen Feldern, solange man darin schreibt (am Rechner auch beim Darüberfahren).
  // Ein Tipp aufs ✕ leert das Feld und meldet das der Karte wie getippt: „input“ sofort, „change“ beim Verlassen des Felds –
  // oder sofort, wenn das Feld nicht ausgewählt war. Ein Suchfeld, das nicht ausgewählt war, wird dabei nicht ausgewählt
  // (am Handy geht keine Tastatur auf). Strg+Z direkt danach holt den Text zurück. Am Aufbau der Karte ändert sich nichts:
  // Das ✕ ist ein Hintergrundbild im Feld, ein Tipp in seinen Bereich wird abgefangen. Ohne ✕ bleiben Datum und Uhrzeit,
  // schreibgeschützte Felder und Felder mit data-pebs-x="aus" (z. B. mit eigenem Knopf zum Leeren).
  // Einbinden: PebsLeeren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  class PebsLeeren {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let l = PebsLeeren.gebunden.get(wurzel);
      if (!l) {
        l = new PebsLeeren(wurzel);
        PebsLeeren.gebunden.set(wurzel, l);
      }
      return l;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      this.treffer = null;
      this.ueber = null;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsLeeren.stil());
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
      } catch (e) {
        return; // ältere Browser oder Tests ohne echtes DOM: ohne ✕
      }
      if (typeof wurzel.addEventListener !== "function") return;
      this.markieren(wurzel);
      if (typeof MutationObserver !== "undefined") {
        new MutationObserver((liste) => {
          for (const m of liste) for (const n of m.addedNodes) if (n.nodeType === 1) this.markieren(n);
        }).observe(wurzel, { childList: true, subtree: true });
      }
      const an = (art, f) => wurzel.addEventListener(art, f, true);
      an("pointerdown", (e) => this.runter(e));
      an("mousedown", (e) => {
        // Ohne frisches pointerdown hier prüfen: Am Handy schluckt der Griff zum Vergrößern niedriger Textfelder (unten rechts,
        // für Finger größer) die Berührung, nur mousedown und click kommen an (seit 28.12.2026).
        const t = this.treffer;
        if (!t || t.el !== e.target || Date.now() - t.zeit > 2500) this.runter(e);
        if (this.treffer && this.treffer.el === e.target) e.preventDefault(); // Fokus und Einfügemarke bleiben, wo sie sind
      });
      an("click", (e) => this.klick(e));
      an("pointerover", (e) => {
        if (e.pointerType === "mouse") this.breite(e.target);
      });
      an("pointermove", (e) => this.zeiger(e));
      an("pointerout", (e) => {
        if (e.target === this.ueber) this.zeiger(null);
      });
      an("focusin", (e) => this.breite(e.target));
      an("focusout", (e) => this.verlassen(e.target));
      an("input", (e) => {
        if (e.isTrusted && e.target) delete e.target._pebsLeerAlt; // danach selbst getippt: Strg+Z wie gewohnt
        if (e.target && e.target.localName === "textarea") this.breite(e.target); // Rollbalken kann dazukommen
      });
      an("change", (e) => {
        if (e.target) delete e.target._pebsLeerOffen;
      });
      an("keydown", (e) => this.taste(e));
    }

    static feld(el) {
      if (!el || el.nodeType !== 1) return false;
      if (el.localName === "textarea") return true;
      return el.localName === "input" && PebsLeeren.TYPEN.includes(el.type);
    }

    static suche(el) {
      if (el.type === "search" || el.getAttribute("role") === "searchbox") return true;
      const d = el.dataset ? Object.values(el.dataset) : [];
      const text = [el.name, el.getAttribute("class"), el.getAttribute("aria-label"), el.getAttribute("placeholder"), ...d].join(" ");
      return /such|search|filter/i.test(text);
    }

    // Felder kennzeichnen; ohne Platzhalter bekommen sie einen leeren, damit :placeholder-shown „leer“ anzeigt
    markieren(knoten) {
      const liste = PebsLeeren.feld(knoten) ? [knoten] : knoten.querySelectorAll ? knoten.querySelectorAll("input, textarea") : [];
      for (const el of liste) {
        if (!PebsLeeren.feld(el) || el.hasAttribute("data-pebs-x")) continue;
        const suche = PebsLeeren.suche(el);
        el.setAttribute("data-pebs-x", suche ? "suche" : "");
        if (!(el.getAttribute("placeholder") || "").trim()) el.setAttribute("placeholder", " ");
        if (suche && el.isConnected) this.breite(el);
      }
    }

    aktiv(el) {
      const a = el && el.getAttribute("data-pebs-x");
      return a !== null && a !== undefined && a !== "aus";
    }

    // Schmale Felder bekommen ein kleineres ✕; in mehrzeiligen Feldern rückt es links neben den Rollbalken
    breite(el) {
      if (!PebsLeeren.feld(el) || !this.aktiv(el)) return;
      if (el.localName === "textarea") {
        const st = getComputedStyle(el);
        const rb = el.offsetWidth - el.clientWidth - (parseFloat(st.borderLeftWidth) || 0) - (parseFloat(st.borderRightWidth) || 0);
        const neu = rb > 0 ? `${rb}px` : "";
        if (el.style.getPropertyValue("--pebs-x-rb") !== neu) {
          if (neu) el.style.setProperty("--pebs-x-rb", neu);
          else el.style.removeProperty("--pebs-x-rb");
        }
        return;
      }
      const w = el.offsetWidth;
      if (w) el.toggleAttribute("data-pebs-x-eng", w < 110);
    }

    leer(el) {
      try {
        return el.matches(":placeholder-shown");
      } catch (e) {
        return !el.value;
      }
    }

    // Ist das ✕ gerade zu sehen?
    sichtbar(el, e) {
      if (!this.aktiv(el) || el.readOnly || el.disabled || this.leer(el)) return false;
      if (el.getAttribute("data-pebs-x") === "suche" || this.wurzel.activeElement === el) return true;
      if (!e || e.pointerType !== "mouse") return false;
      try {
        return matchMedia("(any-hover: hover)").matches;
      } catch (x) {
        return true;
      }
    }

    // Liegt der Zeiger auf dem ✕? Rechts im Feld, bei mehrzeiligen Feldern oben rechts
    imX(el, e) {
      const r = el.getBoundingClientRect();
      if (!r.width) return false;
      const st = getComputedStyle(el);
      const rechts = el.localName === "textarea" // mehrzeilig: links vom Rollbalken
        ? r.left + (parseFloat(st.borderLeftWidth) || 0) + el.clientWidth
        : r.right - (parseFloat(st.borderRightWidth) || 0);
      const breite = el.hasAttribute("data-pebs-x-eng") ? 26 : 34;
      if (e.clientX < rechts - breite || e.clientX > rechts + 1) return false;
      if (el.localName === "textarea") return e.clientY <= r.top + (parseFloat(st.borderTopWidth) || 0) + 34;
      return true;
    }

    runter(e) {
      this.treffer = null;
      const el = e.target;
      if (e.button || !PebsLeeren.feld(el) || !this.sichtbar(el, e) || !this.imX(el, e)) return;
      this.treffer = { el, fokus: this.wurzel.activeElement === el, zeit: Date.now() };
    }

    klick(e) {
      const t = this.treffer;
      this.treffer = null;
      if (!t || t.el !== e.target || e.button || Date.now() - t.zeit > 2500 || !this.imX(t.el, e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.leeren(t.el, t.fokus);
    }

    leeren(el, fokus) {
      el._pebsLeerAlt = el.value;
      el.value = "";
      this.melden(el, fokus);
      if (fokus && !el.isConnected) this.wiederfinden(el); // die Karte hat das Feld neu gezeichnet: dort weiterschreiben
    }

    // input sofort; change beim Verlassen des Felds wie beim Tippen – oder sofort, wenn es nicht ausgewählt ist
    melden(el, fokus) {
      let ereignis;
      try {
        ereignis = new InputEvent("input", { bubbles: true, composed: true, inputType: "deleteContentBackward" });
      } catch (x) {
        ereignis = new Event("input", { bubbles: true, composed: true });
      }
      el.dispatchEvent(ereignis);
      if (fokus && el.isConnected && this.wurzel.activeElement === el) el._pebsLeerOffen = true;
      else el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    verlassen(el) {
      if (!el || !el._pebsLeerOffen) return;
      delete el._pebsLeerOffen;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    wiederfinden(alt) {
      const merkmal = (el) => [el.localName, el.type, el.name, el.getAttribute("class"),
        ...[...el.attributes].filter((a) => a.name.startsWith("data-") && !a.name.startsWith("data-pebs-x")).map((a) => `${a.name}=${a.value}`)].join("|");
      const m = merkmal(alt);
      const gleich = [...this.wurzel.querySelectorAll("input, textarea")].filter((el) => merkmal(el) === m);
      if (gleich.length === 1) {
        try {
          gleich[0].focus({ preventScroll: true });
        } catch (x) {
          /* nichts */
        }
      }
    }

    // Strg+Z gleich nach dem Leeren holt den Text zurück
    taste(e) {
      const el = e.target;
      if (!el || el._pebsLeerAlt === undefined || el.value !== "") return;
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== "z") return;
      e.preventDefault();
      const alt = el._pebsLeerAlt;
      delete el._pebsLeerAlt;
      el.value = alt;
      const offen = el._pebsLeerOffen;
      delete el._pebsLeerOffen;
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      if (!offen) el.dispatchEvent(new Event("change", { bubbles: true })); // war das Leeren schon gemeldet, auch das Zurückholen
    }

    // Maus über dem ✕: Hand als Zeiger, ✕ dunkler
    zeiger(e) {
      const el = e && e.pointerType === "mouse" && PebsLeeren.feld(e.target) && this.sichtbar(e.target, e) && this.imX(e.target, e)
        ? e.target : null;
      if (el === this.ueber) return;
      if (this.ueber) this.ueber.removeAttribute("data-pebs-x-ueber");
      this.ueber = el;
      if (el) el.setAttribute("data-pebs-x-ueber", "");
    }

    static stil() {
      const bild = (deckung) => `url("data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><circle cx='12' cy='12' r='10' fill='#7a7a7a' fill-opacity='${deckung}'/>`
        + "<path d='M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6' stroke='#fff' stroke-width='2.2' stroke-linecap='round'/></svg>")}")`;
      const v = '[data-pebs-x]:not([data-pebs-x="aus"]):not(:placeholder-shown):read-write';
      const zu = (z) => [`${v}:is(:focus, [data-pebs-x="suche"])${z}`];
      const ueber = (z) => [`${v}:hover${z}`];
      const regel = (sel, inhalt) => `${sel.join(", ")} { ${inhalt} }`;
      const an = `padding-right:30px !important; background-image:${bild(0.6)} !important; background-repeat:no-repeat !important;
        background-size:18px 18px !important; background-position:right 7px center !important; background-origin:padding-box !important;`;
      const eng = "padding-right:24px !important; background-size:15px 15px !important; background-position:right 5px center !important;";
      const oben = "background-position:right calc(7px + var(--pebs-x-rb, 0px)) top 7px !important;";
      const ohneDreher = "-webkit-appearance:none; appearance:none; margin:0;";
      return `
        ${regel(zu(""), an)}
        ${regel(zu("[data-pebs-x-eng]"), eng)}
        ${regel(zu("").map((s) => `textarea${s}`), oben)}
        ${regel(zu("[data-pebs-x-eng]").map((s) => `input[type="number"]${s}::-webkit-inner-spin-button`), ohneDreher)}
        @media (any-hover: hover) {
          ${regel(ueber(""), an)}
          ${regel(ueber("[data-pebs-x-eng]"), eng)}
          ${regel(ueber("").map((s) => `textarea${s}`), oben)}
          ${regel(ueber("[data-pebs-x-eng]").map((s) => `input[type="number"]${s}::-webkit-inner-spin-button`), ohneDreher)}
          ${v}[data-pebs-x-ueber] { cursor:pointer !important; background-image:${bild(0.9)} !important; }
        }
        textarea[data-pebs-x]:not([data-pebs-x="aus"]):read-write { padding-right:30px !important; }
        input[type="search"][data-pebs-x]:not([data-pebs-x="aus"])::-webkit-search-cancel-button { -webkit-appearance:none; appearance:none; display:none; }
      `;
    }
  }
  PebsLeeren.TYPEN = ["text", "search", "number", "email", "url", "tel", "password"];
  PebsLeeren.gebunden = new WeakMap();
  // ------------------------------------------------------------------ Ende „✕ zum Leeren“

  // ------------------------------------------------------------------ Markieren und kopieren (gleich in allen peBs-Karten)
  // Home Assistant sperrt im Dashboard das Markieren (hui-root: user-select:none). Der Baustein macht Texte und Zahlen der
  // Karte wieder markierbar (am Handy lange drücken, am Rechner ziehen oder doppelklicken); Knöpfe, Reiter und Schalter
  // bleiben ausgenommen. Solange etwas markiert oder ein Zettel offen ist, hält halten() das Neuzeichnen an und holt es
  // danach nach. Der Klick am Ende einer Markierung löst nichts aus. In Diagrammen öffnet ein Tipp auf einen Teil mit
  // data-tip (HTML) oder SVG-<title> einen Zettel mit den Werten: Er bleibt stehen, bis woanders getippt wird, lässt sich
  // markieren und kopiert mit „Kopieren“ alles. zeigen(html|{text}, ereignis, element[, behaelter]) öffnet ihn auch für eigene Tooltips.
  // Optionen: nurIn = nur diese Teile markierbar, tips = eigene Tooltips der Karte (bei offenem Zettel ausgeblendet),
  // aktionen = weitere Teile, die selbst etwas tun (dort kein Zettel), titel = auch der Hinweistext (title) von HTML-Teilen.
  class PebsMarkieren {
    constructor(wurzel, optionen = {}) {
      this.wurzel = wurzel;
      this.opt = optionen;
      this.wartet = new Map(); // aufgeschobenes Neuzeichnen, je Aufruf nur das letzte
      this.zettelEl = null;
      this.tippsBlatt = null;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsMarkieren.stil(optionen));
        const neu = [blatt];
        if (optionen.tips) {
          this.tippsBlatt = new CSSStyleSheet();
          this.tippsBlatt.replaceSync(`${optionen.tips} { visibility:hidden !important; }`);
          this.tippsBlatt.disabled = true;
          neu.push(this.tippsBlatt);
        }
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), ...neu];
      } catch (e) {
        /* ältere Browser: ohne eigenen Stil */
      }
      if (!wurzel || typeof wurzel.addEventListener !== "function") return; // ohne echtes DOM (Tests)
      wurzel.addEventListener("pointerdown", (e) => this._runter(e), true);
      wurzel.addEventListener("click", (e) => this._klickVorher(e), true);
      wurzel.addEventListener("click", (e) => this._klickNachher(e));
      PebsMarkieren.global();
    }

    static stil(o) {
      return `${o.nurIn || ":host"} { -webkit-user-select:text; user-select:text; -webkit-touch-callout:default; }
      ${PebsMarkieren.NICHT_MARKIERBAR} { -webkit-user-select:none; user-select:none; }
      input, textarea, [contenteditable]:not([contenteditable="false"]) { -webkit-user-select:text; user-select:text; }
      .pebs-mk-zettel { position:absolute; z-index:30; box-sizing:border-box; min-width:130px; max-width:min(300px, calc(100% - 8px));
        padding:8px 10px 6px; border-radius:10px; border:1px solid var(--divider-color, #ddd); text-align:left; white-space:normal;
        background:var(--card-background-color, var(--ha-card-background, #fff)); color:var(--primary-text-color, #212121);
        box-shadow:0 4px 14px rgba(0,0,0,.22); font-size:.82rem; line-height:1.4; font-weight:normal; letter-spacing:normal;
        -webkit-user-select:text; user-select:text; pointer-events:auto; cursor:auto; }
      .pebs-mk-inhalt { overflow-wrap:anywhere; }
      .pebs-mk-inhalt.pebs-mk-text { white-space:pre-line; }
      .pebs-mk-leiste { display:flex; justify-content:flex-end; gap:6px; margin-top:6px; }
      .pebs-mk-zettel button { all:unset; display:inline-flex; align-items:center; box-sizing:border-box; padding:3px 10px; min-height:26px;
        border-radius:13px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.78rem; line-height:1.2;
        color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
      .pebs-mk-zettel button:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
      .pebs-mk-zettel button.pebs-mk-zu { color:var(--secondary-text-color, #727272); }`;
    }

    // Markierter Text in dieser Karte?
    markiert() {
      let s = null;
      try {
        s = this.wurzel.getSelection ? this.wurzel.getSelection() : document.getSelection();
      } catch (e) {
        s = null;
      }
      if (!s || s.isCollapsed || !s.rangeCount || !String(s).trim()) return false;
      const drin = (n) => !!n && (n === this.wurzel.host || this.wurzel.contains(n));
      if (drin(s.anchorNode) || drin(s.focusNode)) return true;
      try {
        const r = s.getComposedRanges ? s.getComposedRanges({ shadowRoots: [this.wurzel] })[0] : null;
        return !!r && (drin(r.startContainer) || drin(r.endContainer));
      } catch (e) {
        return false;
      }
    }

    belegt() {
      if (this.zettelEl && !this.zettelEl.isConnected) this.zettelZu(false);
      return !!this.zettelEl || this.markiert();
    }

    // Am Anfang des Neuzeichnens: if (this._mk.halten(() => this._render())) return; – später kommt jeder Aufruf einmal dran
    halten(weiter) {
      if (!this.belegt()) return false;
      const k = String(weiter);
      this.wartet.delete(k);
      this.wartet.set(k, weiter);
      PebsMarkieren.wartende.add(this);
      return true;
    }

    nachholen() {
      if (PebsMarkieren.unten || this.belegt()) return;
      PebsMarkieren.wartende.delete(this);
      const alle = [...this.wartet.values()];
      this.wartet.clear();
      alle.forEach((f) => {
        try {
          f();
        } catch (e) {
          console.error(e);
        }
      });
    }

    // Knopf antippen beendet die Markierung, damit er wirkt; in Text tippen erledigt der Browser selbst
    _runter(e) {
      if (e.button || !this.markiert()) return;
      let weg = !!this.opt.nurIn;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.matches(PebsMarkieren.STEUERUNG)) {
          weg = true;
          break;
        }
        const st = getComputedStyle(el);
        const us = st.userSelect || st.webkitUserSelect;
        if (us && us !== "auto") {
          weg = us === "none";
          break;
        }
      }
      if (weg) {
        try {
          document.getSelection().removeAllRanges();
        } catch (e2) {
          /* nichts */
        }
      }
    }

    // Ende einer Markierung (ziehen, doppelt oder dreifach klicken): nicht auf- und zuklappen oder auswählen
    _klickVorher(e) {
      if (e.button || !this.markiert()) return;
      let zusammenfassung = false;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.matches(PebsMarkieren.STEUERUNG)) return;
        if (el.localName === "summary") zusammenfassung = true;
      }
      e.stopImmediatePropagation();
      e.stopPropagation();
      if (zusammenfassung) e.preventDefault();
    }

    _klickNachher(e) {
      if (e.button || this.markiert()) return;
      let quelle = null;
      for (const el of e.composedPath()) {
        if (el === this.wurzel) break;
        if (!el || el.nodeType !== 1) continue;
        if (el.classList.contains("pebs-mk-zettel") || el.matches(PebsMarkieren.AKTION)) return;
        if (this.opt.aktionen && el.matches(this.opt.aktionen)) return;
        if (!quelle) quelle = PebsMarkieren.quelle(el, this.opt.titel);
      }
      if (!quelle) return;
      // erst nach den Klick-Handlern der Karte: zeichnet sie dabei neu, war es eine Aktion – dann kein Zettel
      const pfad = e.composedPath();
      const ort = { clientX: e.clientX, clientY: e.clientY, composedPath: () => pfad };
      setTimeout(() => {
        if (quelle.el.isConnected && !this.markiert()) {
          this.zeigen(quelle.html != null ? quelle.html : { text: quelle.text }, ort, quelle.el);
        }
      }, 0);
    }

    static quelle(el, mitTitel) {
      const tip = el.getAttribute("data-tip");
      if (tip && tip.trim()) return { el, html: tip };
      if (typeof SVGElement !== "undefined" && el instanceof SVGElement) {
        const t = [...el.children].find((k) => k.localName === "title");
        const text = t ? t.textContent.trim() : "";
        if (text) return { el, text };
      }
      const titel = mitTitel ? (el.getAttribute("title") || "").trim() : "";
      return titel ? { el, text: titel } : null;
    }

    // Zettel mit den Werten (html: Text mit HTML der Karte, sonst { text }); behaelter: wohin (auch die Wurzel selbst)
    zeigen(inhaltWert, ereignis, el, behaelter) {
      this.zettelZu(false);
      const pfad = ereignis && ereignis.composedPath ? ereignis.composedPath() : [];
      // Kind ohne eigenes Schatten-DOM (dort würde der Zettel nicht gezeigt), sonst die Wurzel selbst
      const ohne = (x) => x && x.nodeType === 1 && !x.shadowRoot && !/^(style|link|script|template)$/.test(x.localName);
      behaelter = behaelter
        || pfad.find((x) => x && x.localName === "ha-card" && this.wurzel.contains(x))
        || (el && el.closest && el.closest("ha-card"))
        || this.wurzel.querySelector("ha-card")
        || [...this.wurzel.children].find(ohne)
        || this.wurzel;
      const mass = behaelter.host || behaelter; // an der Wurzel selbst: an der Karte messen
      const z = document.createElement("div");
      z.className = "pebs-mk-zettel";
      z.setAttribute("role", "dialog");
      z.setAttribute("aria-label", "Werte");
      z.innerHTML = '<div class="pebs-mk-inhalt"></div><div class="pebs-mk-leiste">'
        + '<button type="button" class="pebs-mk-kopieren">Kopieren</button>'
        + '<button type="button" class="pebs-mk-zu" title="Schließen" aria-label="Schließen">✕</button></div>';
      const inhalt = z.firstElementChild;
      if (typeof inhaltWert === "string") inhalt.innerHTML = inhaltWert;
      else {
        inhalt.textContent = (inhaltWert && inhaltWert.text) || "";
        inhalt.classList.add("pebs-mk-text");
      }
      z.querySelector(".pebs-mk-kopieren").addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const k = ev.currentTarget;
        const ok = await PebsMarkieren.kopieren(inhalt.innerText.trim());
        k.textContent = ok ? "✓ Kopiert" : "✗ Nicht kopiert";
        clearTimeout(k._uhr);
        k._uhr = setTimeout(() => { k.textContent = "Kopieren"; }, 1800);
      });
      z.querySelector(".pebs-mk-zu").addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.zettelZu();
      });
      if (getComputedStyle(mass).position === "static") mass.style.position = "relative";
      behaelter.appendChild(z);
      this.zettelEl = z;
      PebsMarkieren.offen.add(this);
      if (this.tippsBlatt) this.tippsBlatt.disabled = false;
      this._legen(z, mass, ereignis, el);
    }

    _legen(z, b, e, el) {
      const er = el && el.getBoundingClientRect ? el.getBoundingClientRect() : b.getBoundingClientRect();
      const x = e && e.clientX ? e.clientX : er.left + er.width / 2;
      const y = e && e.clientY ? e.clientY : er.top + er.height / 2;
      const br = b.getBoundingClientRect();
      const ox = br.left + b.clientLeft;
      const oy = br.top + b.clientTop;
      const zb = z.offsetWidth;
      const zh = z.offsetHeight;
      const bb = b.clientWidth;
      const bh = b.clientHeight;
      const links = Math.max(4, Math.min(x - ox - zb / 2, bb - zb - 4));
      let oben = y - oy + 16;
      if (oben + zh > bh - 4 && y - oy - zh - 16 >= 4) oben = y - oy - zh - 16;
      const st = getComputedStyle(b);
      const schneidet = st.overflowX !== "visible" || st.overflowY !== "visible";
      if (schneidet && (oben + zh > bh - 2 || oben < 2 || zb > bb - 8)) {
        // Karte zu klein und schneidet ab: über allem am Bildschirm festmachen
        z.style.position = "fixed";
        const fl = Math.max(4, Math.min(x - zb / 2, window.innerWidth - zb - 4));
        const fo = y + 16 + zh > window.innerHeight - 4 ? Math.max(4, y - zh - 16) : y + 16;
        z.style.left = `${fl}px`;
        z.style.top = `${fo}px`;
        const ist = z.getBoundingClientRect(); // ein Vorfahr mit transform verschiebt „fixed“ – ausgleichen
        z.style.left = `${2 * fl - ist.left}px`;
        z.style.top = `${2 * fo - ist.top}px`;
        return;
      }
      z.style.left = `${links}px`;
      z.style.top = `${oben}px`;
    }

    zettelZu(nachholen = true) {
      if (this.zettelEl) this.zettelEl.remove();
      this.zettelEl = null;
      PebsMarkieren.offen.delete(this);
      if (this.tippsBlatt) this.tippsBlatt.disabled = true;
      if (nachholen) PebsMarkieren.spaeter();
    }

    static async kopieren(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (e) {
        /* weiter mit dem alten Weg */
      }
      const feld = document.createElement("textarea");
      feld.value = text;
      feld.setAttribute("readonly", "");
      feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      document.body.appendChild(feld);
      feld.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      feld.remove();
      return ok;
    }

    static spaeter(ms = 150) {
      clearTimeout(PebsMarkieren.uhr);
      PebsMarkieren.uhr = setTimeout(() => [...PebsMarkieren.wartende].forEach((m) => m.nachholen()), ms);
    }

    static global() {
      if (PebsMarkieren.bereit || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
      PebsMarkieren.bereit = true;
      document.addEventListener("selectionchange", () => PebsMarkieren.spaeter());
      window.addEventListener("pointerdown", (e) => {
        PebsMarkieren.unten = true;
        const pfad = e.composedPath();
        [...PebsMarkieren.offen].forEach((m) => {
          if (!pfad.includes(m.zettelEl)) m.zettelZu();
        });
        // Tipp außerhalb einer wartenden Karte beendet deren Markierung – wo nichts markierbar ist, hebt der Browser
        // sie sonst nicht auf und die Karte bliebe angehalten
        if (!e.button) {
          [...PebsMarkieren.wartende].forEach((m) => {
            if (!pfad.includes(m.wurzel.host) && m.markiert()) {
              try {
                document.getSelection().removeAllRanges();
              } catch (e2) {
                /* nichts */
              }
            }
          });
        }
      }, true);
      const hoch = () => {
        PebsMarkieren.unten = false;
        PebsMarkieren.spaeter(300);
      };
      window.addEventListener("pointerup", hoch, true);
      window.addEventListener("pointercancel", hoch, true);
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") [...PebsMarkieren.offen].forEach((m) => m.zettelZu());
      }, true);
    }
  }
  PebsMarkieren.wartende = new Set();
  PebsMarkieren.offen = new Set();
  PebsMarkieren.unten = false;
  PebsMarkieren.LEER = { halten: () => false, zeigen() {}, zettelZu() {}, markiert: () => false };
  PebsMarkieren.STEUERUNG = "button, a[href], input, select, textarea, label, option, [role=tab], [role=link], [role=menuitem], "
    + "[role=option], [role=checkbox], [role=switch], [role=slider], [contenteditable]:not([contenteditable=false]), ha-icon-button, "
    + "ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-select, ha-textfield, ha-slider, ha-formfield";
  PebsMarkieren.AKTION = `${PebsMarkieren.STEUERUNG}, summary, [role=button], [data-aktion], [data-action], [data-a], [data-tab], [data-pick], [onclick]`;
  PebsMarkieren.NICHT_MARKIERBAR = "button, label, select, option, [role=tab], [role=switch], [role=checkbox], [draggable=true], "
    + "ha-icon, ha-svg-icon, ha-state-icon, ha-icon-button, ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-slider, ha-select";
  // ------------------------------------------------------------------ Ende „Markieren und kopieren“

  // ------------------------------------------------------------------ Weitergeben (gleich in allen peBs-Karten)
  // Unter jeder Einschätzung und jedem Eintrag – Befunden, Hinweisen, Empfehlungen, Fristen, Buchungen, Antworten von
  // Claude … – stehen vier Knöpfe: „Kopieren“ legt Titel und Text in die Zwischenablage (auch ohne HTTPS). „Teilen“ schickt
  // sie an eine App: in der Android-App von Home Assistant über die Android-Auswahl „Teilen mit …“ (ein intent:-Link, den
  // die App an Android weiterreicht), im Browser mit HTTPS über die Teilen-Funktion des Systems, sonst wird kopiert.
  // „Als Aufgabe“ öffnet das Formular „Neue Aufgabe“ von peBs Familienaufgaben vorausgefüllt über der Seite (ohne
  // Familienaufgaben fehlt der Knopf). „Claude fragen“ schickt eine Frage samt Text des Eintrags an den peBs Assistenten
  // (Dienst frage); dieselbe Claude-Aufgabe, die dort die Dokumente auswertet, beantwortet sie. Frage, Stand und Antwort
  // stehen danach unter dem Eintrag (Websocket pebs_assistent/fragen) – die Antwort wieder mit Kopieren, Teilen, Als
  // Aufgabe. Unter der letzten Antwort steht „Antworten“: Das Feld öffnet sich genau dort, die Antwort geht mit
  // antwort_auf als weitere Frage zum selben Eintrag (Assistent ab 1.68.0). Mit erledigen = { domain, ziel, was } – nur
  // bei Einträgen, die sich abhaken lassen, z. B. offenen Hinweisen – darf Claude den Eintrag abhaken, wenn die Frage
  // sagt, dass er erledigt ist: Der Assistent ruft dann <domain>.eintrag_erledigt auf (ziel, auftrag, grund, antwort →
  // ok, text, ziele); das Ergebnis steht unter der Antwort, mit „Rückgängig“ (Dienst auftrag, aktion erledigt_zurueck).
  // Angelegte Aufgaben merkt sich peBs Familienaufgaben (ab 1.13.0, Feld „verweis“ = Schlüssel des Eintrags,
  // Dienst verweise): Unter dem Eintrag steht dann auf jedem Gerät „Als Aufgabe angelegt: …“ mit Link, erledigte mit
  // „erledigt“, gelöschte nicht mehr (bei älteren Fassungen nur auf dem Gerät, das sie angelegt hat).
  // Karte: PebsWeitergeben.knoepfe(this, { id, titel, text, quelle, tags, aufgabe, notiz, kopieren, betreff, frist,
  // geplant, fragen, dom }[, { klasse, kompakt }]) gibt die Leiste als HTML zurück – id = fester Schlüssel des Eintrags
  // (sonst der Titel), quelle = Name der Integration, aufgabe = Titel der Aufgabe (sonst titel), notiz = Notiz der Aufgabe
  // (sonst Titel, Text und Herkunft), kopieren = nur dieser Text beim Kopieren, frist bzw. geplant = Frist bzw. Termin der
  // Aufgabe (JJJJ-MM-TT; vergangene Daten bleiben leer), fragen: false = ohne „Claude fragen“ (z. B. wo die Karte eigene
  // Rückfragen hat), dom: true bzw. ein CSS-Selektor = den Text erst beim Tippen aus dem umgebenden Bereich lesen (was
  // dort zu sehen ist, ohne Knöpfe und Eingabefelder) – für Abschnitte, deren Text sich schwer zusammensetzen lässt.
  // Klicks und Eingaben fängt der Baustein selbst an this.shadowRoot ab, in der Erfassungsphase – so klappt ein
  // umgebender Klick-Bereich nichts auf oder zu. PebsWeitergeben.text(...teile) setzt Zeilen ohne leere Teile zusammen.
  class PebsWeitergeben {
    static knoepfe(karte, e, opt = {}) {
      if (!karte || !e || !(e.titel || e.text)) return "";
      const k = PebsWeitergeben.schluessel(e);
      PebsWeitergeben.ablegen(karte, k, e);
      PebsWeitergeben.binden(karte);
      if (!PebsWeitergeben.karten) PebsWeitergeben.karten = new Set();
      PebsWeitergeben.karten.add(karte);
      PebsWeitergeben.verweiseLaden(karte);
      const esc = PebsWeitergeben.esc;
      const knopf = (art, icon, text, hinweis) => `<button type="button" class="pebs-wg-knopf" data-pebs-wg="${art}" data-pebs-wg-k="${k}" title="${esc(hinweis)}"><ha-icon icon="${icon}"></ha-icon><span>${text}</span></button>`;
      const fragen = PebsWeitergeben.fragenDa(karte, e);
      if (fragen) PebsWeitergeben.fragenLaden(karte, e.quelle);
      const klassen = ["pebs-wg", opt.klasse || "", opt.kompakt ? "pebs-wg-kompakt" : ""].filter(Boolean).join(" ");
      return `<div class="${esc(klassen)}" data-pebs-wg-leiste="${k}">`
        + knopf("kopieren", "mdi:content-copy", "Kopieren", "Text in die Zwischenablage kopieren")
        + knopf("teilen", "mdi:share-variant", "Teilen", "An eine App senden, z. B. WhatsApp oder E-Mail")
        + (PebsWeitergeben.aufgabenDa(karte) ? knopf("aufgabe", "mdi:clipboard-plus-outline", "Als Aufgabe", "Als Aufgabe in peBs Familienaufgaben anlegen – das Formular öffnet sich vorausgefüllt") : "")
        + (fragen ? knopf("fragen", "mdi:chat-question-outline", "Claude fragen", "Frage zu diesem Eintrag an Claude – die Antwort erscheint hier") : "")
        + `<div class="pebs-wg-unten" data-pebs-wg-unten="${k}">${PebsWeitergeben.untenHtml(karte, k, e)}</div></div>`;
    }

    // Zeilen zusammensetzen: leere Teile fallen weg, Listen werden aufgelöst
    static text(...teile) {
      return teile.flat(3).map((t) => (t === null || t === undefined || t === false ? "" : String(t).trim())).filter(Boolean).join("\n");
    }

    static schluessel(e) {
      const s = `${e.quelle || ""}|${e.id || e.titel || e.text || ""}`;
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return `w${h.toString(36)}`;
    }

    static ablegen(karte, k, e) {
      if (!karte.__pebsWg) karte.__pebsWg = new Map();
      const m = karte.__pebsWg;
      m.delete(k);
      m.set(k, e);
      if (m.size > 800) [...m.keys()].slice(0, 400).forEach((alt) => m.delete(alt));
    }

    static binden(karte) {
      const w = karte.shadowRoot;
      if (!w || typeof w.addEventListener !== "function") return;
      if (!w.__pebsWgBlatt) {
        try {
          w.__pebsWgBlatt = new CSSStyleSheet();
          w.__pebsWgBlatt.replaceSync(PebsWeitergeben.STIL);
        } catch (x) {
          w.__pebsWgBlatt = "ohne"; // ältere Browser: ohne eigenen Stil
        }
      }
      // Setzt eine Karte ihre Stile später neu, den eigenen wieder dazunehmen
      if (w.__pebsWgBlatt !== "ohne" && Array.isArray(w.adoptedStyleSheets) && !w.adoptedStyleSheets.includes(w.__pebsWgBlatt)) {
        try {
          w.adoptedStyleSheets = [...w.adoptedStyleSheets, w.__pebsWgBlatt];
        } catch (x) {
          /* ohne eigenen Stil */
        }
      }
      if (w.__pebsWgAn) return;
      w.__pebsWgAn = true;
      w.addEventListener("click", (ev) => {
        const el = ev.target && ev.target.closest ? ev.target.closest("[data-pebs-wg]") : null;
        if (el) {
          ev.preventDefault();
          ev.stopPropagation();
          PebsWeitergeben.klick(karte, el);
        } else if (ev.target && ev.target.closest && ev.target.closest(".pebs-wg-form")) {
          ev.stopPropagation(); // Tipp ins Frage-Feld: nichts auf- oder zuklappen
        }
      }, true);
      // Eingaben im Frage-Feld merken (übersteht das Neuzeichnen der Karte) und nicht an die Karte weitergeben
      const eingabe = (ev) => {
        const el = ev.target;
        if (!el || !el.dataset || !el.dataset.pebsWgFeld) return;
        ev.stopPropagation();
        const f = karte.__pebsWgFrage;
        if (f) f[el.dataset.pebsWgFeld] = el.value;
        PebsWeitergeben.schreibmarke(karte, el);
      };
      w.addEventListener("input", eingabe, true);
      w.addEventListener("change", eingabe, true);
      w.addEventListener("keydown", (ev) => {
        if (ev.target && ev.target.dataset && ev.target.dataset.pebsWgFeld) ev.stopPropagation();
      }, true);
      ["focusin", "keyup", "pointerup"].forEach((art) => w.addEventListener(art, (ev) => PebsWeitergeben.schreibmarke(karte, ev.target), true));
      // Verlässt man das Frage-Feld selbst (es ist danach noch da), bleibt es beim Neuzeichnen unausgewählt
      w.addEventListener("focusout", (ev) => {
        const el = ev.target;
        if (!el || !el.dataset || el.dataset.pebsWgFeld !== "text") return;
        setTimeout(() => {
          const f = karte.__pebsWgFrage;
          if (f && el.isConnected && w.activeElement !== el) f.tippt = 0;
        }, 0);
      }, true);
      // Zeichnet die Karte neu, während im Frage-Feld getippt wird: Feld wieder auswählen, Schreibmarke an dieselbe Stelle
      if (!w.__pebsWgBeobachter && typeof MutationObserver === "function") {
        w.__pebsWgBeobachter = new MutationObserver(() => {
          const f = karte.__pebsWgFrage;
          if (!f || !f.tippt || Date.now() - f.tippt > 300000) return;
          const feld = w.querySelector(`[data-pebs-wg-unten="${f.k}"] textarea`);
          if (!feld || w.activeElement === feld || (w.activeElement && w.activeElement !== feld)) return;
          const pos = Math.min(typeof f.pos === "number" ? f.pos : feld.value.length, feld.value.length);
          try {
            feld.focus({ preventScroll: true }); // löst „focusin“ aus und würde die Stelle überschreiben – daher vorher gemerkt
            feld.setSelectionRange(pos, pos);
            f.pos = pos;
          } catch (x) {
            /* Feld nicht auswählbar */
          }
        });
        w.__pebsWgBeobachter.observe(w, { childList: true, subtree: true });
      }
    }

    // Merkt, dass im Frage-Feld getippt wird, und wo die Schreibmarke steht
    static schreibmarke(karte, el) {
      if (!el || !el.dataset || el.dataset.pebsWgFeld !== "text") return;
      const f = karte.__pebsWgFrage;
      if (!f) return;
      f.tippt = Date.now();
      if (typeof el.selectionStart === "number") f.pos = el.selectionStart;
    }

    static async klick(karte, el) {
      const art = el.dataset.pebsWg;
      if (art === "oeffnen") {
        PebsWeitergeben.navigieren(el.getAttribute("href"));
        return;
      }
      if (el.disabled) return;
      const k = el.dataset.pebsWgK;
      const e = karte.__pebsWg && karte.__pebsWg.get(k);
      if (art === "frage-weg") {
        await PebsWeitergeben.frageWeg(karte, el);
        return;
      }
      if (art === "erledigt-zurueck") {
        await PebsWeitergeben.erledigtZurueck(karte, el);
        return;
      }
      if (!e) return;
      if (e.dom) {
        e.text = PebsWeitergeben.bereichText(el, e);
        if (e.text.startsWith(`${e.titel}\n`)) e.text = e.text.slice(e.titel.length + 1);
      }
      if (art === "kopieren") {
        const ok = await PebsWeitergeben.kopieren(PebsWeitergeben.kopierText(e));
        PebsWeitergeben.meldung(karte, el, ok ? "Kopiert" : "Kopieren ging nicht", ok);
      } else if (art === "teilen") {
        await PebsWeitergeben.teilen(karte, el, e);
      } else if (art === "aufgabe") {
        await PebsWeitergeben.alsAufgabe(karte, el, e, k);
      } else if (art === "fragen") {
        PebsWeitergeben.fragenFormular(karte, k);
      } else if (art === "antworten") {
        PebsWeitergeben.fragenFormular(karte, k, el.dataset.pebsWgQ || "");
      } else if (art === "fragen-zu") {
        karte.__pebsWgFrage = null;
        PebsWeitergeben.aktualisieren(karte, k);
      } else if (art === "senden") {
        await PebsWeitergeben.fragenSenden(karte, el, e, k);
      }
    }

    // Sichtbarer Text des Bereichs um die Leiste (ohne Knöpfe, Felder, Symbole und Erklärungen)
    static bereichText(el, e) {
      const leiste = el && el.closest ? el.closest("[data-pebs-wg-leiste]") : null;
      if (!leiste) return e.text || "";
      const wurzel = (typeof e.dom === "string" && leiste.closest(e.dom)) || leiste.parentElement;
      return PebsWeitergeben.domText(wurzel);
    }

    static domText(wurzel) {
      if (!wurzel) return "";
      const BLOCK = /^(DIV|P|LI|TR|H[1-6]|SECTION|TABLE|THEAD|TBODY|UL|OL|DL|DT|DD|DETAILS|SUMMARY|FIGURE|ARTICLE|HEADER|FOOTER|BLOCKQUOTE|PRE|HA-CARD)$/;
      const WEG = /^(BUTTON|SELECT|OPTION|INPUT|TEXTAREA|SCRIPT|STYLE|SVG|HA-ICON|DATALIST|TEMPLATE|CANVAS|IMG)$/;
      // Anzeigeart laut Stil: Ausgeblendetes fällt weg; Kästchen in der Zeile (Chips, Marken) bekommen Abstand
      const anzeige = (n) => {
        try {
          return typeof getComputedStyle === "function" && n.isConnected ? getComputedStyle(n).display || "" : "";
        } catch (_) {
          return "";
        }
      };
      let aus = "";
      const gehe = (n) => {
        if (n.nodeType === 3) {
          aus += n.nodeValue.replace(/\s+/g, " ");
          return;
        }
        if (n.nodeType !== 1) return;
        const t = String(n.tagName).toUpperCase();
        const kl = n.classList;
        if (WEG.test(t) || (kl && (kl.contains("pebs-wg") || kl.contains("pebs-hilfe") || kl.contains("pebs-mk-zettel")))) return;
        if (t === "BR") {
          aus += "\n";
          return;
        }
        const d = n === wurzel ? "" : anzeige(n);
        if (d === "none") return;
        const block = BLOCK.test(t);
        const kaestchen = !block && d !== "" && d !== "inline" && d !== "contents" && !/^table-/.test(d);
        if (block) aus += "\n";
        else if (kaestchen) aus += " ";
        if (t === "DETAILS" && !n.open) {
          const kopf = [...n.children].find((c) => String(c.tagName).toUpperCase() === "SUMMARY");
          if (kopf) gehe(kopf);
          aus += "\n";
          return;
        }
        n.childNodes.forEach(gehe);
        if (t === "TH") aus += ": ";
        else if (t === "TD") aus += "  ";
        if (block) aus += "\n";
        else if (kaestchen) aus += " ";
      };
      gehe(wurzel);
      return aus.split("\n").map((z) => z.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
    }

    static kopierText(e) {
      if (e.kopieren !== undefined && e.kopieren !== null) return String(e.kopieren);
      return [e.titel, e.text].map((x) => String(x || "").trim()).filter(Boolean).join("\n\n");
    }

    static teilText(e) {
      const teile = [e.titel, e.text].map((x) => String(x || "").trim()).filter(Boolean);
      if (e.quelle) teile.push(`– aus ${e.quelle} (Home Assistant)`);
      return teile.join("\n\n");
    }

    static kuerzen(t, n) {
      const x = String(t || "").trim();
      return x.length <= n ? x : `${x.slice(0, n - 1).trimEnd()}…`;
    }

    // Zwischenablage – ohne HTTPS (lokale Adresse, VPN) gibt es navigator.clipboard nicht, dann über ein Textfeld
    static async kopieren(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (x) {
        /* weiter mit dem alten Weg */
      }
      const feld = document.createElement("textarea");
      feld.value = text;
      feld.setAttribute("readonly", "");
      feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      document.body.appendChild(feld);
      feld.select();
      try {
        feld.setSelectionRange(0, text.length);
      } catch (x) {
        /* nicht überall nötig */
      }
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (x) {
        ok = false;
      }
      feld.remove();
      return ok;
    }

    // Android-App von Home Assistant (WebView mit der Schnittstelle „externalApp“)
    static androidApp() {
      const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
      return !!window.externalApp || (/Android/i.test(ua) && /Home ?Assistant\//i.test(ua));
    }

    // Die WebView der Android-App kennt navigator.share nicht – dort öffnet ein intent:-Link die Auswahl „Teilen mit …“
    static async teilen(karte, el, e) {
      const titel = e.betreff || e.titel || "";
      const text = PebsWeitergeben.teilText(e);
      if (PebsWeitergeben.androidApp()) {
        const k = encodeURIComponent;
        window.location.href = `intent:#Intent;action=android.intent.action.SEND;type=text/plain;S.android.intent.extra.SUBJECT=${k(titel)};S.android.intent.extra.TEXT=${k(text)};end`;
        return;
      }
      if (navigator.share) {
        try {
          await navigator.share({ title: titel, text });
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return; // Auswahl geschlossen
        }
      }
      const ok = await PebsWeitergeben.kopieren(text);
      PebsWeitergeben.meldung(karte, el, ok ? "Kopiert – in der App einfügen" : "Teilen geht hier nicht", ok);
    }

    static aufgabenDa(karte) {
      const h = karte && karte._hass;
      return !!((h && h.services && h.services.familienaufgaben)
        || (typeof customElements !== "undefined" && customElements.get(PebsWeitergeben.FA_KARTE)));
    }

    // Sprunglink zur Aufgabe auf der Seite mit der Karte von peBs Familienaufgaben (Option „Link“ der Integration)
    static faLink(hass, id) {
      const st = (hass && hass.states) || {};
      let s = st["sensor.familienaufgaben"];
      if (!s) {
        const n = Object.keys(st).find((x) => x.startsWith("sensor.familienaufgaben") && "in_planung" in ((st[x] && st[x].attributes) || {}));
        s = n ? st[n] : null;
      }
      const basis = (s && s.attributes && s.attributes.link) || "/familienaufgaben";
      return `${basis}${basis.includes("?") ? "&" : "?"}aufgabe=${encodeURIComponent(id)}`;
    }

    // Formular von peBs Familienaufgaben vorausgefüllt über dieser Seite (ab Familienaufgaben 1.10.0); ältere Fassungen
    // legen nach Rückfrage direkt an. Abbrechen, Schließen oder die Zurück-Taste legen nichts an.
    static async alsAufgabe(karte, el, e, k) {
      const hass = karte._hass;
      const vorlage = {
        titel: PebsWeitergeben.kuerzen(String(e.aufgabe || e.titel || e.text || "").replace(/\s+/g, " "), 120),
        notiz: PebsWeitergeben.kuerzen(e.notiz || PebsWeitergeben.teilText(e), 5000),
        tags: Array.isArray(e.tags) ? e.tags : e.tags ? [e.tags] : [],
        quelle: e.quelle || "",
        verweis: k,
      };
      const tag = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(String(x || "")) ? String(x) : "");
      if (tag(e.frist)) vorlage.frist = tag(e.frist);
      if (tag(e.geplant)) vorlage.geplant = tag(e.geplant);
      const K = typeof customElements !== "undefined" ? customElements.get(PebsWeitergeben.FA_KARTE) : null;
      let r = null;
      el.disabled = true;
      try {
        if (K && typeof K.neueAufgabe === "function") {
          r = await K.neueAufgabe(hass, vorlage); // null = abgebrochen
        } else if (hass && hass.services && hass.services.familienaufgaben && hass.services.familienaufgaben.speichern) {
          // eslint-disable-next-line no-alert
          if (!confirm(`Aufgabe „${vorlage.titel}“ in peBs Familienaufgaben anlegen?`)) return;
          const aufgabe = { titel: vorlage.titel, notiz: vorlage.notiz, tags: vorlage.tags, verweis: k };
          if (vorlage.frist && vorlage.frist >= PebsWeitergeben.heute()) aufgabe.frist = vorlage.frist;
          if (vorlage.geplant && vorlage.geplant >= PebsWeitergeben.heute()) aufgabe.geplant = vorlage.geplant;
          const w = await hass.callWS({ type: "call_service", domain: "familienaufgaben", service: "speichern", service_data: { aufgabe }, return_response: true });
          const a = (w && w.response) || {};
          if (!a.ok || !a.aufgabe) throw new Error(a.fehler || "Speichern ging nicht.");
          r = { id: a.aufgabe.id, titel: a.aufgabe.titel };
          PebsWeitergeben.meldung(karte, el, "Aufgabe angelegt", true);
        } else {
          PebsWeitergeben.meldung(karte, el, "peBs Familienaufgaben fehlt", false);
        }
      } catch (err) {
        PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
      } finally {
        el.disabled = false;
      }
      if (r && r.id) {
        const mitVerweis = !!(hass && hass.services && hass.services.familienaufgaben && hass.services.familienaufgaben.verweise);
        PebsWeitergeben.merken(k, { id: r.id, titel: r.titel || vorlage.titel, link: r.link || PebsWeitergeben.faLink(hass, r.id), verweis: mitVerweis });
        PebsWeitergeben.aktualisieren(karte, k);
        PebsWeitergeben.verweiseLaden(karte, true);
      }
    }

    static heute() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    // Angelegte Aufgaben aus peBs Familienaufgaben (ab 1.13.0): Verweis → { id, titel, status, link } – für alle Karten
    // der Seite zusammen, höchstens einmal je Minute (sofort = nach dem Anlegen); ohne den Dienst bleibt es beim Gerät
    static async verweiseLaden(karte, sofort = false) {
      const hass = karte && karte._hass;
      if (!hass || !hass.services || !hass.services.familienaufgaben || !hass.services.familienaufgaben.verweise) return;
      if (typeof hass.callWS !== "function") return;
      const s = PebsWeitergeben.server || (PebsWeitergeben.server = { zeit: 0, laeuft: null, liste: null });
      if (s.laeuft) {
        if (!sofort) return;
        await s.laeuft;
      }
      if (!sofort && Date.now() - s.zeit < 60000) return;
      const start = Date.now();
      s.zeit = start;
      s.laeuft = (async () => {
        try {
          const w = await hass.callWS({ type: "call_service", domain: "familienaufgaben", service: "verweise", service_data: {}, return_response: true });
          const v = w && w.response && w.response.verweise;
          if (v && typeof v === "object") {
            s.liste = v;
            s.stand = start;
          }
        } catch (x) {
          /* ohne Liste: nur, was dieses Gerät sich gemerkt hat */
        }
      })();
      await s.laeuft;
      s.laeuft = null;
      for (const kk of [...(PebsWeitergeben.karten || [])]) {
        if (!kk.isConnected) PebsWeitergeben.karten.delete(kk);
        else if (kk.shadowRoot && typeof kk.shadowRoot.querySelectorAll === "function") {
          kk.shadowRoot.querySelectorAll("[data-pebs-wg-unten]").forEach((u) => PebsWeitergeben.angelegtZeigen(kk, u.dataset.pebsWgUnten));
        }
      }
    }

    // Aufgabe zu einem Eintrag: aus peBs Familienaufgaben (jedes Gerät), sonst was sich dieses Gerät gemerkt hat
    static angelegt(k) {
      const liste = PebsWeitergeben.server && PebsWeitergeben.server.liste;
      const a = liste && liste[k];
      if (a && a.id) return { id: a.id, titel: a.titel, link: a.link, erledigt: a.status === "erledigt" };
      const g = PebsWeitergeben.gemerkt()[k] || null;
      // mit Verweis angelegt, laut der Liste (geholt nach dem Anlegen) aber nicht mehr da: inzwischen gelöscht
      if (g && (g.verweis || g.server) && liste && (PebsWeitergeben.server.stand || 0) > (g.zeit || 0)) return null;
      return g;
    }

    static angelegtHtml(k) {
      const a = PebsWeitergeben.angelegt(k);
      if (!a || !a.link) return "";
      const esc = PebsWeitergeben.esc;
      return `<span class="pebs-wg-angelegt"><ha-icon icon="mdi:clipboard-check-outline"></ha-icon><span>Als Aufgabe angelegt: <a href="${esc(a.link)}" data-pebs-wg="oeffnen" title="In peBs Familienaufgaben öffnen">${esc(a.titel || "öffnen")}</a>${a.erledigt ? " · erledigt" : ""}</span></span>`;
    }

    // Nur den Hinweis „Als Aufgabe angelegt“ unter einer Leiste erneuern (das Frage-Feld bleibt, wie es ist)
    static angelegtZeigen(karte, k) {
      const w = karte.shadowRoot;
      if (!w || typeof w.querySelectorAll !== "function") return;
      const neu = PebsWeitergeben.angelegtHtml(k);
      w.querySelectorAll(`[data-pebs-wg-unten="${k}"]`).forEach((u) => {
        const alt = u.querySelector(".pebs-wg-angelegt");
        if ((alt ? alt.outerHTML : "") === neu) return;
        if (alt) alt.remove();
        if (neu) u.insertAdjacentHTML("afterbegin", neu);
      });
    }

    // Angelegte Aufgaben je Eintrag auf diesem Gerät (Browser bzw. App) – peBs Familienaufgaben gleicht den Speicher ab,
    // daher nach 20 Sekunden neu lesen
    static gemerkt() {
      if (!PebsWeitergeben.liste || Date.now() - (PebsWeitergeben.listeZeit || 0) > 20000) {
        PebsWeitergeben.listeZeit = Date.now();
        let d = {};
        try {
          d = JSON.parse(window.localStorage.getItem(PebsWeitergeben.SPEICHER) || "{}") || {};
        } catch (x) {
          d = {};
        }
        PebsWeitergeben.liste = d && typeof d === "object" ? d : {};
      }
      return PebsWeitergeben.liste;
    }

    static merken(k, a) {
      PebsWeitergeben.liste = null; // andere Karten haben vielleicht inzwischen etwas gemerkt
      const d = PebsWeitergeben.gemerkt();
      d[k] = { ...a, zeit: Date.now() };
      const alle = Object.entries(d);
      if (alle.length > 300) alle.sort((x, y) => (x[1].zeit || 0) - (y[1].zeit || 0)).slice(0, alle.length - 300).forEach(([n]) => delete d[n]);
      try {
        window.localStorage.setItem(PebsWeitergeben.SPEICHER, JSON.stringify(d));
      } catch (x) {
        /* ohne Speicher nur bis zum Neuladen */
      }
    }

    // Unter den Knöpfen: angelegte Aufgabe, Hinweis nach dem Senden, Frage-Feld, Fragen mit Antworten
    static untenHtml(karte, k, e) {
      const esc = PebsWeitergeben.esc;
      let html = PebsWeitergeben.angelegtHtml(k);
      if (!e || e.fragen === false) return html;
      const h = PebsWeitergeben.hinweise.get(k);
      if (h && Date.now() - h.zeit < 120000) html += `<div class="pebs-wg-klein">${esc(h.text)}</div>`;
      const f = karte.__pebsWgFrage;
      if (f && f.k === k && !f.auf) html += PebsWeitergeben.formularHtml(f, k, e); // „Antworten“: unter der Antwort
      return html + PebsWeitergeben.fragenHtml(karte, k, e);
    }

    // Nach einer Änderung nur die Teile unter den Knöpfen neu zeichnen (die Karte selbst bleibt, wie sie ist)
    static aktualisieren(karte, k) {
      const w = karte.shadowRoot;
      if (!w || typeof w.querySelectorAll !== "function") return;
      const e = karte.__pebsWg && karte.__pebsWg.get(k);
      w.querySelectorAll(`[data-pebs-wg-unten="${k}"]`).forEach((u) => {
        u.innerHTML = PebsWeitergeben.untenHtml(karte, k, e);
      });
    }

    // ---- Claude fragen (über den peBs Assistenten)

    static fragenDa(karte, e) {
      if (!e || e.fragen === false || !e.quelle) return false;
      const h = karte && karte._hass;
      if (!(h && h.services && h.services.pebs_assistent && h.services.pebs_assistent.frage)) return false;
      const c = PebsWeitergeben.fragenCache.get(e.quelle);
      return !(c && c.darf === false);
    }

    static fragenLaden(karte, herkunft, jetzt = false) {
      const hass = karte && karte._hass;
      if (!hass || typeof hass.callWS !== "function") return Promise.resolve();
      let c = PebsWeitergeben.fragenCache.get(herkunft);
      if (!c) {
        c = { zeit: 0, liste: [], darf: true, laedt: null, karten: new Set() };
        PebsWeitergeben.fragenCache.set(herkunft, c);
      }
      c.karten.add(karte);
      if (c.laedt) return c.laedt;
      if (!jetzt && Date.now() - c.zeit < 120000) return Promise.resolve();
      c.laedt = hass.callWS({ type: "pebs_assistent/fragen", herkunft }).then((r) => {
        c.liste = (r && r.fragen) || [];
        c.sofort = !!(r && r.sofort);
        c.naechster = (r && r.naechster_lauf) || "";
        c.darf = true;
      }).catch((err) => {
        if (err && (err.code === "unauthorized" || /unauthori/i.test(String(err.message || err.code || "")))) c.darf = false;
      }).finally(() => {
        c.zeit = Date.now();
        c.laedt = null;
        [...c.karten].forEach((kt) => {
          if (kt.isConnected === false) {
            c.karten.delete(kt);
            return;
          }
          (kt.__pebsWg ? [...kt.__pebsWg.entries()] : []).forEach(([k, e]) => {
            if (e.quelle === herkunft) PebsWeitergeben.aktualisieren(kt, k);
          });
        });
        // Offene Fragen: in einer Minute wieder nachsehen
        clearTimeout(c.uhr);
        if (c.karten.size && c.liste.some((f) => (f.auftraege || []).some((x) => PebsWeitergeben.OFFEN.includes(x.status)))) {
          c.uhr = setTimeout(() => {
            const kt = [...c.karten].find((x) => x.isConnected !== false);
            if (kt) PebsWeitergeben.fragenLaden(kt, herkunft, true);
          }, 60000);
        }
      });
      return c.laedt;
    }

    // auf = Kennung der Antwort von Claude, auf die man antwortet („Antworten“) – das Feld steht dann unter ihr
    static fragenFormular(karte, k, auf = "") {
      const alt = karte.__pebsWgFrage;
      karte.__pebsWgFrage = alt && alt.k === k && (alt.auf || "") === auf ? null : { k, text: "", wann: "sofort", auf };
      if (alt && alt.k !== k) PebsWeitergeben.aktualisieren(karte, alt.k);
      PebsWeitergeben.aktualisieren(karte, k);
      if (karte.__pebsWgFrage) {
        const feld = karte.shadowRoot && karte.shadowRoot.querySelector(`[data-pebs-wg-unten="${k}"] textarea`);
        if (feld) feld.focus();
      }
    }

    static formularHtml(f, k, e) {
      const esc = PebsWeitergeben.esc;
      const c = PebsWeitergeben.fragenCache.get(e.quelle) || {};
      const optionen = [["sofort", c.sofort === false ? "Sofort (ohne Token: beim nächsten Lauf)" : "Sofort"], ["stunden:1", "In 1 Stunde"],
        ["stunden:3", "In 3 Stunden"], ["morgen", "Morgen früh"], ["lauf", "Mit dem nächsten Lauf"]];
      const platz = f.auf ? "Deine Antwort – z. B. „Passt so, ist für mich in Ordnung“"
        : "Frage an Claude zu diesem Eintrag – z. B. „Was ist das?“ oder „Was soll ich tun?“";
      const abhaken = e.erledigen ? " Schreibst du, dass die Sache für dich erledigt oder in Ordnung ist, hakt Claude den Eintrag selbst ab – mit „Rückgängig“ darunter." : "";
      return `<div class="pebs-wg-form${f.auf ? " pebs-wg-antwort" : ""}"><textarea data-pebs-wg-feld="text" rows="2" placeholder="${esc(platz)}">${esc(f.text || "")}</textarea>`
        + `<div class="pebs-wg-zeile"><select data-pebs-wg-feld="wann">${optionen.map(([w, t]) => `<option value="${w}"${w === f.wann ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`
        + `<button type="button" class="pebs-wg-knopf" data-pebs-wg="senden" data-pebs-wg-k="${k}"><ha-icon icon="mdi:send"></ha-icon><span>Senden</span></button>`
        + `<button type="button" class="pebs-wg-knopf pebs-wg-leise" data-pebs-wg="fragen-zu" data-pebs-wg-k="${k}"><span>Abbrechen</span></button></div>`
        + `<div class="pebs-wg-klein">${f.auf ? "Claude sieht dazu seine Antwort darüber und den Text dieses Eintrags." : "Claude bekommt dazu den Text dieses Eintrags (wie bei „Kopieren“) und kann in peBs Kontoauszüge und Paperless nachsehen – nur lesend."}${abhaken} Beantwortet wird über die Claude-Aufgabe des peBs Assistenten.</div></div>`;
    }

    static async fragenSenden(karte, el, e, k) {
      const f = karte.__pebsWgFrage || {};
      const feld = karte.shadowRoot && karte.shadowRoot.querySelector(`[data-pebs-wg-unten="${k}"] textarea`);
      const text = String((feld && feld.value) || f.text || "").trim();
      if (!text) {
        PebsWeitergeben.meldung(karte, el, "Bitte eine Frage eingeben", false);
        return;
      }
      const [wann, stunden] = String(f.wann || "sofort").split(":");
      if (e.dom) e.text = PebsWeitergeben.bereichText(el, e);
      el.disabled = true;
      try {
        const r = await karte._hass.callWS({
          type: "call_service", domain: "pebs_assistent", service: "frage", return_response: true,
          service_data: {
            herkunft: e.quelle, schluessel: k, titel: PebsWeitergeben.kuerzen(e.titel || "", 160),
            kontext: PebsWeitergeben.kuerzen([e.titel, e.text].filter(Boolean).join("\n\n"), 4000), text, wann,
            ...(stunden ? { stunden: Number(stunden) } : {}), pfad: `${window.location.pathname}${window.location.search}`.slice(0, 300),
            ...(f.auf ? { antwort_auf: f.auf } : {}), ...(e.erledigen ? { erledigen: e.erledigen } : {}),
            ...(PebsWeitergeben.reiterVon(karte) ? { reiter: PebsWeitergeben.reiterVon(karte) } : {}),
          },
        });
        const a = (r && r.response) || {};
        if (!a.ok) throw new Error(a.fehler || "Senden ging nicht.");
        karte.__pebsWgFrage = null;
        PebsWeitergeben.hinweise.set(k, { text: a.hinweis || "Gesendet.", zeit: Date.now() });
        PebsWeitergeben.aktualisieren(karte, k);
        await PebsWeitergeben.fragenLaden(karte, e.quelle, true);
      } catch (err) {
        PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
      } finally {
        el.disabled = false;
      }
    }

    // ---- Fragen an Claude zählen (orange Zahl am Eintrag, am Bereich und am Reiter)

    static reiterVon(karte) {
      try {
        const r = karte && typeof karte.pebsReiter === "function" ? karte.pebsReiter() : "";
        const t = String(r || "").trim();
        return /^[^\s<>"'`\\/?#&]{1,40}$/.test(t) ? t : "";
      } catch (x) {
        return "";
      }
    }

    static claudeWerte(karte) {
      const h = karte && karte._hass;
      const st = h && h.states && h.states[PebsWeitergeben.CLAUDE_SENSOR];
      return (st && st.attributes) || {};
    }

    static claudeOffen(karte, ...eintraege) {
      const s = PebsWeitergeben.claudeWerte(karte).claude_schluessel;
      if (!s || typeof s !== "object") return 0;
      return eintraege.flat(4).filter(Boolean).reduce((n, e) => {
        const k = typeof e === "string" ? e : PebsWeitergeben.schluessel(e);
        return n + (Number(s[k]) || 0);
      }, 0);
    }

    static claudeAnzahl(karte, quelle, ...ids) {
      return PebsWeitergeben.claudeOffen(karte, ids.flat(4).filter((id) => id !== undefined && id !== null && id !== "").map((id) => ({ id: String(id), quelle })));
    }

    static claudeJeReiter(karte, quelle, reiter = [], rest = reiter[0]) {
      const r = PebsWeitergeben.claudeWerte(karte).claude_reiter;
      const q = r && typeof r === "object" && r[quelle] && typeof r[quelle] === "object" ? r[quelle] : {};
      const aus = {};
      reiter.forEach((x) => { aus[x] = 0; });
      Object.entries(q).forEach(([x, n]) => {
        const ziel = Object.prototype.hasOwnProperty.call(aus, x) ? x : rest;
        if (ziel !== undefined) aus[ziel] = (aus[ziel] || 0) + (Number(n) || 0);
      });
      return aus;
    }

    static claudeReiter(karte, quelle, reiter) {
      const r = PebsWeitergeben.claudeWerte(karte).claude_reiter;
      const q = r && typeof r === "object" ? r[quelle] : null;
      if (!q || typeof q !== "object") return 0;
      if (reiter === undefined || reiter === null) return Object.values(q).reduce((n, x) => n + (Number(x) || 0), 0);
      return Number(q[String(reiter)]) || 0;
    }

    static claudeZahl(karte, n, opt = {}) {
      const z = Number(n) || 0;
      if (z <= 0) return "";
      if (karte) PebsWeitergeben.binden(karte);
      const titel = opt.titel || `${z === 1 ? "1 Frage" : `${z} Fragen`} an Claude – offen oder die Antwort noch nicht gesehen`;
      return `<span class="pebs-claude-zahl" title="${PebsWeitergeben.esc(titel)}"><ha-icon icon="mdi:chat-question-outline"></ha-icon>${z > 99 ? "99+" : z}</span>`;
    }

    static claudeNeu(karte, hass) {
      const st = hass && hass.states && hass.states[PebsWeitergeben.CLAUDE_SENSOR];
      if (!karte || karte.__pebsClaudeObj === st) return false;
      karte.__pebsClaudeObj = st;
      const a = (st && st.attributes) || {};
      const stand = JSON.stringify([a.claude_schluessel || null, a.claude_reiter || null]);
      const erst = karte.__pebsClaudeStand === undefined;
      if (karte.__pebsClaudeStand === stand) return false;
      karte.__pebsClaudeStand = stand;
      return !erst;
    }

    static zeitText(iso) {
      if (!iso) return "";
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "";
      const heute = new Date();
      const uhr = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      if (d.toDateString() === heute.toDateString()) return `heute ${uhr}`;
      const morgen = new Date(heute.getTime() + 86400000);
      if (d.toDateString() === morgen.toDateString()) return `morgen ${uhr}`;
      return `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} ${uhr}`;
    }

    static fragenHtml(karte, k, e) {
      const c = PebsWeitergeben.fragenCache.get(e.quelle);
      const f = c && (c.liste || []).find((x) => x.schluessel === k);
      if (!f || !(f.auftraege || []).length) return "";
      const esc = PebsWeitergeben.esc;
      const zt = PebsWeitergeben.zeitText;
      const lauf = `beim nächsten Lauf${c.naechster ? ` (${zt(c.naechster)})` : ""}`;
      const liste = f.auftraege.slice(-5);
      const offenesFeld = karte.__pebsWgFrage && karte.__pebsWgFrage.k === k ? karte.__pebsWgFrage : null;
      return liste.map((x, i) => {
        const stand = {
          geplant: `geplant für ${zt(x.faellig)}`,
          faellig: x.wann === "lauf" || !c.sofort ? `kommt ${lauf} dran` : "Claude wird gestartet …",
          laeuft: `Claude arbeitet daran${x.gestartet ? ` (seit ${zt(x.gestartet)})` : ""}`,
          beantwortet: `beantwortet ${zt(x.beantwortet)}`,
          abgebrochen: "abgebrochen",
          fehler: x.fehler || "nicht beantwortet",
        }[x.status] || x.status;
        const neu = x.status === "beantwortet" && (!x.gelesen || PebsWeitergeben.neuGezeigt.has(x.id));
        if (x.status === "beantwortet" && !x.gelesen && !PebsWeitergeben.neuGezeigt.has(x.id)) {
          PebsWeitergeben.neuGezeigt.add(x.id);
          karte._hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "auftrag", service_data: { aktion: "gelesen", auftrag: x.id } }).catch(() => {});
        }
        const offen = PebsWeitergeben.OFFEN.includes(x.status);
        let html = `<div class="pebs-wg-auftrag${neu ? " pebs-wg-neu" : ""}"><div class="pebs-wg-q"><ha-icon icon="mdi:account-question-outline"></ha-icon><div><div class="pebs-wg-text">${esc(x.text)}</div><div class="pebs-wg-klein">${esc(stand)}${neu ? " · <b>neu</b>" : ""}</div></div></div>`;
        if (x.antwort) {
          const quellen = (x.quellen || []).map((q) => q.titel || (q.paperless_id ? `Paperless #${q.paperless_id}` : "")).filter(Boolean);
          const wg = PebsWeitergeben.knoepfe(karte, {
            id: `antwort:${x.id}`, titel: `Antwort von Claude: ${e.titel || ""}`, fragen: false, quelle: e.quelle, tags: e.tags,
            aufgabe: `${e.titel || ""}: ${String(x.text || "").split("\n")[0]}`, kopieren: x.antwort,
            text: [`Frage (${zt(x.erstellt)}):\n${x.text}`, `Antwort von Claude (${zt(x.beantwortet)}):\n${x.antwort}`, x.erledigt && x.erledigt.ok && !x.erledigt.zurueck ? `Von Claude abgehakt: ${x.erledigt.text}` : "", quellen.length ? `Quellen:\n${quellen.map((q) => `• ${q}`).join("\n")}` : "", `Zum Eintrag:\n${e.text || ""}`].filter(Boolean).join("\n\n"),
          }, { kompakt: true });
          html += `<div class="pebs-wg-a"><ha-icon icon="mdi:robot-outline"></ha-icon><div><div class="pebs-wg-text">${esc(x.antwort)}</div>${quellen.length ? `<div class="pebs-wg-klein">Quellen: ${esc(quellen.join(" · "))}</div>` : ""}${PebsWeitergeben.erledigtHtml(k, x)}${wg}</div></div>`;
        }
        // „Antworten“ nur unter der letzten Antwort – das Feld öffnet sich direkt darunter
        const antworten = i === liste.length - 1 && x.status === "beantwortet" ? `<button type="button" class="pebs-wg-knopf" data-pebs-wg="antworten" data-pebs-wg-k="${k}" data-pebs-wg-q="${esc(x.id)}" title="Claude auf diese Antwort antworten – direkt hier"><ha-icon icon="mdi:reply-outline"></ha-icon><span>Antworten</span></button>` : "";
        html += `<div class="pebs-wg-zeile">${antworten}<button type="button" class="pebs-wg-knopf pebs-wg-leise" data-pebs-wg="frage-weg" data-pebs-wg-k="${k}" data-pebs-wg-q="${esc(x.id)}" data-pebs-wg-aktion="${offen ? "abbrechen" : "entfernen"}"><span>${offen ? "Abbrechen" : "Entfernen"}</span></button></div>`;
        if (offenesFeld && offenesFeld.auf === x.id) html += PebsWeitergeben.formularHtml(offenesFeld, k, e);
        return `${html}</div>`;
      }).join("");
    }

    static async frageWeg(karte, el) {
      const k = el.dataset.pebsWgK;
      const e = karte.__pebsWg && karte.__pebsWg.get(k);
      el.disabled = true;
      try {
        await karte._hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "auftrag", return_response: true, service_data: { aktion: el.dataset.pebsWgAktion, auftrag: el.dataset.pebsWgQ } });
      } catch (err) {
        PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
      }
      if (e) await PebsWeitergeben.fragenLaden(karte, e.quelle, true);
    }

    // Ab Assistent 1.68.0: Claude hat den Eintrag abgehakt (bzw. es ging nicht, bzw. es ist zurückgenommen)
    static erledigtHtml(k, x) {
      const r = x && x.erledigt;
      if (!r || !r.text) return "";
      const esc = PebsWeitergeben.esc;
      const zt = PebsWeitergeben.zeitText;
      if (r.zurueck) return `<div class="pebs-wg-erl pebs-wg-erl-zurueck"><ha-icon icon="mdi:undo-variant"></ha-icon><span>${esc(r.zurueck_text || "Abhaken zurückgenommen")} · ${esc(zt(r.zurueck))}</span></div>`;
      if (!r.ok) return `<div class="pebs-wg-erl pebs-wg-erl-fehler"><ha-icon icon="mdi:alert-circle-outline"></ha-icon><span>Nicht abgehakt: ${esc(r.text)}</span></div>`;
      return `<div class="pebs-wg-erl"><ha-icon icon="mdi:check-circle-outline"></ha-icon><span>${esc(String(r.text).replace(/\.\s*$/, ""))} – von Claude${r.zeit ? `, ${esc(zt(r.zeit))}` : ""}</span>`
        + `<button type="button" class="pebs-wg-knopf pebs-wg-leise" data-pebs-wg="erledigt-zurueck" data-pebs-wg-k="${k}" data-pebs-wg-q="${esc(x.id)}" title="Den Eintrag wieder öffnen"><ha-icon icon="mdi:undo-variant"></ha-icon><span>Rückgängig</span></button></div>`;
    }

    static async erledigtZurueck(karte, el) {
      const k = el.dataset.pebsWgK;
      const e = karte.__pebsWg && karte.__pebsWg.get(k);
      el.disabled = true;
      try {
        const r = await karte._hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "auftrag", return_response: true, service_data: { aktion: "erledigt_zurueck", auftrag: el.dataset.pebsWgQ } });
        const a = (r && r.response) || {};
        if (!a.ok) throw new Error(a.fehler || "Zurücknehmen ging nicht.");
        PebsWeitergeben.hinweise.set(k, { text: a.text || "Zurückgenommen.", zeit: Date.now() });
      } catch (err) {
        PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
      } finally {
        el.disabled = false;
      }
      if (e) await PebsWeitergeben.fragenLaden(karte, e.quelle, true);
    }

    // Kurze Rückmeldung am Knopf (ist er inzwischen neu gezeichnet, am neuen)
    static meldung(karte, el, text, ok = true) {
      const w = karte.shadowRoot;
      if (el && !el.isConnected && w && typeof w.querySelector === "function") {
        el = w.querySelector(`[data-pebs-wg="${el.dataset.pebsWg}"][data-pebs-wg-k="${el.dataset.pebsWgK}"]`) || el;
      }
      if (!el || !el.isConnected) return;
      if (el.__pebsWgVorher === undefined) el.__pebsWgVorher = el.innerHTML;
      el.innerHTML = `<ha-icon icon="${ok ? "mdi:check" : "mdi:alert-circle-outline"}"></ha-icon><span>${PebsWeitergeben.esc(text)}</span>`;
      el.classList.toggle("pebs-wg-ok", !!ok);
      el.classList.toggle("pebs-wg-fehler", !ok);
      clearTimeout(el.__pebsWgUhr);
      el.__pebsWgUhr = setTimeout(() => {
        el.innerHTML = el.__pebsWgVorher;
        el.__pebsWgVorher = undefined;
        el.classList.remove("pebs-wg-ok", "pebs-wg-fehler");
      }, 2500);
    }

    static navigieren(pfad) {
      if (!pfad) return;
      if (/^https?:/i.test(pfad)) {
        window.open(pfad, "_blank", "noopener");
        return;
      }
      window.history.pushState(null, "", pfad);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }

    static esc(s) {
      return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
  }
  PebsWeitergeben.FA_KARTE = "familienaufgaben-karte";
  PebsWeitergeben.SPEICHER = "pebs-weitergeben-aufgaben";
  PebsWeitergeben.OFFEN = ["geplant", "faellig", "laeuft"];
  PebsWeitergeben.liste = null;
  PebsWeitergeben.fragenCache = new Map(); // Herkunft → { zeit, liste, darf, sofort, naechster, laedt, karten, uhr }
  PebsWeitergeben.hinweise = new Map(); // Schlüssel → Hinweis nach dem Senden
  PebsWeitergeben.neuGezeigt = new Set(); // Antworten, die beim Zeigen neu waren (bleiben bis zum Neuladen markiert)
  PebsWeitergeben.CLAUDE_SENSOR = "sensor.pebs_assistent_in_arbeit"; // Zahlen der Fragen an Claude (Assistent ab 1.97.0)
  PebsWeitergeben.STIL = `.pebs-claude-zahl { display:inline-flex; align-items:center; justify-content:center; gap:2px; box-sizing:border-box;
      min-width:20px; height:20px; padding:0 6px 0 4px; margin-inline-start:6px; border-radius:10px; font-size:12px; font-weight:600; line-height:1;
      letter-spacing:0; vertical-align:middle; flex:none; white-space:nowrap; background:var(--accent-color, #ff9800); color:var(--text-accent-color, #fff); }
    .pebs-claude-zahl ha-icon { --mdc-icon-size:13px; width:13px; height:13px; display:inline-flex; flex:none; margin:0; color:inherit; }
    .pebs-wg { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin:8px 0 2px; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf { all:unset; box-sizing:border-box; display:inline-flex; align-items:center; gap:5px; min-height:30px;
      padding:4px 12px; margin:0; border-radius:16px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.85rem; line-height:1.2;
      white-space:nowrap; color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf ha-icon { --mdc-icon-size:18px; width:18px; height:18px; display:inline-flex; flex:none; margin:0; color:inherit; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf:hover { background:rgba(var(--rgb-primary-color, 3, 169, 244), .08); }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf[disabled] { opacity:.55; cursor:progress; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-ok { color:var(--success-color, #43a047); border-color:currentColor; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-fehler { color:var(--error-color, #db4437); border-color:currentColor; white-space:normal; }
    .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-leise { color:var(--secondary-text-color, #727272); }
    .pebs-wg.pebs-wg-kompakt { margin:6px 0 0; gap:4px; }
    .pebs-wg.pebs-wg-kompakt .pebs-wg-knopf.pebs-wg-knopf { min-height:26px; padding:2px 9px; font-size:.78rem; }
    .pebs-wg.pebs-wg-kompakt .pebs-wg-knopf.pebs-wg-knopf ha-icon { --mdc-icon-size:16px; width:16px; height:16px; }
    .pebs-wg .pebs-wg-unten { flex-basis:100%; min-width:0; display:flex; flex-direction:column; gap:6px; }
    .pebs-wg .pebs-wg-unten:empty { display:none; }
    .pebs-wg .pebs-wg-angelegt { display:flex; align-items:center; gap:6px; font-size:.82rem; color:var(--secondary-text-color, #727272); }
    .pebs-wg .pebs-wg-angelegt ha-icon { --mdc-icon-size:16px; width:16px; height:16px; display:inline-flex; flex:none; margin:0; color:var(--success-color, #43a047); }
    .pebs-wg .pebs-wg-angelegt a { color:var(--primary-color, #03a9f4); cursor:pointer; text-decoration:none; }
    .pebs-wg .pebs-wg-klein { font-size:.78rem; line-height:1.35; color:var(--secondary-text-color, #727272); }
    .pebs-wg .pebs-wg-form { display:flex; flex-direction:column; gap:6px; padding:8px; border:1px solid var(--divider-color, #ddd); border-radius:10px; }
    .pebs-wg .pebs-wg-form textarea { box-sizing:border-box; width:100%; min-height:54px; resize:vertical; margin:0; font:inherit; font-size:.9rem;
      padding:6px 8px; border-radius:8px; border:1px solid var(--divider-color, #ddd); background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
    .pebs-wg .pebs-wg-form select { box-sizing:border-box; max-width:100%; margin:0; font:inherit; font-size:.85rem; padding:4px 6px; border-radius:8px;
      border:1px solid var(--divider-color, #ddd); background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
    .pebs-wg .pebs-wg-zeile { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
    .pebs-wg .pebs-wg-auftrag { border:1px solid var(--divider-color, #ddd); border-radius:10px; padding:6px 10px; font-size:.88rem; line-height:1.4; }
    .pebs-wg .pebs-wg-auftrag.pebs-wg-neu { border-color:var(--success-color, #43a047); }
    .pebs-wg .pebs-wg-q, .pebs-wg .pebs-wg-a { display:flex; align-items:flex-start; gap:8px; }
    .pebs-wg .pebs-wg-q > div, .pebs-wg .pebs-wg-a > div { min-width:0; flex:1; }
    .pebs-wg .pebs-wg-a { margin-top:6px; padding-top:6px; border-top:1px dashed var(--divider-color, #ddd); }
    .pebs-wg .pebs-wg-q > ha-icon, .pebs-wg .pebs-wg-a > ha-icon { --mdc-icon-size:18px; width:18px; height:18px; display:inline-flex; flex:none; margin:1px 0 0; color:var(--secondary-text-color, #727272); }
    .pebs-wg .pebs-wg-a > ha-icon { color:var(--primary-color, #03a9f4); }
    .pebs-wg .pebs-wg-text { white-space:pre-line; overflow-wrap:anywhere; }
    .pebs-wg .pebs-wg-auftrag .pebs-wg-zeile { margin-top:4px; }
    .pebs-wg .pebs-wg-auftrag .pebs-wg-form.pebs-wg-antwort { margin-top:6px; }
    .pebs-wg .pebs-wg-erl { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-top:6px; padding:4px 8px; border-radius:8px;
      font-size:.85rem; line-height:1.35; background:rgba(67, 160, 71, .1); }
    .pebs-wg .pebs-wg-erl > span { flex:1; min-width:160px; overflow-wrap:anywhere; }
    .pebs-wg .pebs-wg-erl > ha-icon { --mdc-icon-size:18px; width:18px; height:18px; display:inline-flex; flex:none; margin:0; color:var(--success-color, #43a047); }
    .pebs-wg .pebs-wg-erl.pebs-wg-erl-fehler { background:rgba(219, 68, 55, .08); }
    .pebs-wg .pebs-wg-erl.pebs-wg-erl-fehler > ha-icon { color:var(--error-color, #db4437); }
    .pebs-wg .pebs-wg-erl.pebs-wg-erl-zurueck { background:transparent; padding-left:0; color:var(--secondary-text-color, #727272); }
    .pebs-wg .pebs-wg-erl.pebs-wg-erl-zurueck > ha-icon { color:inherit; }
    @media print { .pebs-wg { display:none !important; } }`;
  // ------------------------------------------------------------------ Ende „Weitergeben“

  // ------------------------------------------------------------------ Verbund (gleich in allen peBs-Karten)
  // peBs-Verbund: Unter jedem Eintrag (Meldung, Hinweis, Aufgabe, Frage …) steht eingeklappt eine Kurzzeile „Dazu in
  // anderen Integrationen: …“ – was die Zentrale im peBs Assistenten (Dienst zusammenhang, ab Assistent 1.69.0) zu
  // diesem Eintrag in den anderen peBs-Integrationen findet: dieselbe Sache dort (mit Stand), Buchungen, Bestellungen,
  // Dokumente, Mails, Claude-Fragen und Aufgaben. Antippen klappt alles auf, „Öffnen“ springt zum Eintrag. Wurde
  // dieselbe Sache woanders erledigt, steht darunter „Erledigt in … am …“. Ohne die Zentrale fehlt die Zeile; findet
  // sie nichts, auch.
  // Karte: PebsVerbund.html(karte, { herkunft, id, schluessel, bezuege }) gibt die Zeile als HTML zurück – herkunft =
  // Domain der Integration, id = Kennung des Eintrags dort, schluessel = Schlüssel aus „Weitergeben“
  // (PebsWeitergeben.schluessel, daran hängen Claude-Fragen und Aufgaben), bezuege = Liste „art:wert“ (buchung:…,
  // vertrag:…, bestellnr:…, vertragsnr:…, paperless:…, mail:…; Beschreibung in docs/verbund.md im Repo
  // peBs-Assistent). Die Kurzzeilen aller gezeigten Einträge holt der Baustein gesammelt mit einem Aufruf kurz nach
  // dem Zeichnen (gemerkt PebsVerbund.MERKEN_MS), das Aufgeklappte beim Antippen. Er zeichnet nur seine eigene Zeile
  // neu – die Karte muss dafür nichts tun. Klicks fängt er an this.shadowRoot ab (Erfassungsphase).
  // Buchungen an Ort und Stelle (ab 02.01.2027, statt Sprung in die Kontoauszüge): PebsVerbund.buchungen(karte, id, filter,
  // text) gibt eine Zeile „Buchungen: <text>“ zurück, die beim Antippen die Buchungen aus peBs Kontoauszüge darunter zeigt –
  // filter wie im Dienst „buchungen“ (suche, ids, vertraege …). Fehlt peBs Kontoauszüge, fehlt die Zeile.
  class PebsVerbund {
    static html(karte, e) {
      if (!karte || !e || !e.herkunft || !e.id || !PebsVerbund.da(karte)) return "";
      const k = PebsVerbund.schluessel(e);
      PebsVerbund.eintraege.set(k, {
        herkunft: String(e.herkunft), id: String(e.id), schluessel: e.schluessel ? String(e.schluessel) : "",
        bezuege: (Array.isArray(e.bezuege) ? e.bezuege : []).map(String).slice(0, 80),
      });
      PebsVerbund.binden(karte);
      PebsVerbund.planen(karte, k);
      return `<div class="pebs-vb" data-pebs-vb="${k}">${PebsVerbund.zeile(k)}</div>`;
    }

    static da(karte) {
      const s = karte && karte._hass && karte._hass.services;
      return !!(s && s.pebs_assistent && s.pebs_assistent.zusammenhang);
    }

    static schluessel(e) {
      const s = `${e.herkunft}|${e.id}`;
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return `v${h.toString(36)}`;
    }

    // Kurzzeile (zugeklappt) bzw. alles (aufgeklappt)
    static zeile(k) {
      const esc = PebsVerbund.esc;
      const r = PebsVerbund.cache.get(k);
      if (!r || !r.daten) return "";
      const d = r.daten;
      const erledigt = d.erledigt && d.erledigt.text
        ? `<div class="pebs-vb-erledigt"><ha-icon icon="mdi:check-circle-outline"></ha-icon><span>${esc(d.erledigt.text)}</span></div>` : "";
      if (!d.anzahl) return erledigt;
      const auf = PebsVerbund.offen.has(k);
      const kopf = `<div class="pebs-vb-kopf" data-pebs-vb-auf="${k}"${PebsKlappen.kopf(auf, true)} role="button" tabindex="0" title="${auf ? "Zuklappen" : "Alles zeigen, was die anderen peBs-Integrationen dazu wissen"}">`
        + `<ha-icon icon="mdi:link-variant"></ha-icon><span><b>Dazu in anderen Integrationen:</b> ${esc(d.kurz || `${d.anzahl} Treffer`)}</span></div>`;
      return kopf + erledigt + (auf ? `<div class="pebs-vb-inhalt">${PebsVerbund.voll(k)}</div>${PebsKlappen.fuss(`data-pebs-vb-auf="${k}"`)}` : "");
    }

    // Zeile „Buchungen“, die sich an Ort und Stelle öffnet
    static buchungen(karte, id, filter, text = "") {
      if (!karte?._hass?.services?.pebs_kontoauszuege?.buchungen || !filter) return "";
      const k = `b${PebsVerbund.schluessel({ herkunft: "buchungen", id: `${id}|${JSON.stringify(filter)}` })}`;
      const alt = PebsVerbund.listen.get(k) || {};
      PebsVerbund.listen.set(k, { ...alt, filter, text, zeigen: alt.zeigen || 25 });
      PebsVerbund.binden(karte);
      return `<div class="pebs-vb pebs-vb-b" data-pebs-vb="${k}">${PebsVerbund.buchZeile(k)}</div>`;
    }

    static buchZeile(k) {
      const esc = PebsVerbund.esc;
      const e = PebsVerbund.listen.get(k);
      if (!e) return "";
      const auf = PebsVerbund.offen.has(k);
      const kopf = `<div class="pebs-vb-kopf" data-pebs-vb-auf="${k}"${PebsKlappen.kopf(auf, true)} role="button" tabindex="0" aria-expanded="${auf}"><ha-icon icon="mdi:bank-outline"></ha-icon><span><b>Buchungen:</b> ${esc(e.text || "aus den Kontoauszügen")}</span></div>`;
      if (!auf) return kopf;
      const r = e.r;
      const eur = (v) => `${Number(v || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
      const tag = (s) => String(s || "").slice(0, 10).split("-").reverse().join(".");
      const liste = (r && r.buchungen) || [];
      const innen = e.fehler ? `<div class="pebs-vb-klein">${esc(e.fehler)}</div>` : !r ? `<div class="pebs-vb-klein">Buchungen werden geladen …</div>`
        : liste.map((b) => {
          const fund = b.zweck_fund || {};
          return `<div class="pebs-vb-buchung"><div class="pebs-vb-btitel"><b>${esc(b.name_eigen || b.gegenpartei || "Buchung")}</b><b class="${b.betrag < 0 ? "minus" : "plus"}">${eur(b.betrag)}</b></div>`
            + `<div class="pebs-vb-klein">${tag(b.datum)} · ${esc(b.konto || "")} · ${esc(b.kategorie || "")}${b.umbuchung ? " · Umbuchung, zählt nicht mit" : ""}</div>`
            + `<div>${b.betrag > 0 ? "Absender" : "Empfänger"}: <b>${esc(b.empfaenger || b.gegenpartei || "nicht angegeben")}</b></div>`
            + (fund.text ? `<div class="pebs-vb-zweck">${esc(fund.text)}</div>` : "")
            + (b.zweck ? `<div class="${fund.text ? "pebs-vb-klein" : "pebs-vb-zweck"}">${esc(b.zweck)}</div>` : fund.text ? "" : `<div class="minus">Kein Verwendungszweck angegeben</div>`)
            + (b.notiz ? `<div class="pebs-vb-klein">Notiz: ${esc(b.notiz)}</div>` : "") + "</div>";
        }).join("") || `<div class="pebs-vb-klein">Keine passende Buchung in den Kontoauszügen gefunden.</div>`;
      const rest = r ? r.anzahl - liste.length : 0;
      return `${kopf}<div class="pebs-vb-inhalt">${innen}${rest > 0 ? `<div><button type="button" class="pebs-vb-mehr" data-pebs-vb-mehr="${k}" data-pebs-weiter>Weitere ${Math.min(50, rest)} von ${rest} zeigen</button></div>` : ""}</div>${PebsKlappen.fuss(`data-pebs-vb-auf="${k}"`)}`;
    }

    static async buchLaden(karte, k) {
      const e = PebsVerbund.listen.get(k);
      if (!e || !karte?._hass) return;
      try {
        const w = await karte._hass.callWS({ type: "call_service", domain: "pebs_kontoauszuege", service: "buchungen", service_data: { sortierung: "datum_ab", ...e.filter, pro_seite: e.zeigen }, return_response: true });
        PebsVerbund.listen.set(k, { ...PebsVerbund.listen.get(k), r: (w && w.response) || { buchungen: [], anzahl: 0 }, fehler: "" });
      } catch (x) {
        PebsVerbund.listen.set(k, { ...PebsVerbund.listen.get(k), fehler: `Buchungen nicht geladen: ${x.message || x}` });
      }
      PebsVerbund.zeichnen(k);
    }

    // Treffer aus den Kontoauszügen: statt „Öffnen“ die Buchung bzw. die Zahlungen des Vertrags gleich dort
    static buchTreffer(t) {
      const q = new URLSearchParams(String(t.link?.pfad || "").split("?")[1] || "");
      const suche = q.get("pebs_suche"), vertrag = q.get("pebs_vertrag");
      const karte = PebsVerbund.karteZuletzt || [...PebsVerbund.karten][0];
      if ((!suche && !vertrag) || !/kontoausz/i.test(t.domain || "") && !vertrag) return "";
      return PebsVerbund.buchungen(karte, `treffer:${suche || vertrag}`, suche ? { suche } : { vertraege: [vertrag] }, suche ? "diese Buchung ganz" : "alle Zahlungen dieses Vertrags");
    }

    static voll(k) {
      const esc = PebsVerbund.esc;
      const r = PebsVerbund.cache.get(k);
      const v = r && r.voll;
      if (!v) return `<div class="pebs-vb-klein">${r && r.vollFehler ? esc(r.vollFehler) : "Wird geladen …"}</div>`;
      const gruppen = v.gruppen || [];
      if (!gruppen.length) return `<div class="pebs-vb-klein">Nichts mehr gefunden.</div>`;
      return gruppen.map((g) => `<div class="pebs-vb-gruppe"><div class="pebs-vb-gname">${g.icon ? `<ha-icon icon="${esc(g.icon)}"></ha-icon>` : ""}${esc(g.name || g.domain || "")}</div>`
        + (g.treffer || []).map((t) => {
          const stand = t.status_text ? `<span class="pebs-vb-stand${t.status && t.status !== "offen" ? " zu" : ""}">${esc(t.status_text)}</span>` : "";
          const buch = PebsVerbund.buchTreffer({ ...t, domain: g.domain || t.domain || "" });
          const link = !buch && t.link && t.link.pfad ? `<a href="#" data-pebs-vb-link="${esc(t.link.pfad)}" title="Dort öffnen">Öffnen</a>` : "";
          return `<div class="pebs-vb-treffer"><div class="pebs-vb-titel">${esc(t.titel || "")}${stand}${link}</div>${t.text ? `<div class="pebs-vb-text">${esc(t.text)}</div>` : ""}${buch}</div>`;
        }).join("") + "</div>").join("");
    }

    // Kurzzeilen gesammelt holen: alle Einträge der Karte ohne frische Antwort mit einem Aufruf
    static planen(karte, k) {
      const r = PebsVerbund.cache.get(k);
      if (r && (r.laedt || Date.now() - r.zeit < PebsVerbund.MERKEN_MS)) return;
      PebsVerbund.wartend.add(k);
      PebsVerbund.karteZuletzt = karte;
      clearTimeout(PebsVerbund.uhr);
      PebsVerbund.uhr = setTimeout(() => PebsVerbund.laden(), 80);
    }

    static async laden() {
      const karte = PebsVerbund.karteZuletzt;
      const hass = karte && karte._hass;
      const keys = [...PebsVerbund.wartend].slice(0, 120);
      PebsVerbund.wartend.clear();
      if (!hass || typeof hass.callWS !== "function" || !keys.length) return;
      const liste = keys.map((k) => ({ ref: k, ...PebsVerbund.eintraege.get(k) })).filter((e) => e.herkunft);
      keys.forEach((k) => PebsVerbund.cache.set(k, { ...(PebsVerbund.cache.get(k) || {}), laedt: true, zeit: Date.now() }));
      let antwort = null;
      try {
        const w = await hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "zusammenhang", service_data: { eintraege: liste }, return_response: true });
        antwort = (w && w.response && w.response.eintraege) || {};
      } catch (x) {
        antwort = {};
      }
      keys.forEach((k) => {
        const alt = PebsVerbund.cache.get(k) || {};
        PebsVerbund.cache.set(k, { ...alt, laedt: false, zeit: Date.now(), daten: antwort[k] || { anzahl: 0 }, voll: alt.voll && antwort[k] ? alt.voll : null });
        PebsVerbund.zeichnen(k);
      });
    }

    static async vollLaden(karte, k) {
      const hass = karte && karte._hass;
      const e = PebsVerbund.eintraege.get(k);
      if (!hass || !e) return;
      try {
        const w = await hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "zusammenhang", service_data: { eintraege: [{ ref: k, ...e }], voll: true }, return_response: true });
        const d = w && w.response && w.response.eintraege && w.response.eintraege[k];
        const alt = PebsVerbund.cache.get(k) || {};
        PebsVerbund.cache.set(k, { ...alt, daten: d || alt.daten, voll: d || { gruppen: [] }, vollFehler: "", zeit: Date.now() });
      } catch (x) {
        const alt = PebsVerbund.cache.get(k) || {};
        PebsVerbund.cache.set(k, { ...alt, vollFehler: `Nicht geladen: ${x.message || x}` });
      }
      PebsVerbund.zeichnen(k);
    }

    // nur die eigene Zeile neu zeichnen – in allen Karten, die sie zeigen
    static zeichnen(k) {
      for (const karte of PebsVerbund.karten) {
        const w = karte.shadowRoot;
        if (!w || typeof w.querySelectorAll !== "function") continue;
        w.querySelectorAll(`[data-pebs-vb="${k}"]`).forEach((el) => { el.innerHTML = PebsVerbund.listen.has(k) ? PebsVerbund.buchZeile(k) : PebsVerbund.zeile(k); });
      }
    }

    static binden(karte) {
      PebsVerbund.karten.add(karte);
      const w = karte.shadowRoot;
      if (!w || typeof w.addEventListener !== "function") return;
      if (!w.__pebsVbBlatt) {
        try {
          w.__pebsVbBlatt = new CSSStyleSheet();
          w.__pebsVbBlatt.replaceSync(PebsVerbund.STIL);
        } catch (x) {
          w.__pebsVbBlatt = "ohne";
        }
      }
      if (w.__pebsVbBlatt !== "ohne" && Array.isArray(w.adoptedStyleSheets) && !w.adoptedStyleSheets.includes(w.__pebsVbBlatt)) {
        try {
          w.adoptedStyleSheets = [...w.adoptedStyleSheets, w.__pebsVbBlatt];
        } catch (x) {
          /* ohne eigenen Stil */
        }
      }
      if (w.__pebsVbAn) return;
      w.__pebsVbAn = true;
      const handeln = (ev) => {
        const t = ev.target && ev.target.closest ? ev.target : null;
        if (!t) return;
        const link = t.closest("[data-pebs-vb-link]");
        const mehr = t.closest("[data-pebs-vb-mehr]");
        const auf = link || mehr ? null : t.closest("[data-pebs-vb-auf]");
        if (!link && !auf && !mehr) return;
        if (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ") return;
        ev.preventDefault();
        ev.stopPropagation();
        if (link) {
          PebsVerbund.navigieren(link.dataset.pebsVbLink);
          return;
        }
        if (mehr) {
          const e = PebsVerbund.listen.get(mehr.dataset.pebsVbMehr);
          if (e) e.zeigen += 50;
          PebsVerbund.buchLaden(karte, mehr.dataset.pebsVbMehr);
          return;
        }
        const k = auf.dataset.pebsVbAuf;
        if (PebsVerbund.offen.has(k)) PebsVerbund.offen.delete(k);
        else {
          PebsVerbund.offen.add(k);
          const r = PebsVerbund.cache.get(k);
          if (PebsVerbund.listen.has(k)) PebsVerbund.buchLaden(karte, k);
          else if (!r || !r.voll) PebsVerbund.vollLaden(karte, k);
        }
        PebsVerbund.zeichnen(k);
      };
      w.addEventListener("click", handeln, true);
      w.addEventListener("keydown", handeln, true);
    }

    static navigieren(pfad) {
      if (!pfad) return;
      window.history.pushState(null, "", pfad);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }

    // nach einer eigenen Antwort (Erledigt, Ignorieren …): Kurzzeilen neu holen
    static vergessen() {
      PebsVerbund.cache.clear();
    }

    static esc(s) {
      return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
  }
  PebsVerbund.MERKEN_MS = 120000;
  PebsVerbund.eintraege = new Map(); // Schlüssel → { herkunft, id, schluessel, bezuege }
  PebsVerbund.cache = new Map(); // Schlüssel → { zeit, laedt, daten, voll, vollFehler }
  PebsVerbund.listen = new Map(); // Buchungen an Ort und Stelle: Schlüssel → { filter, text, zeigen, r, fehler }
  PebsVerbund.offen = new Set();
  PebsVerbund.wartend = new Set();
  PebsVerbund.karten = new Set();
  PebsVerbund.karteZuletzt = null;
  PebsVerbund.uhr = null;
  PebsVerbund.STIL = `.pebs-vb { margin:6px 0 0; font-size:.85rem; line-height:1.35; }
    .pebs-vb:empty { display:none; }
    .pebs-vb .pebs-vb-kopf { min-height:34px; box-sizing:border-box; }
    .pebs-vb .pebs-vb-buchung { padding:5px 0; border-bottom:1px solid var(--divider-color, #ddd); overflow-wrap:anywhere; color:var(--primary-text-color, #212121); }
    .pebs-vb .pebs-vb-btitel { display:flex; justify-content:space-between; gap:10px; }
    .pebs-vb .pebs-vb-btitel .minus, .pebs-vb .minus { color:var(--error-color, #db4437); } .pebs-vb .plus { color:var(--success-color, #43a047); }
    .pebs-vb .pebs-vb-zweck { color:var(--info-color, #039be5); font-weight:500; }
    .pebs-vb .pebs-vb-mehr { font:inherit; font-size:.8rem; border:1px solid var(--divider-color, #ddd); border-radius:14px; padding:4px 10px; cursor:pointer;
      background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
    .pebs-vb .pebs-vb-kopf { display:flex; align-items:center; gap:6px; padding:5px 8px; border-radius:8px; cursor:pointer;
      border:1px dashed var(--divider-color, #ddd); color:var(--secondary-text-color, #727272); -webkit-user-select:none; user-select:none; }
    .pebs-vb .pebs-vb-kopf:hover { background:rgba(var(--rgb-primary-color, 3, 169, 244), .06); }
    .pebs-vb .pebs-vb-kopf:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
    .pebs-vb .pebs-vb-kopf b { color:var(--primary-text-color, #212121); font-weight:600; }
    .pebs-vb .pebs-vb-kopf > span { flex:1; min-width:0; overflow-wrap:anywhere; }
    .pebs-vb ha-icon { --mdc-icon-size:16px; width:16px; height:16px; display:inline-flex; flex:none; margin:1px 0 0; }
    .pebs-vb .pebs-vb-kopf > ha-icon:first-child { color:var(--primary-color, #03a9f4); }
    .pebs-vb .pebs-vb-erledigt { display:flex; align-items:center; gap:6px; margin:4px 2px 0; color:var(--success-color, #43a047); font-size:.82rem; }
    .pebs-vb .pebs-vb-inhalt { margin:4px 0 0 10px; padding-left:10px; border-left:2px solid var(--divider-color, #ddd); display:flex; flex-direction:column; gap:8px; }
    .pebs-vb .pebs-vb-gname { display:flex; align-items:center; gap:5px; font-weight:600; font-size:.8rem; color:var(--secondary-text-color, #727272);
      text-transform:none; margin-bottom:2px; }
    .pebs-vb .pebs-vb-treffer { padding:3px 0; }
    .pebs-vb .pebs-vb-titel { display:flex; flex-wrap:wrap; align-items:baseline; gap:6px; color:var(--primary-text-color, #212121); overflow-wrap:anywhere; }
    .pebs-vb .pebs-vb-titel a { color:var(--primary-color, #03a9f4); text-decoration:none; font-size:.8rem; cursor:pointer; }
    .pebs-vb .pebs-vb-text { font-size:.8rem; color:var(--secondary-text-color, #727272); white-space:pre-line; overflow-wrap:anywhere; }
    .pebs-vb .pebs-vb-stand { font-size:.72rem; padding:0 6px; border-radius:8px; border:1px solid var(--warning-color, #ffa600); color:var(--warning-color, #ffa600); }
    .pebs-vb .pebs-vb-stand.zu { border-color:var(--success-color, #43a047); color:var(--success-color, #43a047); }
    .pebs-vb .pebs-vb-klein { font-size:.8rem; color:var(--secondary-text-color, #727272); }
    @media print { .pebs-vb { display:none !important; } }`;
  // ------------------------------------------------------------------ Ende „Verbund“

  // ------------------------------------------------------------------ Die Karte
  // ------------------------------------------------------------------ Auf- und Zuklappen (gleich in allen peBs-Karten)
  // Jeder aufklappbare Bereich (<details>) zeigt rechts in seiner Überschrift einen Doppelpfeil als Markierung: nach unten =
  // lässt sich aufklappen, nach oben = ist offen. Die ganze Zeile der Überschrift reagiert auf Tipp und Klick, ein Tipp auf
  // eine offene Überschrift klappt den Bereich wieder zu. Ist ein Bereich offen, steht an seinem Ende die Zeile „Zuklappen“
  // mit Doppelpfeil nach oben – auch sie reagiert auf ganzer Breite. Danach rollt die Überschrift wieder ins Bild, falls sie
  // nach oben hinausgeschoben war. Am Aufbau der Karte ändert sich nichts: Pfeil und Zeile unten sind reine Gestaltung
  // (::after), der Tipp auf die Zeile unten wird an der Wurzel abgefangen; die Karte erfährt das Zuklappen wie gewohnt über
  // „toggle“. Ausnehmen: <details data-pebs-klapp="aus"> (z. B. Menüs, die nur wie ein Aufklapp-Bereich gebaut sind).
  // Bereiche mit eigenem Verfahren (die Karte merkt sich selbst, was offen ist, und zeichnet neu; ab 02.01.2027): In die Zeile
  // oben kommt ${PebsKlappen.kopf(offen)} – Doppelpfeil rechts, mit kopf(offen, true) steht davor „aufklappen“ bzw.
  // „zuklappen“, mit kopf(offen, false, true) sitzt der Pfeil oben (der aufgeklappte Inhalt steckt in derselben Zeile). Ans
  // Ende des offenen Bereichs kommt ${PebsKlappen.fuss(`data-aktion="…"`)} mit genau den data-Angaben der Zeile oben: eine
  // Zeile über die ganze Breite, die dasselbe auslöst; danach rollt die Zeile oben wieder ins Bild. Ein kleiner Knopf oder Link,
  // der darunter etwas aufklappt, bekommt ${PebsKlappen.kopfKlein(offen)}: kleiner Doppelpfeil hinter dem Text.
  // Einbinden: PebsKlappen.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  class PebsKlappen {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let k = PebsKlappen.gebunden.get(wurzel);
      if (!k) {
        k = new PebsKlappen(wurzel);
        PebsKlappen.gebunden.set(wurzel, k);
      }
      return k;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsKlappen.stil());
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
      } catch (e) {
        return; // ältere Browser oder Tests ohne echtes DOM: ohne Pfeil und ohne Zeile unten
      }
      if (typeof wurzel.addEventListener !== "function") return;
      wurzel.addEventListener("click", (e) => this.klick(e));
      wurzel.addEventListener("click", (e) => this.fussKlick(e), true);
      wurzel.addEventListener("keydown", (e) => {
        if (e.defaultPrevented || (e.key !== "Enter" && e.key !== " ") || !e.target?.classList?.contains("pebs-klapp-fuss")) return;
        e.preventDefault();
        e.target.click();
      });
    }

    // Angaben für die Zeile oben eines Bereichs mit eigenem Verfahren
    static kopf(auf, wort = false, innen = false) {
      return ` data-pebs-kopf="${auf ? "auf" : "zu"}"${wort ? " data-pebs-wort" : ""}${innen ? " data-pebs-innen" : ""}`;
    }

    // kleiner Doppelpfeil hinter einem Knopf oder Link, der darunter etwas aufklappt
    static kopfKlein(auf) {
      return ` data-pebs-auf="${auf ? "auf" : "zu"}"`;
    }

    // Zeile „Zuklappen“ unten; angaben = dieselben data-Angaben wie in der Zeile oben
    static fuss(angaben, text = "Zuklappen") {
      return `<div class="pebs-klapp-fuss" role="button" tabindex="0" ${angaben}>${text}</div>`;
    }

    // Tipp auf „Zuklappen“ unten: Die Karte klappt selbst zu (gleiche data-Angaben) – hier rollt nur die Zeile oben ins Bild
    fussKlick(e) {
      const f = e.target?.closest?.(".pebs-klapp-fuss");
      if (!f || typeof requestAnimationFrame !== "function") return;
      const daten = [...f.attributes].filter((a) => a.name.startsWith("data-") && !/^data-pebs-(kopf|auf|wort|innen|weiter)$/.test(a.name));
      if (!daten.length) return;
      const passt = (el) => daten.every((a) => el.getAttribute(a.name) === a.value);
      const wahl = daten.map((a) => `[${a.name}]`).join("");
      const zeigen = (rest) => {
        const kopf = [...this.wurzel.querySelectorAll(`[data-pebs-kopf]${wahl}, [data-pebs-auf]${wahl}`)].find(passt);
        if (kopf && (kopf.getAttribute("data-pebs-kopf") || kopf.getAttribute("data-pebs-auf")) === "zu") {
          if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) return PebsPosition.zeigen(kopf);
          const r = kopf.getBoundingClientRect();
          const hoehe = window.innerHeight || document.documentElement.clientHeight;
          if (r.top < 64 || r.top > hoehe - 40) kopf.scrollIntoView({ block: "center", behavior: "auto" });
        } else if (rest) setTimeout(() => zeigen(rest - 1), 120);
      };
      requestAnimationFrame(() => requestAnimationFrame(() => zeigen(5)));
    }

    // Ein Klick, der den Bereich selbst trifft (nicht seinen Inhalt), und zwar in der Zeile ganz unten
    klick(e) {
      const d = e.target;
      if (!d || d.localName !== "details" || !d.open || d.getAttribute("data-pebs-klapp") === "aus") return;
      if (!PebsKlappen.inZeileUnten(d, e.clientY)) return;
      e.preventDefault();
      d.open = false;
      const kopf = d.querySelector(":scope > summary") || d;
      const zeigen = () => {
        const r = kopf.getBoundingClientRect();
        const hoehe = window.innerHeight || document.documentElement.clientHeight;
        if (r.top < 64 || r.bottom > hoehe) kopf.scrollIntoView({ block: "center", behavior: "auto" });
      };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(zeigen);
      else zeigen();
    }

    static inZeileUnten(d, y) {
      const r = d.getBoundingClientRect();
      let hoehe = 40, rand = 0;
      try {
        const zeile = getComputedStyle(d, "::after"), eigen = getComputedStyle(d);
        const px = (v) => parseFloat(v) || 0;
        hoehe = (px(zeile.height) || 20) + px(zeile.paddingTop) + px(zeile.paddingBottom) + px(zeile.borderTopWidth);
        rand = px(eigen.paddingBottom) + px(eigen.borderBottomWidth);
      } catch (e) {
        /* dann mit den üblichen Maßen */
      }
      return y >= r.bottom - rand - hoehe - 1 && y <= r.bottom;
    }

    static pfeil(pfad) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#8a8a8a" d="${pfad}"/></svg>`;
      return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    }

    static stil() {
      const K = `details:not([data-pebs-klapp="aus"])`;
      const runter = PebsKlappen.pfeil("M16.59,5.59L18,7L12,13L6,7L7.41,5.59L12,10.17L16.59,5.59M16.59,11.59L18,13L12,19L6,13L7.41,11.59L12,16.17L16.59,11.59Z");
      const hoch = PebsKlappen.pfeil("M7.41,18.41L6,17L12,11L18,17L16.59,18.41L12,13.83L7.41,18.41M7.41,12.41L6,11L12,5L18,11L16.59,12.41L12,7.83L7.41,12.41Z");
      return `
        ${K} > summary { cursor: pointer; list-style: none; position: relative; box-sizing: border-box; padding-right: 30px;
          min-height: 28px; -webkit-tap-highlight-color: transparent; }
        ${K} > summary::-webkit-details-marker { display: none; }
        ${K} > summary::marker { content: ""; }
        ${K} > summary::after { content: ""; position: absolute; right: 4px; top: 50%; width: 22px; height: 22px;
          margin: -11px 0 0; padding: 0; border: 0; transform: none; background: ${runter} center / 22px 22px no-repeat; }
        ${K}[open] > summary::after { background-image: ${hoch}; }
        ${K}[open]::after { content: "Zuklappen"; display: block; box-sizing: content-box; height: 20px; line-height: 20px;
          margin: 8px 0 0; padding: 10px 30px 10px 4px; border-top: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3));
          color: var(--secondary-text-color, #727272); font-size: 13px; font-weight: 400; text-align: left; cursor: pointer;
          background: ${hoch} right 4px center / 22px 22px no-repeat; -webkit-tap-highlight-color: transparent; }
        [data-pebs-kopf] { position: relative; box-sizing: border-box; cursor: pointer; padding-right: 34px !important;
          -webkit-tap-highlight-color: transparent; }
        [data-pebs-kopf][data-pebs-innen] { padding-right: 0 !important; }
        [data-pebs-kopf]::after { content: ""; position: absolute; right: 6px; top: 50%; width: 22px; height: 22px; margin: -11px 0 0;
          padding: 0; border: 0; transform: none; background: #8a8a8a; pointer-events: none;
          -webkit-mask: ${runter} center / 22px 22px no-repeat; mask: ${runter} center / 22px 22px no-repeat; }
        [data-pebs-kopf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
        [data-pebs-kopf][data-pebs-innen]::after { top: 10px; margin: 0; }
        [data-pebs-kopf][data-pebs-wort] { padding-right: 112px !important; }
        [data-pebs-kopf][data-pebs-wort]::before { content: "aufklappen"; position: absolute; right: 31px; top: 50%; height: 20px;
          margin: -10px 0 0; line-height: 20px; font-size: 12px; font-weight: 600; color: var(--primary-color, #03a9f4);
          white-space: nowrap; pointer-events: none; }
        [data-pebs-kopf="auf"][data-pebs-wort]::before { content: "zuklappen"; }
        [data-pebs-kopf][data-pebs-wort]::after { background: var(--primary-color, #03a9f4); }
        [data-pebs-auf]::after { content: ""; display: inline-block; flex: none; width: 16px; height: 16px; margin: 0 -2px 0 4px; padding: 0;
          border: 0; vertical-align: -3px; background: currentColor; -webkit-mask: ${runter} center / 16px 16px no-repeat;
          mask: ${runter} center / 16px 16px no-repeat; }
        [data-pebs-auf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
        :is(.kpi, .kachel)[data-pebs-auf] { position: relative; }
        :is(.kpi, .kachel)[data-pebs-auf]::after { position: absolute; top: 7px; right: 8px; margin: 0; background: #8a8a8a; }
        .pebs-klapp-fuss { display: block; box-sizing: border-box; width: 100%; margin: 8px 0 2px; padding: 8px 34px 8px 10px;
          min-height: 36px; line-height: 20px; border: 0; border-radius: 8px; font-size: 13px; font-weight: 600; text-align: left;
          color: var(--secondary-text-color, #727272); cursor: pointer; user-select: none; -webkit-user-select: none;
          background: ${hoch} right 6px center / 22px 22px no-repeat rgba(127, 127, 127, 0.14);
          -webkit-tap-highlight-color: transparent; }
        @media (max-width: 480px) {
          [data-pebs-kopf][data-pebs-wort] { padding-right: 34px !important; }
          [data-pebs-kopf][data-pebs-wort]::before { display: none; }
        }
      `;
    }
  }
  PebsKlappen.gebunden = new WeakMap();
  // ------------------------------------------------------------------ Ende „Auf- und Zuklappen“

  // ------------------------------------------------------------------ An Ort und Stelle aufklappen (gleich in allen peBs-Karten)
  // Was früher in einen anderen Reiter oder eine andere Karte sprang, öffnet sich direkt unter der angetippten Stelle (Regel vom
  // 02.01.2027: „so wenig wie möglich rumspringen“, springen darf nur der Weg in den Persönlichen Berater). Ein zweiter Tipp oder
  // „Zuklappen“ unten schließt wieder. Karte:
  // - PebsEinblenden.fuer(this) gibt die Instanz der Karte; im Konstruktor einmal .orte = "…" setzen (Selektoren, hinter deren
  //   nächstem Vorfahren des Auslösers der Bereich stehen soll) und .aktionen = (el) => true/false (wer bekommt den Doppelpfeil).
  // - Beim Antippen: .umschalten(el, () => html, laden) – html wird bei jedem Zeichnen neu geholt; laden (freiwillig, async) läuft
  //   einmal beim Öffnen, danach wird gezeichnet.
  // - Nach jedem Zeichnen der Karte, vor dem Anbinden der Klicks: .zeichnen(). Beim Wechsel des Reiters: .leeren().
  // Der Auslöser wird an seinen data-Angaben und seiner Nummer unter gleichen wiedererkannt, in Bereichen mit dem äußeren.
  class PebsEinblenden {
    static fuer(karte) {
      let e = PebsEinblenden.alle.get(karte);
      if (!e) {
        e = new PebsEinblenden(karte);
        PebsEinblenden.alle.set(karte, e);
      }
      return e;
    }

    constructor(karte) {
      this.karte = karte;
      this.offen = new Map();
      this.nr = 0;
      this.orte = ".knoepfe, .links, .chips, li, .klein, p";
      this.aktionen = null;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(`.pebs-ein { margin: 6px 0 10px; padding: 8px 10px; border: 2px solid var(--primary-color, #03a9f4); border-radius: 10px;
            background: var(--card-background-color, #fff); color: var(--primary-text-color, #212121); cursor: default; grid-column: 1 / -1; min-width: 0;
            box-sizing: border-box; text-align: left; }
          .pebs-ein .pebs-ein { border-width: 1px; } tr.pebs-ein-zeile > td { padding: 0 !important; }`);
        const w = karte.shadowRoot;
        w.adoptedStyleSheets = [...(w.adoptedStyleSheets || []), blatt];
      } catch (e) {
        /* ohne eigenen Stil (Tests ohne echtes DOM) */
      }
    }

    static daten(el) {
      return [...el.attributes].filter((a) => a.name.startsWith("data-") && !a.name.startsWith("data-pebs")).map((a) => [a.name, a.value]);
    }

    static merkmal(el) {
      return PebsEinblenden.daten(el).map((x) => x.join("=")).join("\n");
    }

    gleiche(innen, merkmal) {
      const w = innen || this.karte.shadowRoot;
      return [...w.querySelectorAll("[data-aktion], [data-a]")].filter((x) => !x.classList.contains("pebs-klapp-fuss") && (x.closest(".pebs-ein") || null) === (innen || null) && PebsEinblenden.merkmal(x) === merkmal);
    }

    neuZeichnen() {
      const k = this.karte;
      const f = k._darstellen || k._render || k._zeichnen;
      if (f) f.call(k);
    }

    zu(nr) {
      const weg = new Set([nr]);
      for (const [k, e] of this.offen) if (weg.has(e.innen)) weg.add(k);
      weg.forEach((k) => this.offen.delete(k));
    }

    leeren() {
      this.offen.clear();
    }

    umschalten(el, inhalt, laden = null) {
      const innen = el.closest(".pebs-ein");
      const in_ = innen ? Number(innen.getAttribute("data-pebs-ein")) : 0;
      if (innen && el.classList.contains("pebs-klapp-fuss")) {
        this.zu(in_);
        this.neuZeichnen();
        return;
      }
      const merkmal = PebsEinblenden.merkmal(el);
      const n = Math.max(0, this.gleiche(innen, merkmal).indexOf(el));
      const da = [...this.offen].find(([, e]) => e.innen === in_ && e.merkmal === merkmal && e.n === n);
      if (da) {
        this.zu(da[0]);
        this.neuZeichnen();
        return;
      }
      this.nr += 1;
      const nr = this.nr;
      this.offen.set(nr, { innen: in_, merkmal, n, inhalt, daten: PebsEinblenden.daten(el) });
      this.neuZeichnen();
      if (typeof PebsPosition !== "undefined") PebsPosition.zeigen(this.karte.shadowRoot.querySelector(`.pebs-ein[data-pebs-ein="${nr}"]`));
      if (laden) Promise.resolve(laden()).then(() => { if (this.offen.has(nr)) this.neuZeichnen(); });
    }

    zeichnen() {
      const w = this.karte.shadowRoot;
      if (!w || typeof w.querySelectorAll !== "function") return;
      w.querySelectorAll(".pebs-ein, tr.pebs-ein-zeile").forEach((x) => x.remove());
      this.marken(w);
      for (const [nr, e] of this.offen) {
        const innen = e.innen ? w.querySelector(`.pebs-ein[data-pebs-ein="${e.innen}"]`) : null;
        if (e.innen && !innen) continue;
        const el = this.gleiche(innen, e.merkmal)[e.n];
        if (!el) continue;
        for (const a of ["data-pebs-kopf", "data-pebs-auf"]) if (el.hasAttribute(a)) el.setAttribute(a, "auf");
        el.setAttribute("aria-expanded", "true");
        let html = "";
        try {
          html = e.inhalt();
        } catch (x) {
          html = `<div>Nicht darstellbar: ${String(x.message || x).replace(/[<&]/g, "")}</div>`;
        }
        const angaben = e.daten.map(([a, v]) => `${a}="${String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`).join(" ");
        const ruhig = e.daten.some(([a]) => a === "data-a") ? "data-a" : "data-aktion"; // Tipp auf den Inhalt löst außen nichts aus
        const kasten = `<div class="pebs-ein" data-pebs-ein="${nr}" ${ruhig}="nichts">${html}${PebsKlappen.fuss(angaben)}</div>`;
        const zeile = el.closest("tr");
        if (zeile) zeile.insertAdjacentHTML("afterend", `<tr class="pebs-ein-zeile"><td colspan="${zeile.children.length}">${kasten}</td></tr>`);
        else (el.hasAttribute("data-pebs-kopf") ? el : el.closest(this.orte) || el).insertAdjacentHTML("afterend", kasten);
        this.marken(w.querySelector(`.pebs-ein[data-pebs-ein="${nr}"]`));
      }
    }

    marken(ort) {
      if (!this.aktionen || !ort) return;
      for (const el of ort.querySelectorAll("[data-aktion], [data-a]")) {
        if (el.classList.contains("pebs-klapp-fuss") || el.hasAttribute("data-pebs-kopf") || el.hasAttribute("data-pebs-auf") || !this.aktionen(el)) continue;
        el.setAttribute("data-pebs-auf", "zu");
        el.setAttribute("aria-expanded", "false");
      }
    }
  }
  PebsEinblenden.alle = new WeakMap();
  // ------------------------------------------------------------------ Ende „An Ort und Stelle aufklappen“

  // ------------------------------------------------------------------ Fragezeichen und Zahnrad (gleich in allen peBs-Karten)
  // Über der Karte steht rechts außen eine schmale Zeile mit zwei Zeichen: Fragezeichen = Erklärungen (grün umrandet),
  // Zahnrad = Einstellungen (blau umrandet). Nur die Zeichen öffnen (nicht die Zeile, kein Pfeil nach unten); der Bereich
  // geht direkt darunter auf und schiebt die Karte nach unten. Oben und unten hat er je eine Zeile in der Rahmenfarbe mit
  // Pfeil nach oben, die auf ganzer Breite schließt. Die Erklärungen sind nach Abschnitten gegliedert (Balken über die
  // ganze Breite): „Zu den Einstellungen“ (nur solange sie offen sind), „Zum Reiter …“ (nur der gerade offene), „Allgemein“.
  // Muster: peBs FRITZ!Box-Infos 1.14.0 (Wünsche des Nutzers vom 30.12.2026); Stand des Bausteins: 30.12.2026.
  //
  // Einbinden (Karten, die alles neu zeichnen – shadowRoot.innerHTML = …):
  //   direkt nach dem Zeichnen, vor dem Anbinden der Klicks:
  //     PebsLeiste.zeichnen(this, { hilfe: () => [[titel, html], …], einst: () => html, geaendert: bool, neu: () => this._render() });
  //   hilfe  – Abschnitte der Erklärungen; leere fallen weg. Fehlt hilfe, gibt es kein Fragezeichen.
  //   einst  – eigene Einstellungen der Karte als HTML (wird in den blauen Bereich gesetzt). Fehlt einst, zeigt die Karte
  //            das Zahnrad nur, wenn „peBs Menü-Zahlen“ Schalter für sie hat (es fragt dann pebsEinstellungenPlatz() ab).
  //   einstHilfe – Erklärung zu den Einstellungen (HTML), steht bei offenen Einstellungen als erster Abschnitt.
  //   geaendert – oranger Punkt am Zahnrad (nicht gespeicherte Änderungen).
  //   schonen – true: Erklärungen und Einstellungen nur bei Änderung neu setzen, die Einstellungen nie, während darin
  //            getippt wird (für Karten, die nur Teile neu zeichnen und ihre Klicks an der Wurzel abfangen).
  //   neu    – zeichnet die Karte neu, wenn ein Bereich auf- oder zugeht. Fehlt neu (Karten, die ihr Gerüst nur einmal bauen),
  //            zeichnet nur der Baustein seine Zeile und Bereiche neu.
  //   In der Karte außerdem: pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }
  // Der Baustein hält seine Zeile und die beiden Bereiche in einem eigenen Knoten und setzt ihn nach jedem Zeichnen wieder
  // an den Anfang – so überleben die Schalter von „peBs Menü-Zahlen“ das Neuzeichnen. Offen/zu merkt er sich selbst:
  // PebsLeiste.offen(karte, "einst" | "hilfe") und PebsLeiste.oeffnen(karte, name, auf = true, zeichnen = true).
  class PebsLeiste {
    static stand(karte) {
      return (karte._pl ||= { hilfe: false, einst: false, mz: 0, knoten: null, opt: {}, gebunden: false });
    }

    static offen(karte, name) { return !!PebsLeiste.stand(karte)[name === "hilfe" ? "hilfe" : "einst"]; }

    static oeffnen(karte, name, auf = true, zeichnen = true) {
      const p = PebsLeiste.stand(karte), n = name === "hilfe" ? "hilfe" : "einst";
      if (p[n] === !!auf) return;
      p[n] = !!auf;
      if (!zeichnen) return;
      if (typeof p.opt.neu === "function") p.opt.neu(); else PebsLeiste.zeichnen(karte, p.opt); // ohne „neu“ zeichnet nur der Baustein neu
    }

    // Für „peBs Menü-Zahlen“ (ab 2.14.0): Platz für seine Schalter, solange die Einstellungen offen sind
    static platz(karte) {
      const p = PebsLeiste.stand(karte), neu = !PebsLeiste.mzDa(p);
      p.mz = Date.now();
      if (neu && p.knoten) PebsLeiste.leiste(karte); // jetzt ist bekannt, dass es Schalter gibt: Zahnrad zeigen
      return p.einst && p.knoten ? p.knoten.querySelector("#pl-mz") : null;
    }

    static mzDa(p) { return Date.now() - p.mz < 20000; }

    static esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

    static bauen(karte) {
      const p = PebsLeiste.stand(karte);
      if (p.knoten) return p.knoten;
      const k = p.knoten = document.createElement("div");
      k.id = "pl";
      const zu = (name, icon, text) => `<div id="pl-${name}" class="pl pl-${name}" hidden><button type="button" class="pl-zu" data-pl="${name}-zu" title="${text} schließen"><ha-icon icon="${icon}"></ha-icon><span>${text}</span><i class="pl-version"></i><b>▴</b></button><div id="pl-${name}-inhalt" class="pl-inhalt"></div>${name === "einst" ? `<div id="pl-mz" class="pl-inhalt pl-mz"></div>` : ""}<button type="button" class="pl-zu unten" data-pl="${name}-zu" data-unten="1" title="${text} schließen"><b>▴</b>${text} schließen</button></div>`;
      k.innerHTML = `<style>${PebsLeiste.stil()}</style><div id="pl-leiste"></div>${zu("hilfe", "mdi:help-circle-outline", "Erklärungen")}${zu("einst", "mdi:cog-outline", "Einstellungen")}`;
      return k;
    }

    static binden(karte) {
      const p = PebsLeiste.stand(karte), w = karte.shadowRoot;
      if (p.gebunden || !w || typeof w.addEventListener !== "function") return;
      p.gebunden = true;
      w.addEventListener("click", (ev) => {
        const el = (ev.composedPath?.() || []).find((x) => x?.dataset?.pl);
        if (!el || !p.knoten?.contains(el)) return;
        ev.stopPropagation();
        const a = el.dataset.pl;
        if (a === "hilfe") PebsLeiste.oeffnen(karte, "hilfe", !p.hilfe);
        else if (a === "einst") PebsLeiste.oeffnen(karte, "einst", !p.einst);
        else if (a === "hilfe-zu" || a === "einst-zu") {
          PebsLeiste.oeffnen(karte, a.startsWith("hilfe") ? "hilfe" : "einst", false);
          // unten geschlossen: die Zeile mit den Zeichen wieder ins Bild holen (nur so weit wie nötig)
          if (el.dataset.unten) {
            const z = p.knoten.querySelector("#pl-leiste");
            if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) PebsPosition.zeigen(z);
          }
        }
      }, true);
    }

    static leiste(karte) {
      const p = PebsLeiste.stand(karte), o = p.opt, ziel = p.knoten.querySelector("#pl-leiste");
      const mitHilfe = typeof o.hilfe === "function", mitEinst = typeof o.einst === "function" || PebsLeiste.mzDa(p);
      if (!mitEinst && p.einst) p.einst = false;
      const html = !mitHilfe && !mitEinst ? "" : `<div class="pl-leiste">${mitHilfe ? `<button type="button" class="pl-knopf pl-k-hilfe${p.hilfe ? " an" : ""}" data-pl="hilfe" aria-expanded="${p.hilfe}" aria-label="Erklärungen" title="Erklärungen zu dem, was gerade offen ist"><ha-icon icon="mdi:help-circle-outline"></ha-icon></button>` : ""}${mitEinst ? `<button type="button" class="pl-knopf pl-k-einst${p.einst ? " an" : ""}" data-pl="einst" aria-expanded="${p.einst}" aria-label="Einstellungen" title="Einstellungen${o.geaendert ? " – nicht gespeicherte Änderungen" : ""}"><ha-icon icon="mdi:cog-outline"></ha-icon>${o.geaendert ? `<span class="pl-punkt">•</span>` : ""}</button>` : ""}</div>`;
      if (p.leisteHtml !== html) { ziel.innerHTML = html; p.leisteHtml = html; }
    }

    static zeichnen(karte, opt = {}) {
      const w = karte.shadowRoot;
      if (!w || typeof document === "undefined" || typeof w.insertBefore !== "function") return; // Tests ohne echtes DOM: ohne Zeile
      const p = PebsLeiste.stand(karte);
      p.opt = opt;
      const k = PebsLeiste.bauen(karte);
      PebsLeiste.binden(karte);
      if (w.firstChild !== k) w.insertBefore(k, w.firstChild);
      // Versionsnummer der Karte rechts in der Kopfzeile beider Bereiche (opt.version), statt unten in den Erklärungen
      k.querySelectorAll(".pl-version").forEach((v) => { const nr = opt.version || karte.pebsVersion; const s = nr ? `Version ${nr}` : ""; if (v.textContent !== s) v.textContent = s; });
      PebsLeiste.leiste(karte);
      const teil = (titel, html) => (html ? `<div class="pl-teil"><div class="pl-titel">${titel}</div>${html}</div>` : "");
      const hilfe = k.querySelector("#pl-hilfe"), einst = k.querySelector("#pl-einst");
      // zuerst die Einstellungen: Ihre Erklärung („Zu den Einstellungen“) kann dabei erst entstehen
      einst.hidden = !p.einst;
      const eigen = p.einst && typeof opt.einst === "function" ? opt.einst() || "" : "";
      const ziel = k.querySelector("#pl-einst-inhalt");
      // schonen: Bereich nur bei Änderung neu setzen und nie, während darin getippt wird (Karten, die nur Teile neu zeichnen)
      const aktiv = w.activeElement, tippt = opt.schonen && aktiv && ziel.contains(aktiv) && /^(INPUT|TEXTAREA|SELECT)$/.test(aktiv.tagName);
      if (!(opt.schonen && (tippt || p.einstHtml === eigen))) { ziel.innerHTML = eigen; p.einstHtml = eigen; }
      ziel.hidden = !eigen;
      const hilfeAuf = p.hilfe && typeof opt.hilfe === "function";
      hilfe.hidden = !hilfeAuf;
      const hilfeHtml = hilfeAuf
        ? (p.einst && opt.einstHilfe ? teil("Zu den Einstellungen", typeof opt.einstHilfe === "function" ? opt.einstHilfe() : opt.einstHilfe) : "")
          + (opt.hilfe() || []).filter(Boolean).map(([t, h]) => teil(t, h)).join("")
        : "";
      // schonen: Aufgeklapptes bleibt offen, solange sich der Text nicht ändert
      if (!(opt.schonen && p.hilfeHtml === hilfeHtml)) { k.querySelector("#pl-hilfe-inhalt").innerHTML = hilfeHtml; p.hilfeHtml = hilfeHtml; }
    }

    static stil() {
      const grund = "var(--card-background-color, var(--ha-card-background, #fff))";
      return `
        #pl { display: block; color: var(--primary-text-color); font-size: 14px; }
        .pl-leiste { display: flex; justify-content: flex-end; align-items: center; gap: 2px; min-height: 32px; padding: 0 8px; }
        .pl-knopf { position: relative; flex: none; display: flex; align-items: center; justify-content: center; width: 40px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--secondary-text-color); cursor: pointer; --mdc-icon-size: 20px; }
        .pl-knopf:hover, .pl-knopf:focus-visible { color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 10%, transparent); outline: none; }
        .pl-knopf.pl-k-einst.an { color: #1976d2; } .pl-knopf.pl-k-hilfe.an { color: var(--success-color, #43a047); }
        .pl-punkt { position: absolute; top: -2px; right: 4px; font-size: 20px; line-height: 1; color: var(--accent-color, #ff9800); }
        .pl { --pl-farbe: #1976d2; --pl-grund: color-mix(in srgb, var(--primary-text-color) 7%, ${grund}); --pl-kopf: color-mix(in srgb, var(--primary-text-color) 28%, ${grund});
          margin: 0 8px 8px; border: 2px solid var(--pl-farbe); border-radius: 12px; overflow: hidden; background: var(--pl-grund); color: var(--primary-text-color); }
        .pl[hidden], .pl-inhalt[hidden] { display: none; }
        .pl-hilfe { --pl-farbe: var(--success-color, #43a047); --pl-grund: color-mix(in srgb, var(--success-color, #43a047) 9%, ${grund}); --pl-kopf: color-mix(in srgb, var(--success-color, #43a047) 46%, ${grund}); }
        .pl-zu { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; margin: 0; padding: 2px 12px; border: 0; border-radius: 0; background: var(--pl-farbe); font: inherit; font-size: 13px; font-weight: 600; color: #fff; cursor: pointer; text-align: left; --mdc-icon-size: 16px; }
        .pl-zu span { flex: 1; min-width: 0; } .pl-zu .pl-version { flex: none; font-style: normal; font-weight: 400; font-size: 12px; opacity: .9; } .pl-zu b { flex: none; font-size: 13px; padding: 0 6px; }
        .pl-zu.unten { justify-content: center; font-weight: 500; } .pl-zu.unten b { padding: 0 6px 0 0; }
        .pl-inhalt { padding: 6px 12px 8px; } .pl-mz:empty { display: none; } .pl-inhalt:not([hidden]) + .pl-mz { border-top: 1px solid var(--divider-color); }
        .pl-titel { margin: 10px -12px 4px; padding: 6px 12px; background: var(--pl-kopf); font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--primary-text-color); }
        .pl-hilfe .pl-inhalt { padding-top: 0; } .pl-hilfe .pl-teil:first-child > .pl-titel { margin-top: 0; }
        .pl-einst #pl-einst-inhalt h3, .pl-einst #pl-einst-inhalt h4 { margin: 14px -12px 8px; padding: 6px 12px; background: var(--pl-kopf); font-size: 13.5px; font-weight: 700; display: flex; align-items: center; gap: 6px; }
        .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: -6px; }
        /* Einstellungen, die die Karte bisher als eigenen Kasten (.einst) in sich zeigte: ohne dessen Rahmen */
        #pl .pl-einst .einst { border: 0; border-radius: 0; padding: 0; margin: 0; background: none; }
        /* Einstellungen, die die Karte bisher als Fenster (.dialog) zeigte: hier ohne Kasten, Schatten und feste Breite */
        #pl .pl-einst .dialog { position: static; width: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; overflow: visible; transform: none; animation: none; }
        /* … oder als Kasten in der Kopfzeile (.panel.settings mit eigener Überschrift .p-title) */
        #pl .pl-einst .panel { max-width: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; }
        #pl .pl-einst .panel > .p-title:first-child { display: none; }
        /* Erklärungen als Zeilen – gleich, wie die Karte ihre zugeklappten Erklärungen baut (details.pebs-hilfe, .hilfe, .erkl …) */
        #pl .pl-hilfe details { margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; }
        #pl .pl-hilfe details + details { border-top: 1px solid color-mix(in srgb, var(--pl-farbe) 18%, transparent); }
        #pl .pl-hilfe details > summary { display: flex; align-items: center; gap: 6px; margin: 0; padding: 8px 0; font-size: 14px; font-weight: 400; color: var(--primary-text-color); cursor: pointer; list-style: none; }
        #pl .pl-hilfe details > summary::-webkit-details-marker { display: none; }
        #pl .pl-hilfe details > summary ha-icon { --mdc-icon-size: 18px; flex: none; color: var(--secondary-text-color); transform: none; }
        #pl .pl-hilfe details > summary .pebs-hilfe-pfeil, #pl .pl-hilfe details > summary .pfeil, #pl .pl-hilfe details > summary ha-icon[icon^="mdi:chevron"] { display: none; }
        #pl .pl-hilfe details > :not(summary) { font-size: 13.5px; line-height: 1.45; color: var(--primary-text-color); }
        #pl .pl-hilfe details ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
        #pl .pl-hilfe details p { margin: 6px 0 0; }
        /* Aufklappbare Zeilen hinterlegt: zugeklappt grau, aufgeklappt oben und unten in der Farbe des Bereichs (hellgrün bzw. hellblau) */
        .pl { --pl-zeile: color-mix(in srgb, var(--primary-text-color) 9%, var(--pl-grund)); --pl-zeile-offen: color-mix(in srgb, var(--pl-farbe) 26%, var(--pl-grund)); }
        #pl .pl details > summary { background-color: var(--pl-zeile); }
        #pl .pl details[open] > summary, #pl .pl details[open]::after { background-color: var(--pl-zeile-offen); }
        #pl .pl details[open]::after { border-top: 0; color: var(--primary-text-color); }
        #pl .pl-hilfe details > summary { margin: 0 -12px; padding: 4px 42px 4px 12px; min-height: 0; }
        #pl .pl-hilfe details > summary::after { right: 12px; }
        #pl .pl-hilfe details[open]::after { margin: 10px -12px 0; padding: 2px 42px 2px 12px; background-position: right 12px center; }
        #pl .pl-einst details[open]::after { padding-top: 2px; padding-bottom: 2px; }
        /* Keine feinen Trennlinien zwischen den Abschnitten der Einstellungen: Die Überschriften-Balken trennen schon */
        #pl .pl-einst #pl-einst-inhalt section { border-top: 0; border-bottom: 0; margin: 0; padding: 0; }
        /* Kein Leerraum vor den Überschriften-Balken: oben direkt unter der Kopfzeile, dazwischen nur 6 px Luft zum Inhalt davor */
        #pl .pl-einst .pl-inhalt { padding-top: 0; }
        #pl .pl-einst #pl-einst-inhalt h3, #pl .pl-einst #pl-einst-inhalt h4 { margin-top: 6px; }
        #pl .pl-einst #pl-einst-inhalt > :first-child > h3:first-child, #pl .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, #pl .pl-einst #pl-einst-inhalt > h3:first-child, #pl .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: 0; }
        #pl .pl-einst #pl-einst-inhalt section > :last-child { margin-bottom: 0; }
        #pl .pl-einst #pl-einst-inhalt hr { display: none; }
        #pl .pl-hilfe details > :not(summary) { margin-top: 8px; }
        @media print { #pl { display: none; } }
      `;
    }
  }
  // ------------------------------------------------------------------ Ende „Fragezeichen und Zahnrad“

  class LaborwerteKarte extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      PebsPosition.anbinden(this.shadowRoot); // Angetipptes bleibt beim Neuzeichnen an seiner Stelle
      PebsKlappen.anbinden(this.shadowRoot); // Doppelpfeil und „Zuklappen“ an jeder aufklappbaren Zeile
      PebsEinblenden.fuer(this).aktionen = (el) => /^zumBefund\b/.test(el.dataset.aktion || "");
      PebsEinblenden.fuer(this).orte = ".knoepfe, .klein, li, p";
      this._mk = new PebsMarkieren(this.shadowRoot, { tips: ".tip" });
      PebsLeeren.anbinden(this.shadowRoot); // ✕ zum Leeren in allen Eingabe- und Suchfeldern
      PebsAz.anbinden(this.shadowRoot); // Auswahllisten von A bis Z
      PebsAktualisieren.anbinden(this.shadowRoot); // animierter Aktualisieren-Knopf
      this._person = null; // gewählter Reiter (Name bzw. OHNE)
      this._ansicht = "werte"; // werte | befunde
      this._suche = "";
      this._nurAuff = false; // nur Werte außerhalb des Referenzbereichs
      this._offen = new Set(); // aufgeklappt: w:<Schlüssel>, b:<Befund>
      this._form = null; // { art: umbenennen | zusammen, key, werte }
      this._einst = false;
      this._markiert = "";
      this.shadowRoot.addEventListener("click", (e) => this._klick(e));
      this.shadowRoot.addEventListener("change", (e) => this._aenderung(e));
      this.shadowRoot.addEventListener("input", (e) => this._eingabe(e));
      this.shadowRoot.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && e.target.matches?.("input[data-enter]")) {
          e.preventDefault();
          this.shadowRoot.querySelector(`[data-aktion="${CSS.escape(e.target.dataset.enter)}"]`)?.click();
        }
      });
    }

    // Rückmeldung beim Speichern (Knopf blinkt, dann ✓ oder ✗)
    get _sp() {
      if (!this.__sp) this.__sp = new PebsSpeichern(this.shadowRoot);
      return this.__sp;
    }

    setConfig(c) {
      this._c = { titel: "Laborwerte", ...(c || {}) };
      this._darstellen();
    }

    static getStubConfig() {
      return {};
    }

    getCardSize() {
      return 10;
    }

    getGridOptions() {
      return { columns: "full", rows: "auto", min_columns: 6 };
    }

    // ab 1.6.0: Ansicht für die Fragen an Claude (Baustein „Weitergeben“ schickt sie als Reiter mit) und die orange Zahl
    // je Eintrag – Schlüssel wie bei PebsWeitergeben.knoepfe; ältere Fragen ohne Reiter zählen bei „Werte“
    pebsReiter() {
      return this._ansicht;
    }

    _czReiter() {
      return PebsWeitergeben.claudeJeReiter(this, HERKUNFT, ["werte", "befunde", "tests"], "werte");
    }

    _cz(...ids) {
      return PebsWeitergeben.claudeZahl(this, PebsWeitergeben.claudeAnzahl(this, HERKUNFT, ...ids));
    }

    set hass(h) {
      const erst = !this._hass;
      this._hass = h;
      if (PebsWeitergeben.claudeNeu(this, h) && !erst && this._d) this._darstellen();
      const dunkel = !!h?.themes?.darkMode;
      if (dunkel !== this._dunkel) {
        this._dunkel = dunkel;
        if (!erst && this._d) this._darstellen();
      }
      if (erst) {
        this._laden();
        this._abonnieren();
      } else if (!this._abo) {
        const s = h.states?.["sensor.pebs_laborwerte"]?.last_updated;
        if (s && s !== this._sensorStand) {
          this._sensorStand = s;
          this._neu();
        }
      }
    }

    connectedCallback() {
      // Sprung aus einer anderen peBs-Karte (Assistent: Chip am Laborbefund): ?pebs_labor=<Befund>
      if (!this._ortHoerer) this._ortHoerer = () => setTimeout(() => this._sprungLesen(), 0);
      window.addEventListener("location-changed", this._ortHoerer);
      window.addEventListener("popstate", this._ortHoerer);
      this._sprungLesen();
      if (this._hass && !this._abo) this._abonnieren();
    }

    disconnectedCallback() {
      if (this._ortHoerer) {
        window.removeEventListener("location-changed", this._ortHoerer);
        window.removeEventListener("popstate", this._ortHoerer);
      }
      if (this._abo) {
        this._abo.then((weg) => weg && weg()).catch(() => {});
        this._abo = null;
      }
    }

    _abonnieren() {
      if (this._abo || !this._hass?.connection?.subscribeMessage || !this.isConnected) return;
      this._abo = this._hass.connection.subscribeMessage(() => this._neu(), { type: `${DOMAIN}/abonnieren` });
      this._abo.catch(() => { this._abo = null; });
    }

    _neu() {
      clearTimeout(this._neuTimer);
      this._neuTimer = setTimeout(() => this._laden(true), 800);
    }

    async _dienst(dienst, daten = {}) {
      const r = await this._hass.callWS({ type: "call_service", domain: DOMAIN, service: dienst, service_data: daten, return_response: true });
      return r && r.response;
    }

    // hintergrund: neue Daten von Home Assistant, nicht vom Antippen – dann Markierung nicht zerstören
    async _laden(hintergrund = false) {
      if (!this._hass) return;
      if (!this._hass.services?.[DOMAIN]?.daten) {
        this._fehler = "Die Integration „peBs Laborwerte“ ist nicht eingerichtet (Einstellungen › Geräte & Dienste).";
        this._darstellen();
        return;
      }
      if (this._hass.user && !this._hass.user.is_admin) {
        this._fehler = "Laborwerte sind Gesundheitsdaten – nur Administratoren sehen sie.";
        this._darstellen();
        return;
      }
      try {
        this._d = await this._dienst("daten");
        this._fehler = null;
      } catch (e) {
        this._fehler = `Daten nicht lesbar: ${e.message || e}`;
      }
      if (!hintergrund) this._sprungLesen(false);
      if (hintergrund && this._beschaeftigt()) {
        this._nachholen(true);
        return;
      }
      this._darstellen();
    }

    _nachholen(start = false) {
      if (start) this._wartet = true;
      clearTimeout(this._nachholTimer);
      if (!this._wartet) return;
      if (this._beschaeftigt()) {
        this._nachholTimer = setTimeout(() => this._nachholen(), 2000);
        return;
      }
      this._wartet = false;
      this._darstellen();
    }

    _auswahl() {
      const s = this.shadowRoot.getSelection ? this.shadowRoot.getSelection() : document.getSelection();
      if (!s || s.type !== "Range" || !String(s).trim()) return null;
      const n = s.anchorNode;
      return !n || this.shadowRoot.contains(n) || n === this ? s : null;
    }

    _beschaeftigt() {
      return !!(this._auswahl() || this._mk.belegt() || this._form);
    }

    _meldung(text, fehler = false) {
      const el = this.shadowRoot.querySelector(".meldung");
      if (!el) return;
      el.textContent = text;
      el.style.display = text ? "block" : "none";
      el.style.color = fehler ? "var(--error-color, #db4437)" : "";
      clearTimeout(this._meldungTimer);
      if (text) this._meldungTimer = setTimeout(() => { el.style.display = "none"; }, fehler ? 9000 : 5000);
    }

    // ------------------------------------------------------------------ Personen (Reiter)
    _reiter() {
      return (this._d?.personen || []).map((p) => ({ ...p, key: p.name === "" ? OHNE : p.name }));
    }

    _speicherLesen() {
      try { return localStorage.getItem(SPEICHER) || ""; } catch (_e) { return ""; }
    }

    _speicherSchreiben(wert) {
      try { localStorage.setItem(SPEICHER, wert); } catch (_e) { /* ohne Speicher im Browser */ }
    }

    // Wer ist gewählt? Konfiguration › zuletzt gewählt › die angemeldete Person › die erste mit Werten
    _aktuell() {
      const reiter = this._reiter();
      if (!reiter.length) return null;
      const gibt = (k) => k && reiter.some((r) => r.key === k);
      if (gibt(this._person)) return this._person;
      const benutzer = norm(this._hass?.user?.name || "").split(/\s+/)[0];
      const kandidaten = [this._c?.person, this._speicherLesen(),
        reiter.find((r) => benutzer && norm(r.name).split(/\s+/)[0] === benutzer)?.key,
        reiter.find((r) => r.werte)?.key, reiter[0].key];
      this._person = kandidaten.find((k) => gibt(k)) || reiter[0].key;
      return this._person;
    }

    // ------------------------------------------------------------------ Sprung aus anderen Karten
    _sprungLesen(zeichnen = true) {
      const q = new URLSearchParams(location.search);
      const befund = (q.get(PARAM) || "").trim().slice(0, 60);
      const person = (q.get(PARAM_PERSON) || "").trim().slice(0, 60);
      const schluessel = befund || person ? location.pathname + location.search : "";
      if (!schluessel || schluessel === this._sprungZuletzt || !this._d) return;
      this._sprungZuletzt = schluessel;
      if (befund) {
        const b = (this._d.befunde || []).find((x) => x.id === befund || x.dok === befund);
        if (b) {
          this._befundZeigen(b, true);
        } else {
          this._meldungSpaeter = "Diesen Laborbefund gibt es hier noch nicht – Claude liest ihn bei der nächsten Auswertung im peBs Assistenten.";
        }
      } else if (person && this._reiter().some((r) => r.key === person)) {
        this._person = person;
        this._ansicht = "werte";
      }
      if (zeichnen) this._darstellen();
    }

    // oben: Sprung aus einer anderen Karte – dann an den oberen Rand, sonst nur so weit, dass der Anfang zu sehen ist
    _befundZeigen(b, oben = false) {
      this._person = b.person === "" ? OHNE : b.person;
      this._ansicht = "befunde";
      this._suche = "";
      this._offen.add(`b:${b.id}`);
      this._markiert = `b:${b.id}`;
      this._scrollZu = `b:${b.id}`;
      this._scrollOben = oben;
    }

    // ------------------------------------------------------------------ Darstellen
    // ab 1.8.0: Die Einstellungen stehen im blauen Bereich hinter dem Zahnrad über der Karte (Baustein PebsLeiste) –
    // this._einst liest und setzt, ob er offen ist.
    get _einst() { return PebsLeiste.offen(this, "einst"); }
    set _einst(auf) { PebsLeiste.oeffnen(this, "einst", !!auf, false); }
    pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }
    get pebsVersion() { return VERSION; } // steht rechts in der Kopfzeile des grünen und des blauen Bereichs

    _darstellen() {
      if (this._mk.halten(() => this._darstellen())) return;
      const root = this.shadowRoot;
      if (!this._c) return;
      if (this._fehler && !this._d) {
        root.innerHTML = `<style>${STIL}</style><ha-card><div class="lade fehlertext">${esc(this._fehler)}</div></ha-card>`;
        return;
      }
      if (!this._d) {
        root.innerHTML = `<style>${STIL}</style><ha-card><div class="lade">Laborwerte werden geladen …</div></ha-card>`;
        return;
      }
      // Fokus und Schreibmarke eines Felds über das Neuzeichnen retten
      const aktiv = root.activeElement;
      const ds = aktiv?.dataset || {};
      const sel = ds.f ? `[data-f="${CSS.escape(ds.f)}"]` : ds.suche !== undefined ? "[data-suche]" : "";
      const fokus = sel ? { sel, a: aktiv.selectionStart, b: aktiv.selectionEnd } : null;
      let inhalt = "";
      try {
        this._plTeile = []; /* ab 1.8.0: Erklärungen sammeln, sie stehen hinter dem Fragezeichen */ inhalt = this._inhaltHtml();
      } catch (e) {
        inhalt = `<div class="fehlertext">Darstellung fehlgeschlagen: ${esc(e.message)}</div>`;
      }
      const st = this._d.stand || {};
      const aktuell = this._aktuell();
      const reiter = this._reiter();
      PebsFeld.einsetzen(root, `<style>${STIL}</style><ha-card class="${this._dunkel ? "dunkel" : ""}">
        <div class="kopf"><ha-icon icon="mdi:test-tube"></ha-icon><div class="t">${esc(this._c.titel)}
          <div class="stand">${st.zeit ? pebsStand(st.zeit) : "noch nicht gelesen"}${st.laeuft ? " · wird gelesen …" : ""}</div></div>
          <button class="rund" data-aktion="aktualisieren" data-pebs-ak="${st.laeuft ? "laeuft" : ""}" title="Laborbefunde jetzt beim peBs Assistenten neu lesen" aria-label="Aktualisieren"><ha-icon icon="mdi:refresh"></ha-icon></button>
        </div>
        ${reiter.length ? `<div class="tabs" role="tablist">${reiter.map((r) => {
          const ohne = r.key === OHNE;
          const zahl = ohne ? r.befunde : r.werte;
          return `<button role="tab" aria-selected="${aktuell === r.key}" class="${aktuell === r.key ? "an" : ""}" data-aktion="person|${esc(r.key)}"><ha-icon icon="${ohne ? "mdi:account-question-outline" : "mdi:account-outline"}"></ha-icon>${esc(personName(r.key))}${zahl ? `<span class="zahl ${ohne ? "offen" : ""}" title="${ohne ? "Befunde ohne Person" : "Werte"}">${zahl}</span>` : ""}</button>`;
        }).join("")}</div>` : ""}
        <div class="meldung" style="display:none"></div>
        <div class="inhalt">${inhalt}</div>
        <div class="tip"></div>
      </ha-card>`, fokus?.sel);
      // ab 1.8.0: Fragezeichen (Erklärungen) und Zahnrad (Einstellungen) über der Karte
      const plHilfe = this._plTeile || [];
      this._plTeile = null;
      PebsEinblenden.fuer(this).zeichnen(); // Aufgeklapptes an Ort und Stelle, vor dem Anbinden der Klicks
      PebsLeiste.zeichnen(this, {
        hilfe: () => [[`Zur Ansicht „${{ werte: "Werte", befunde: "Befunde", tests: "Tests" }[this._ansicht] || "Werte"}“`, plHilfe.filter(([k]) => k !== "allgemein").map((x) => x[1]).join("")], ["Allgemein", this._hilfeAllgemein()]],
        einst: () => { this._plTeile = []; try { const html = this._einstHtml(); this._plEinstHilfe = this._plTeile.map((x) => x[1]).join(""); return html; } finally { this._plTeile = null; } },
        einstHilfe: () => this._plEinstHilfe || "",
        neu: () => this._darstellen(),
      });
      if (fokus) {
        const el = root.querySelector(fokus.sel);
        if (el) {
          PebsFeld.setzen(root, el, fokus.a, fokus.b);
        }
      }
      if (this._meldungSpaeter) {
        this._meldung(this._meldungSpaeter);
        this._meldungSpaeter = "";
      }
      if (this._scrollZu) {
        requestAnimationFrame(() => {
          const ziel = root.querySelector(`[data-anker="${CSS.escape(this._scrollZu)}"]`);
          const oben = !!this._scrollOben;
          this._scrollZu = "";
          this._scrollOben = false;
          PebsPosition.zeigen(ziel, { oben });
        });
      }
    }

    _inhaltHtml() {
      const d = this._d;
      const teile = [];
      teile.push(this._hinweiseHtml());
      const p = this._aktuell();
      if (p === null) {
        teile.push(`<div class="leer">Noch keine Laborwerte.<br>Lade einen Laborbefund im peBs Assistenten hoch (Foto, Scan oder PDF) – Claude liest bei der nächsten Auswertung jeden Wert.${d.nachholen_moeglich ? " Ältere Befunde holt das Zahnrad nach." : ""}</div>`);
        teile.push(this._hilfeWerte());
        return teile.join("");
      }
      const reiter = this._reiter().find((r) => r.key === p) || {};
      const ohne = p === OHNE;
      const werte = d.werte?.[vonDaten(p)] || [];
      const zeilen = [];
      if (this._ansicht === "tests" && (ohne || !d.tests?.[p])) this._ansicht = ohne ? "befunde" : "werte";
      if (!ohne || werte.length) {
        zeilen.push(`<div class="uebersicht">${werte.length ? `<span><b>${werte.length}</b> Werte</span>` : ""}${reiter.ausserhalb ? `<span><b>${reiter.ausserhalb}</b> außerhalb des Referenzbereichs</span>` : ""}${reiter.letzter ? `<span>letzter Wert vom <b>${esc(datum(reiter.letzter))}</b></span>` : ""}${reiter.befunde ? `<span>${anzahl(reiter.befunde, "Befund", "Befunde")}</span>` : ""}</div>`);
      }
      zeilen.push(`<div class="leiste"><div class="chips">
          <button class="${this._ansicht === "werte" ? "an" : ""}" data-aktion="ansicht|werte"><ha-icon icon="mdi:table"></ha-icon>Werte${PebsWeitergeben.claudeZahl(this, this._czReiter().werte)}</button>
          <button class="${this._ansicht === "befunde" ? "an" : ""}" data-aktion="ansicht|befunde"><ha-icon icon="mdi:file-document-multiple-outline"></ha-icon>Befunde${PebsWeitergeben.claudeZahl(this, this._czReiter().befunde)}</button>
          ${ohne || !d.tests?.[p] ? "" : `<button class="${this._ansicht === "tests" ? "an" : ""}" data-aktion="ansicht|tests"><ha-icon icon="mdi:clipboard-text-search-outline"></ha-icon>Testvorschläge${PebsWeitergeben.claudeZahl(this, this._czReiter().tests)}</button>`}
          ${this._ansicht === "werte" ? `<button class="${this._nurAuff ? "an" : ""}" data-aktion="nurAuff" title="Nur Werte außerhalb des Referenzbereichs"><ha-icon icon="mdi:alert-circle-outline"></ha-icon>Auffällige</button>` : ""}
        </div>
        ${this._ansicht === "tests" ? "" : `<div class="suche"><input type="search" data-suche placeholder="${this._ansicht === "werte" ? "Wert suchen …" : "Befund suchen …"}" value="${esc(this._suche)}" aria-label="Suchen"></div>`}</div>`);
      if (this._ansicht === "befunde") zeilen.push(this._befundeHtml(p));
      else if (this._ansicht === "tests") zeilen.push(this._testsHtml(p));
      else zeilen.push(this._werteHtml(p, werte));
      teile.push(zeilen.join(""));
      teile.push(this._hilfeAllgemein());
      return teile.join("");
    }

    _hinweiseHtml() {
      const d = this._d;
      const h = [];
      const q = d.stand?.quellen || {};
      if (!d.assistent) {
        h.push(`<div class="hinweis offen"><ha-icon icon="mdi:alert-outline"></ha-icon><div><div class="t">peBs Assistent ab 1.74.0 nötig</div>Die Laborbefunde liest Claude über den peBs Assistenten. Bitte den Assistenten im Marketplace aktualisieren${q.assistent?.alt ? " – die eingerichtete Fassung kennt Laborbefunde noch nicht" : ""}.</div></div>`);
      }
      // Befunde, die Claude noch liest (nachgeholt oder „neu lesen“) – sonst sieht die Tabelle leer bzw. unvollständig aus
      const wartend = Object.values(d.lesen || {}).filter((x) => ["geplant", "faellig", "laeuft"].includes(x.status)).length;
      if (wartend) {
        const lauf = q.lesen?.naechster_lauf && Date.parse(q.lesen.naechster_lauf) > Date.now() ? ` (${zeit(q.lesen.naechster_lauf)})` : "";
        const rest = d.nachholen?.rest ? ` Danach folgen ${d.nachholen.rest === 1 ? "ein weiterer" : `${d.nachholen.rest} weitere`} von selbst.` : "";
        h.push(`<div class="hinweis"><ha-icon icon="mdi:robot-outline"></ha-icon><div><div class="t">${anzahl(wartend, "Laborbefund wartet", "Laborbefunde warten")} auf Claude</div><div class="klein">Claude liest ${wartend === 1 ? "ihn" : "sie"} beim nächsten Lauf${esc(lauf)} – die Werte erscheinen dann von selbst.${rest}</div></div></div>`);
      }
      if (d.offen && this._aktuell() !== OHNE) {
        h.push(`<div class="hinweis offen"><ha-icon icon="mdi:account-question-outline"></ha-icon><div><div class="t">${d.offen === 1 ? "Ein Laborbefund" : `${d.offen} Laborbefunde`} ohne Person</div><div class="klein">Claude konnte nicht erkennen, für wen ${d.offen === 1 ? "er ist" : "sie sind"}.</div>
          <div class="knoepfe"><button class="k haupt" data-aktion="entscheiden"><ha-icon icon="mdi:scale-balance"></ha-icon>Im Assistenten zuordnen</button><button class="k" data-aktion="person|${OHNE}"><ha-icon icon="mdi:account-question-outline"></ha-icon>Hier zuordnen</button></div></div></div>`);
      }
      return h.join("");
    }

    _gruppe(key) {
      return (this._d.gruppen || []).find((g) => g.key === key) || { key, name: key, icon: "mdi:test-tube" };
    }

    _werteHtml(p, werte) {
      const teile = [this._hilfeWerte()];
      const suche = this._suche.trim();
      const liste = werte.filter((e) => (!this._nurAuff || e.markierung)
        && (!suche || passt([e.name, ...(e.namen || []), e.key, this._gruppe(e.gruppe).name].join(" "), suche)));
      if (!werte.length) {
        teile.push(`<div class="leer">${p === OHNE ? "Alle Werte sind einer Person zugeordnet." : `Für ${esc(personName(p))} gibt es noch keine Laborwerte.`}</div>`);
        return teile.join("");
      }
      if (!liste.length) {
        teile.push(`<div class="leer">${this._nurAuff && !suche ? "Kein Wert außerhalb des Referenzbereichs." : "Nichts gefunden."}</div>`);
        return teile.join("");
      }
      let gruppe = null;
      let gruppenInhalt = [];
      const gruppen = [];
      for (const e of liste) {
        if (e.gruppe !== gruppe) {
          if (gruppe !== null) gruppen.push([gruppe, gruppenInhalt]);
          gruppe = e.gruppe;
          gruppenInhalt = [];
        }
        gruppenInhalt.push(e);
      }
      gruppen.push([gruppe, gruppenInhalt]);
      for (const [g, eintraege] of gruppen) {
        const gr = this._gruppe(g);
        const auff = eintraege.filter((e) => e.markierung).length;
        teile.push(`<h4 class="gruppe" data-anker="g:${esc(g)}"><ha-icon icon="${esc(gr.icon)}"></ha-icon>${esc(gr.name)}<span class="r">${anzahl(eintraege.length, "Wert", "Werte")}${auff ? ` · ${auff} auffällig` : ""}</span></h4>`);
        teile.push(`<div class="liste">${eintraege.map((e) => this._wertHtml(e, p)).join("")}</div>`);
      }
      return teile.join("");
    }

    _markeHtml(m) {
      const t = MARKE[m];
      return t ? `<span class="pfeil" title="${esc(t[1])}" aria-label="${esc(t[1])}">${t[0]}</span>` : "";
    }

    _wertHtml(e, p) {
      const k = `w:${e.key}`;
      const offen = this._offen.has(k);
      const std = this._wissen(e)?.standard?.text;
      const unter = [e.referenz ? `Referenz des Labors ${esc(e.referenz)}` : "", esc(datum(e.datum)),
        e.frueher?.length ? anzahl(e.frueher.length, "früherer Wert", "frühere Werte") : ""].filter(Boolean).join(" · ");
      return `<div class="eintrag ${this._markiert === k ? "markiert" : ""}" data-anker="${esc(k)}">
        <div class="zeile klickbar" data-aktion="wert|${esc(e.key)}"${PebsKlappen.kopf(offen)} aria-expanded="${offen}">
          <div class="n">${esc(e.name)}${this._cz(`labor:wert:${vonDaten(p) || "ohne"}:${e.key}`)}</div>
          <div class="b ${esc(e.markierung)}">${esc(wertText(e))}${this._markeHtml(e.markierung)}</div>
          <div class="u std">${std ? `Standard: ${esc(std)}` : e.referenz ? "Standard: wie Referenz des Labors" : "Standard: keiner hinterlegt"}</div>
          ${e.ziel ? `<div class="u std">${this._zielHtml(e.ziel)}</div>` : ""}
          <div class="u">${unter}</div>
        </div>
        ${offen ? `<div class="det">${this._wertDetailHtml(e, p)}${PebsKlappen.fuss(`data-aktion="wert|${esc(e.key)}"`)}</div>` : ""}
      </div>`;
    }

    // Eigenes Ziel (ab 1.5.0): Text und Lage der neuesten Messung
    _zielHtml(z) {
      const l = ZIEL_LAGE[z.lage];
      return `<b>Eigenes Ziel: ${esc(zielText(z))}</b> ${l ? `<span class="marke ${l[2]}"><ha-icon icon="${l[1]}"></ha-icon>${l[0]}</span>` : z.passt ? "" : '<span class="marke">andere Einheit – nicht vergleichbar</span>'}`;
    }

    _befund(bid) {
      return (this._d.befunde || []).find((b) => b.id === bid);
    }

    _wertDetailHtml(e, p) {
      const d = this._d;
      const teile = [];
      const b = this._befund(e.befund) || {};
      const zeilen = [{ ...e, neu: true }, ...(e.frueher || [])];
      const w = this._wissen(e);
      teile.push(this._verlaufHtml(e, w));
      teile.push(this._wissenHtml(e, w));
      teile.push(`<table><thead><tr><th>Datum</th><th class="z">Wert</th><th>Referenz</th></tr></thead><tbody>${zeilen.map((x) => `<tr><td>${esc(datum(x.datum))}${x.labor ? `<div class="klein">${esc(x.labor)}</div>` : ""}</td><td class="z ${esc(x.markierung)}">${x.neu ? "<b>" : ""}${esc(wertText(x))}${x.neu ? "</b>" : ""}${this._markeHtml(x.markierung)}</td><td>${esc(x.referenz || "–")}</td></tr>`).join("")}</tbody></table>`);
      const info = [];
      if (e.markierung) info.push(e.markierung === "hoch" ? "Liegt über dem Referenzbereich des Labors." : "Liegt unter dem Referenzbereich des Labors.");
      if ((e.namen || []).length > 1) info.push(`Steht in den Befunden als: ${e.namen.map((n) => `„${esc(n)}“`).join(", ")}.`);
      info.push(`Neuester Wert aus dem Befund ${b.labor ? `von ${esc(b.labor)} ` : ""}vom ${esc(datum(b.datum || e.datum))}.`);
      teile.push(`<div class="klein" style="margin-top:6px">${info.join(" ")}</div>`);
      // Formulare
      if (e.ziel?.notiz) teile.push(`<div class="klein" style="margin-top:4px"><b>Notiz zum eigenen Ziel:</b> ${esc(e.ziel.notiz)}</div>`);
      if (this._form?.key === e.key && this._form.art === "ziel") {
        const f = this._form.werte;
        teile.push(`<div class="form"><h4><ha-icon icon="mdi:bullseye-arrow"></ha-icon>Eigenes Ziel für ${esc(p)}</h4>
          <div class="klein">Trag das Ziel ein, das du mit der Praxis vereinbart hast. Eine Grenze reicht, z. B. nur „Bis“. Es gilt nur für ${esc(p)}. ↑/↓ und „Auffällige“ richten sich weiter nach dem Labor.</div>
          <div class="feld"><label><span>Von${e.einheit ? ` (${esc(e.einheit)})` : ""}</span><input type="text" inputmode="decimal" data-f="von" maxlength="20" value="${esc(f.von)}" data-enter="zielSpeichern|${esc(e.key)}"></label>
          <label><span>Bis${e.einheit ? ` (${esc(e.einheit)})` : ""}</span><input type="text" inputmode="decimal" data-f="bis" maxlength="20" value="${esc(f.bis)}" data-enter="zielSpeichern|${esc(e.key)}"></label></div>
          <div class="feld"><label class="breit"><span>Notiz (freiwillig)</span><input type="text" data-f="notiz" maxlength="200" value="${esc(f.notiz)}" data-enter="zielSpeichern|${esc(e.key)}"></label></div>
          <div class="knoepfe"><button class="k haupt" data-aktion="zielSpeichern|${esc(e.key)}"><ha-icon icon="mdi:content-save-outline"></ha-icon>Speichern</button>${e.ziel ? `<button class="k rot" data-aktion="zielWeg|${esc(e.key)}"><ha-icon icon="mdi:delete-outline"></ha-icon>Ziel entfernen</button>` : ""}<button class="k" data-aktion="formZu">Abbrechen</button></div></div>`);
      } else if (this._form?.key === e.key && this._form.art === "umbenennen") {
        teile.push(`<div class="form"><h4><ha-icon icon="mdi:rename-outline"></ha-icon>Umbenennen</h4>
          <div class="klein">Der Name gilt für alle Personen. Claude schreibt künftige Befunde mit diesem Namen – sie landen trotzdem hier. Leer lassen = wieder der Name aus dem Befund.</div>
          <div class="feld"><label class="breit"><span>Name</span><input type="text" data-f="name" maxlength="80" value="${esc(this._form.werte.name)}" data-enter="umbenennenSpeichern|${esc(e.key)}"></label></div>
          <div class="knoepfe"><button class="k haupt" data-aktion="umbenennenSpeichern|${esc(e.key)}"><ha-icon icon="mdi:content-save-outline"></ha-icon>Speichern</button><button class="k" data-aktion="formZu">Abbrechen</button></div></div>`);
      } else if (this._form?.key === e.key && this._form.art === "zusammen") {
        const andere = this._alleWerte().filter((x) => x.key !== e.key);
        teile.push(`<div class="form"><h4><ha-icon icon="mdi:call-merge"></ha-icon>Mit einem anderen Wert zusammenführen</h4>
          <div class="klein">Ist „${esc(e.name)}“ derselbe Wert wie ein anderer (nur anders geschrieben)? Dann zählt künftig der neueste von beiden – für alle Personen und alle künftigen Befunde. Rückgängig im Zahnrad unter „Zusammengeführte Werte“.</div>
          <div class="feld"><label class="breit"><span>Gehört zu</span><select data-pebs-az data-f="nach"><option value="">– bitte wählen –</option>${andere.map((x) => `<option value="${esc(x.key)}" ${this._form.werte.nach === x.key ? "selected" : ""}>${esc(x.name)}${x.einheit ? ` (${esc(x.einheit)})` : ""}</option>`).join("")}</select></label></div>
          <div class="knoepfe"><button class="k haupt" data-aktion="zusammenSpeichern|${esc(e.key)}"><ha-icon icon="mdi:call-merge"></ha-icon>Zusammenführen</button><button class="k" data-aktion="formZu">Abbrechen</button></div></div>`);
      }
      const k = [];
      if (p !== OHNE) k.push(`<button class="k" data-aktion="form|ziel|${esc(e.key)}"><ha-icon icon="mdi:bullseye-arrow"></ha-icon>${e.ziel ? "Ziel ändern …" : "Eigenes Ziel …"}</button>`);
      if (b.dok && this._hass?.services?.pebs_assistent) k.push(`<button class="k" data-aktion="dokAnsehen|${esc(b.dok)}"><ha-icon icon="mdi:file-document-outline"></ha-icon>Befund ansehen</button>`);
      if (b.id) k.push(`<button class="k" data-aktion="zumBefund|${esc(b.id)}"><ha-icon icon="mdi:file-document-multiple-outline"></ha-icon>Alle Werte des Befunds</button>`);
      k.push(`<button class="k" data-aktion="form|umbenennen|${esc(e.key)}"><ha-icon icon="mdi:rename-outline"></ha-icon>Umbenennen …</button>`);
      k.push(`<button class="k" data-aktion="form|zusammen|${esc(e.key)}"><ha-icon icon="mdi:call-merge"></ha-icon>Zusammenführen …</button>`);
      if (b.id) k.push(`<button class="k rot" data-aktion="wertAus|${esc(b.id)}|${esc(e.wert_id)}" title="Nur diesen Wert dieses Befunds – z. B. wenn Claude ihn falsch gelesen hat. Der Wert davor gilt dann wieder."><ha-icon icon="mdi:eye-off-outline"></ha-icon>Diesen Wert ausblenden</button>`);
      teile.push(`<div class="knoepfe">${k.join("")}</div>`);
      const schluessel = `labor:wert:${vonDaten(p) || "ohne"}:${e.key}`;
      teile.push(PebsWeitergeben.knoepfe(this, {
        id: schluessel, titel: `${e.name}: ${wertText(e)} (${datum(e.datum)})${p !== OHNE ? ` – ${p}` : ""}`,
        text: PebsWeitergeben.text(
          e.referenz ? `Referenzbereich: ${e.referenz}` : "",
          w?.standard?.text ? `Standard (Erwachsene): ${w.standard.text}` : "",
          e.ziel ? `Eigenes Ziel: ${zielText(e.ziel)}${ZIEL_LAGE[e.ziel.lage] ? ` (${ZIEL_LAGE[e.ziel.lage][0]})` : ""}${e.ziel.notiz ? ` – ${e.ziel.notiz}` : ""}` : "",
          e.markierung ? (e.markierung === "hoch" ? "Über dem Referenzbereich" : "Unter dem Referenzbereich") : "",
          b.labor ? `Labor: ${b.labor}` : "",
          ...(e.frueher || []).slice(0, 8).map((x) => `Früher ${datum(x.datum)}: ${wertText(x)}${x.referenz ? ` (Referenz ${x.referenz})` : ""}`)),
        quelle: HERKUNFT, tags: ["Gesundheit"], fragen: true,
      }, { kompakt: true }));
      teile.push(PebsVerbund.html(this, { herkunft: DOMAIN, id: b.id || e.befund, schluessel: PebsWeitergeben.schluessel({ quelle: HERKUNFT, id: schluessel }), bezuege: this._bezuege(b) }));
      return teile.join("");
    }

    // ------------------------------------------------------------------ Standard, Einflüsse, Verlauf (ab 1.1.0)
    _wissen(e) {
      return this._d.wissen?.[`${e.key}|${e.einheit || ""}`] || null;
    }

    _quelleHtml(q) {
      return q?.url && /^https:\/\//.test(q.url) ? `<a href="${esc(q.url)}" target="_blank" rel="noopener noreferrer">${esc(q.name)}</a>` : "";
    }

    _wissenHtml(e, w) {
      if (!w) return "";
      const liste = (icon, titel, punkte) => (punkte?.length ? `<div><h5><ha-icon icon="${icon}"></ha-icon>${titel}</h5><ul>${punkte.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "");
      const heben = liste("mdi:arrow-up-bold-outline", "Was den Wert hebt", w.heben);
      const senken = liste("mdi:arrow-down-bold-outline", "Was den Wert senkt", w.senken);
      return `<div class="box wissen">
        <h5><ha-icon icon="mdi:information-outline"></ha-icon>${esc(w.was)}</h5>
        <div><b>Standard (Erwachsene):</b> ${esc(w.standard.text)}</div>
        ${w.zusatz ? `<div>${esc(w.zusatz)}</div>` : ""}
        ${w.achtung ? `<div class="fehlertext"><b>Achtung:</b> ${esc(w.achtung)}</div>` : ""}
        <div class="spalten">${liste("mdi:tune-variant", "Wird beeinflusst durch", w.einfluss)}${e.markierung === "hoch" ? senken + heben : heben + senken}</div>
        <div class="klein" style="margin-top:8px">Allgemeine Hinweise, keine Diagnose. Medikamente nie selbst ändern oder absetzen. Quelle Standard: ${this._quelleHtml(w.quelle)}</div>
      </div>`;
    }

    // Verlauf mit Zielbereich: eigenes Ziel (ab 1.5.0), sonst Referenz des neuesten Befunds, sonst der Standard. Nur Messungen in derselben Einheit.
    _verlaufHtml(e, w) {
      const tag = (iso) => Date.parse(`${iso}T12:00:00Z`);
      const punkte = [e, ...(e.frueher || [])]
        .filter((x) => typeof x.zahl === "number" && (x.einheit || "") === (e.einheit || "") && Number.isFinite(tag(x.datum)))
        .map((x) => ({ ...x, t: tag(x.datum) })).sort((a, b) => a.t - b.t);
      if (!punkte.length) return "";
      const labor = typeof e.unten === "number" || typeof e.oben === "number";
      const eigen = e.ziel?.passt ? e.ziel : null;
      const unten = (eigen ? eigen.von : labor ? e.unten : w?.standard?.unten) ?? null;
      const oben = (eigen ? eigen.bis : labor ? e.oben : w?.standard?.oben) ?? null;
      // Punkte: beim eigenen Ziel nach diesem gefärbt, sonst nach der Markierung des Labors
      const farbe = (q) => (!eigen ? q.markierung || "" : oben !== null && q.zahl > oben ? "hoch" : unten !== null && q.zahl < unten ? "niedrig" : "");
      const z = (n) => n.toLocaleString("de-DE", { maximumFractionDigits: 2 });
      const breite = Math.round(Math.min(860, Math.max(280, (this.getBoundingClientRect?.().width || 400) - 44)));
      const B = breite, H = 190, L = 12, R = 74, O = 22, U = 26;
      const alle = [...punkte.map((x) => x.zahl), ...[unten, oben].filter((x) => x !== null)];
      let min = Math.min(...alle), max = Math.max(...alle);
      const rand = (max - min || Math.abs(max) || 1) * 0.18;
      min = min >= 0 ? Math.max(0, min - rand) : min - rand;
      max += rand;
      const t0 = punkte[0].t, t1 = punkte[punkte.length - 1].t;
      const x = (t) => (t1 === t0 ? (L + B - R) / 2 : L + 18 + ((t - t0) / (t1 - t0)) * (B - R - L - 36));
      const y = (v) => O + (1 - (v - min) / (max - min)) * (H - O - U);
      const teile = [];
      if (unten !== null || oben !== null) {
        const yo = oben === null ? O : y(oben), yu = unten === null ? H - U : y(unten);
        teile.push(`<rect class="zone" x="${L}" y="${yo}" width="${B - R - L}" height="${Math.max(0, yu - yo)}"></rect>`);
        const nah = unten !== null && oben !== null && yu - yo < 13;
        for (const [v, name, yy, dy] of [[oben, "max", yo, nah ? -2 : 4], [unten, "min", yu, nah ? 10 : 4]]) {
          if (v !== null) teile.push(`<line class="grenze" x1="${L}" x2="${B - R}" y1="${yy}" y2="${yy}"></line><text x="${B - R + 5}" y="${yy + dy}">${name} ${esc(z(v))}</text>`);
        }
      }
      teile.push(`<line class="achse" x1="${L}" x2="${B - R}" y1="${H - U}" y2="${H - U}"></line>`);
      if (punkte.length > 1) teile.push(`<polyline class="linie" points="${punkte.map((p) => `${x(p.t).toFixed(1)},${y(p.zahl).toFixed(1)}`).join(" ")}"></polyline>`);
      let letztesDatum = -Infinity, letzterWert = -Infinity;
      const ende = x(t1);
      punkte.forEach((p, i) => {
        const px = x(p.t), py = y(p.zahl), letzter = i === punkte.length - 1;
        teile.push(`<circle class="punkt ${esc(farbe(p))}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5"></circle>`);
        if (letzter || (px - letzterWert > 44 && ende - px > 44)) {
          teile.push(`<text class="wert" text-anchor="middle" x="${px.toFixed(1)}" y="${(py - 10).toFixed(1)}">${esc(p.vergleich || "")}${esc(z(p.zahl))}</text>`);
          letzterWert = px;
        }
        if (letzter || (px - letztesDatum > 56 && ende - px > 56)) {
          teile.push(`<text text-anchor="middle" x="${px.toFixed(1)}" y="${H - 9}">${esc(p.datum.slice(5, 7))}/${esc(p.datum.slice(0, 4))}</text>`);
          letztesDatum = px;
        }
        teile.push(`<circle class="treffer" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="16"><title>${esc(datum(p.datum))}: ${esc(wertText(p))}${p.referenz ? ` (Referenz ${esc(p.referenz)})` : ""}</title></circle>`);
      });
      const zone = unten !== null || oben !== null
        ? `<span><i></i>${eigen ? "Eigenes Ziel" : labor ? "Zielbereich laut Labor" : "Zielbereich nach Standard"}: ${unten !== null && oben !== null ? `${z(unten)}–${z(oben)}` : oben !== null ? `höchstens ${z(oben)}` : `mindestens ${z(unten)}`} ${esc(e.einheit || "")}</span>`
        : `<span>Kein eindeutiger Zielbereich hinterlegt</span>`;
      return `<div class="verlauf"><svg viewBox="0 0 ${B} ${H}" width="${B}" height="${H}" role="img" aria-label="Verlauf ${esc(e.name)}: ${punkte.length} Messungen">${teile.join("")}</svg>
        <div class="legende">${zone}${punkte.length === 1 ? "<span>Erst eine Messung – der Verlauf wächst mit jedem Befund.</span>" : "<span>Punkt antippen zeigt Datum und Wert</span>"}</div></div>`;
    }

    // ------------------------------------------------------------------ Testvorschläge (ab 1.1.0)
    _preis(p) {
      const z = (n) => n.toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
      return z(p[0]) === z(p[1]) ? `ca. ${z(p[0])}${NB}€` : `ca. ${z(p[0])}–${z(p[1])}${NB}€`;
    }

    _testsHtml(p) {
      const d = this._d;
      const tests = d.tests?.[p] || [];
      const teile = [this._hilfe("tests", "So sind die Vorschläge gemeint", [
        "Die Liste vergleicht übliche Untersuchungen mit den Werten, die hier schon stehen: <b>fehlt</b>, <b>wieder fällig</b> oder <b>vorhanden</b>.",
        "<b>Erst fragen, dann zahlen</b>: Mit ärztlichem Anlass zahlt meist die Krankenkasse. Der Preis gilt nur, wenn du selbst zahlst.",
        `<b>Preise</b> sind übliche Selbstzahlerpreise je Untersuchung (ärztliche Gebührenordnung, 1,0- bis 1,15-fach, Stand ${esc(d.wissen_stand || "")}). Dazu kommt einmal die Blutabnahme (${this._preis(d.blutabnahme || [4, 5])}), eventuell eine Beratung. Ohne ärztlichen Auftrag direkt im Labor kommen 19 % Mehrwertsteuer dazu. Beispiel: ${this._quelleHtml(d.preis_quelle)}.`,
        "Die Vorschläge gelten für <b>Erwachsene</b> und kennen weder Beschwerden noch Medikamente. Was wirklich sinnvoll ist, entscheidet die Praxis.",
        "Aufklappen zeigt warum, wie oft und wer zahlt; mit „Als Aufgabe“ merkst du dir den Test für den nächsten Termin.",
      ])];
      for (const g of d.test_gruppen || []) {
        const liste = tests.filter((t) => t.gruppe === g.key);
        if (!liste.length) continue;
        const offen = liste.filter((t) => t.stand !== "da");
        const summe = offen.reduce((s, t) => [s[0] + t.preis[0], s[1] + t.preis[1]], [0, 0]);
        teile.push(`<h4 class="gruppe"><ha-icon icon="${esc(g.icon)}"></ha-icon>${esc(g.name)}<span class="r">${!offen.length ? "alles da" : g.key === "anlass" ? `${offen.length} noch nie gemessen` : `${offen.length} offen · selbst bezahlt ${this._preis(summe)}`}</span></h4>
          <div class="klein" style="margin:4px 4px 0">${esc(g.text)}</div><div class="liste">${liste.map((t) => this._testHtml(t, p)).join("")}</div>`);
      }
      return teile.join("");
    }

    _testHtml(t, p) {
      const k = `t:${t.key}`;
      const offen = this._offen.has(k);
      const marke = t.stand === "da" ? `<span class="marke gruen"><ha-icon icon="mdi:check"></ha-icon>vorhanden (${esc(datum(t.letzter))})</span>`
        : t.stand === "faellig" ? `<span class="marke orange"><ha-icon icon="mdi:calendar-clock"></ha-icon>wieder fällig (zuletzt ${esc(datum(t.letzter))})</span>`
          : `<span class="marke ${t.gruppe === "anlass" ? "" : "orange"}"><ha-icon icon="mdi:test-tube-empty"></ha-icon>${t.gruppe === "anlass" ? "nicht gemessen" : "fehlt"}</span>`;
      const schluessel = `labor:test:${p}:${t.key}`;
      return `<div class="eintrag ${this._markiert === k ? "markiert" : ""}" data-anker="${esc(k)}">
        <div class="zeile klickbar" data-aktion="test|${esc(t.key)}"${PebsKlappen.kopf(offen)} aria-expanded="${offen}">
          <div class="n">${esc(t.name)}${this._cz(schluessel)}</div><div class="b">${this._preis(t.preis)}</div>
          <div class="u">${marke} ${esc(t.oft)}</div>
        </div>${offen ? `<div class="det"><div>${esc(t.warum)}</div><div class="klein" style="margin-top:4px"><b>Wer zahlt:</b> ${esc(t.zahlt)} · <b>Selbst bezahlt:</b> ${this._preis(t.preis)} plus Blutabnahme${t.key === "uacr" ? " (hier nicht nötig, Urinprobe)" : ""} · ${this._quelleHtml(t.quelle)}</div>
          ${PebsWeitergeben.knoepfe(this, { id: schluessel, titel: `Labortest ansprechen: ${t.name}`, text: PebsWeitergeben.text(t.warum, `Wie oft: ${t.oft}`, `Wer zahlt: ${t.zahlt}`, `Selbst bezahlt: ${this._preis(t.preis)}`), quelle: HERKUNFT, tags: ["Gesundheit"], fragen: true }, { kompakt: true })}${PebsKlappen.fuss(`data-aktion="test|${esc(t.key)}"`)}</div>` : ""}
      </div>`;
    }

    _a_test(key) {
      this._umschalten(`t:${key}`);
    }

    _bezuege(b) {
      const vb = [];
      if (/^d[0-9a-z]{2,39}$/.test(String(b?.dok || ""))) vb.push(`dokument:${b.dok}`);
      if (b?.paperless_id) vb.push(`paperless:${b.paperless_id}`);
      return vb;
    }

    // Alle Werte aller Personen (je Schlüssel einmal) – Auswahl beim Zusammenführen
    _alleWerte() {
      const m = new Map();
      for (const liste of Object.values(this._d.werte || {})) for (const e of liste) if (!m.has(e.key)) m.set(e.key, e);
      return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
    }

    _befundeHtml(p) {
      const d = this._d;
      const suche = this._suche.trim();
      const alle = (d.befunde || []).filter((b) => (p === OHNE ? b.person === "" : b.person === p));
      const liste = alle.filter((b) => !suche || passt([b.labor, b.titel, b.datum, datum(b.datum), ...b.werte.map((w) => w.name)].join(" "), suche));
      const teile = [];
      if (p === OHNE && alle.length) teile.push(`<div class="klein" style="margin:2px 0 6px">Bei diesen Befunden konnte Claude nicht erkennen, für wen sie sind. Aufklappen und die Person wählen – die Werte kommen dann in ihre Tabelle.</div>`);
      if (!alle.length) teile.push(`<div class="leer">${p === OHNE ? "Alle Befunde sind einer Person zugeordnet." : "Noch keine Befunde."}</div>`);
      else if (!liste.length) teile.push(`<div class="leer">Nichts gefunden.</div>`);
      teile.push(`<div class="liste">${liste.map((b) => this._befundHtml(b)).join("")}</div>`);
      return teile.join("");
    }

    _lesenLaeuft(bid) {
      return ["geplant", "faellig", "laeuft"].includes(this._d.lesen?.[bid]?.status);
    }

    _befundHtml(b, immer = false) { // immer: an Ort und Stelle eingeblendet, ganz offen
      const d = this._d;
      const k = `b:${b.id}`;
      const offen = immer || this._offen.has(k);
      const lesen = d.lesen?.[b.id];
      const chips = [];
      if (b.aus) chips.push(`<span class="marke"><ha-icon icon="mdi:eye-off-outline"></ha-icon>${b.doppelt_von ? "Dublette – zählt nicht mit" : "zählt nicht mit"}</span>`);
      if ((d.doppelt || []).some((x) => x.includes(b.id))) chips.push(`<span class="marke orange" title="Entscheiden im peBs Assistenten unter „Zu tun“">doppelt?</span>`);
      if (b.sicherheit === "niedrig") chips.push(`<span class="marke orange" title="${esc(b.hinweis || "Claude war beim Lesen unsicher")}"><ha-icon icon="mdi:help-circle-outline"></ha-icon>unsicher gelesen</span>`);
      if (this._lesenLaeuft(b.id)) chips.push(`<span class="marke blau"><ha-icon icon="mdi:image-search-outline"></ha-icon>wird neu gelesen</span>`);
      const unter = [anzahl(b.anzahl, "Wert", "Werte"), QUELLE_TEXT[b.quelle] || "", b.titel && b.titel !== b.labor ? esc(b.titel) : ""].filter(Boolean).join(" · ");
      let det = "";
      if (offen) {
        const t = [];
        const haushalt = d.haushalt || [];
        t.push(`<div class="box"><div class="klein">Für wen? ${b.person ? `${esc(b.person)} – ${esc(VON_TEXT[b.person_von] || "")}` : "unklar"}${b.dok ? " · gilt auch für das Dokument im peBs Assistenten" : ""}</div>
          ${!b.person && !b.aus && window.pebsAssistent?.da?.(this._hass) ? `<div class="knoepfe"><button class="k haupt" data-aktion="entscheiden|befund:${esc(b.id)}"><ha-icon icon="mdi:account-tie-voice-outline"></ha-icon>Im Berater entscheiden</button></div>` : ""}
          <div class="pchips">${haushalt.map((n) => `<button class="${b.person === n ? "an" : ""}" data-aktion="personSetzen|${esc(b.id)}|${esc(n)}"><ha-icon icon="mdi:account-outline"></ha-icon>${esc(n)}</button>`).join("")}${b.person_von === "hand" || (b.person_von === "assistent" && b.dok) ? `<button data-aktion="personAuto|${esc(b.id)}" title="Wieder die Person aus der Auswertung"><ha-icon icon="mdi:autorenew"></ha-icon>automatisch</button>` : ""}</div></div>`);
        if (b.hinweis) t.push(`<div class="klein"><ha-icon icon="mdi:robot-outline" style="--mdc-icon-size:15px"></ha-icon> Claude: ${esc(b.hinweis)}</div>`);
        if (lesen?.antwort || lesen?.fehler) t.push(`<div class="klein">${lesen.fehler ? `<span class="fehlertext">${esc(lesen.fehler)}</span>` : `Zuletzt neu gelesen: ${esc(lesen.antwort)}`}</div>`);
        t.push(`<table><thead><tr><th>Wert</th><th class="z">Ergebnis</th><th>Referenz</th></tr></thead><tbody>${b.werte.map((w) => `<tr class="${w.aus ? "aus" : ""}"><td>${esc(w.name)}${w.datum && w.datum !== b.datum ? `<div class="klein">${esc(datum(w.datum))}</div>` : ""}</td><td class="z ${esc(w.markierung)}">${esc(wertText(w))}${this._markeHtml(w.markierung)}</td><td>${esc(w.referenz || "–")}${w.aus ? ` <button class="link" data-aktion="wertAn|${esc(b.id)}|${esc(w.wert_id)}">wieder zeigen</button>` : ""}</td></tr>`).join("")}</tbody></table>`);
        const kn = [];
        if (b.dok && this._hass?.services?.pebs_assistent) kn.push(`<button class="k" data-aktion="dokAnsehen|${esc(b.dok)}"><ha-icon icon="mdi:file-document-outline"></ha-icon>Befund ansehen</button>`);
        if (b.paperless_id && d.lesen_moeglich && !this._lesenLaeuft(b.id)) kn.push(`<button class="k" data-aktion="nachlesen|${esc(b.id)}" title="Claude liest den Befund mit den Seitenbildern aus Paperless noch einmal – beim nächsten Lauf"><ha-icon icon="mdi:image-search-outline"></ha-icon>Claude neu lesen lassen</button>`);
        kn.push(b.aus
          ? `<button class="k" data-aktion="befundAus|${esc(b.id)}|"><ha-icon icon="mdi:eye-outline"></ha-icon>Wieder mitzählen</button>`
          : `<button class="k rot" data-aktion="befundAus|${esc(b.id)}|1"><ha-icon icon="mdi:eye-off-outline"></ha-icon>Nicht mitzählen</button>`);
        t.push(`<div class="knoepfe">${kn.join("")}</div>`);
        const schluessel = `labor:befund:${b.id}`;
        t.push(PebsWeitergeben.knoepfe(this, {
          id: schluessel, titel: `Laborbefund${b.labor ? ` ${b.labor}` : ""} vom ${datum(b.datum)}${b.person ? ` – ${b.person}` : ""}`,
          text: PebsWeitergeben.text(...b.werte.filter((w) => !w.aus).map((w) => `${w.name}: ${wertText(w)}${w.referenz ? ` (Referenz ${w.referenz})` : ""}${w.markierung ? (w.markierung === "hoch" ? " ↑" : " ↓") : ""}`)),
          quelle: HERKUNFT, tags: ["Gesundheit"], fragen: true,
        }, { kompakt: true }));
        t.push(PebsVerbund.html(this, { herkunft: DOMAIN, id: b.id, schluessel: PebsWeitergeben.schluessel({ quelle: HERKUNFT, id: schluessel }), bezuege: this._bezuege(b) }));
        det = `<div class="det">${t.join("")}${immer ? "" : PebsKlappen.fuss(`data-aktion="befund|${esc(b.id)}"`)}</div>`;
      }
      return `<div class="eintrag ${b.aus ? "aus" : ""} ${this._markiert === k ? "markiert" : ""}" ${immer ? "" : `data-anker="${esc(k)}"`}>
        <div class="zeile${immer ? "" : " klickbar"}"${immer ? "" : ` data-aktion="befund|${esc(b.id)}"${PebsKlappen.kopf(offen)} aria-expanded="${offen}"`}>
          <div class="n"><ha-icon icon="mdi:file-document-outline"></ha-icon>${esc(b.labor || b.titel || "Laborbefund")}${this._cz(`labor:befund:${b.id}`)}</div>
          <div class="b">${esc(datum(b.datum))}</div>
          <div class="u">${unter}${chips.length ? ` ${chips.join(" ")}` : ""}</div>
        </div>${det}</div>`;
    }

    _einstHtml() {
      const d = this._d;
      const q = d.stand?.quellen || {};
      const n = d.nachholen || {};
      const fehler = (d.stand?.fehler || []).filter(Boolean);
      const wartend = Object.values(d.lesen || {}).filter((x) => ["geplant", "faellig", "laeuft"].includes(x.status)).length;
      const zusammen = (d.namen || []).filter((x) => x.zu);
      const umbenannt = (d.namen || []).filter((x) => x.name);
      const name = (key) => this._alleWerte().find((x) => x.key === key)?.name || key;
      const quellen = [
        ["mdi:robot-outline", "peBs Assistent", q.assistent?.da ? (q.assistent.alt ? "zu alt – bitte auf 1.74.0 aktualisieren" : anzahl(q.assistent.befunde || 0, "Laborbefund", "Laborbefunde") + " ausgewertet") : "nicht eingerichtet"],
        ["mdi:image-search-outline", "Werte lesen (ältere Befunde, neu lesen)", q.lesen?.da ? `${anzahl(wartend, "Auftrag wartet", "Aufträge warten")}${q.lesen.naechster_lauf ? ` · nächster Lauf ${esc(zeit(q.lesen.naechster_lauf))}` : ""}` : "–"],
      ];
      const hk = this._hilfeK("herein", "So kommen Laborbefunde herein", [
          "<b>Hochladen</b>: den Befund im <b>peBs Assistenten</b> hochladen (Foto, Scan z. B. mit Genius Scan, oder das PDF aus dem Patientenportal) – oder in den Ordner „00 Eingang“ in Synology Drive legen, per Mail schicken oder direkt nach Paperless. Bei der nächsten Auswertung liest Claude jeden Wert mit Einheit, Referenzbereich und Datum der Abnahme.",
          "<b>Arztbriefe</b> mit Laborwerten zählen auch – Claude nimmt die Werte daraus, nicht den Brieftext.",
          "<b>Für wen?</b> Claude erkennt die Person am Befund (Patient). Ist es unklar, steht der Befund im peBs Assistenten unter „Zu entscheiden“ und hier im Reiter „Ohne Zuordnung“.",
          "<b>Ältere Befunde</b>, die schon da sind, holt „Jetzt nachholen“ (oben) – einmal antippen genügt, die Schübe folgen von selbst.",
        ]);
      return `<div class="einst">
        <h4><ha-icon icon="mdi:database-import-outline"></ha-icon>Quellen${hk.knopf}</h4>${hk.text}
        ${quellen.map(([icon, t, u]) => `<div class="qz"><div><ha-icon icon="${icon}" style="--mdc-icon-size:16px"></ha-icon> ${esc(t)}</div><div></div><div class="u">${u}</div></div>`).join("")}
        ${fehler.length ? `<div class="fehlertext">${esc(fehler.join(" · "))}</div>` : ""}
        <h4><ha-icon icon="mdi:history"></ha-icon>Ältere Laborbefunde</h4>
        <div class="klein">Befunde, die schon im peBs Assistenten (ausgewertet, bevor es peBs Laborwerte gab) oder nur in Paperless liegen, gibt „Jetzt nachholen“ zum Lesen an Claude – je Schub 6 Stück mit der nächsten geplanten Aufgabe. Sind sie gelesen, folgt der nächste Schub von selbst, bis alle da sind.</div>
        ${n.zeit ? `<div class="klein">Zuletzt ${esc(zeit(n.zeit))}: ${n.fehler ? `<span class="fehlertext">${esc(n.fehler)}</span>` : `${n.gefunden ?? 0} gefunden, ${n.neu ?? 0} an Claude gegeben${n.rest ? `, ${n.rest} noch übrig` : ""}${n.hinweis ? ` – ${esc(n.hinweis)}` : ""}`}</div>` : ""}
        <div class="knoepfe">${d.nachholen_moeglich ? `<button class="k" data-aktion="nachholen"><ha-icon icon="mdi:history"></ha-icon>Jetzt nachholen</button>` : `<span class="klein">Braucht peBs Assistent ab 1.74.0.</span>`}</div>
        <h4><ha-icon icon="mdi:call-merge"></ha-icon>Zusammengeführte und umbenannte Werte</h4>
        ${zusammen.length || umbenannt.length ? `<table><tbody>${zusammen.map((x) => `<tr><td>„${esc(x.key)}“ gehört zu „${esc(name(x.zu))}“</td><td class="z"><button class="k" data-aktion="trennen|${esc(x.key)}"><ha-icon icon="mdi:call-split"></ha-icon>Trennen</button></td></tr>`).join("")}${umbenannt.map((x) => `<tr><td>„${esc(x.name)}“ (Schlüssel ${esc(x.key)})</td><td class="z"><button class="k" data-aktion="nameZurueck|${esc(x.key)}"><ha-icon icon="mdi:restore"></ha-icon>Name zurücksetzen</button></td></tr>`).join("")}</tbody></table>` : `<div class="klein">Keine – zusammenführen und umbenennen geht im aufgeklappten Wert.</div>`}
      </div>`;
    }

    /* Kleines Fragezeichen am Abschnitt (ab 1.9.0, Wunsch des Nutzers vom 31.12.2026, gleich in allen peBs-Karten mit
       Abschnitts-Erklärungen): Die Erklärung eines einzelnen Abschnitts steht nicht oben hinter dem großen Fragezeichen,
       sondern hinter einem kleinen grünen Fragezeichen rechts in der Überschrift des Abschnitts. Liefert { knopf, text }:
       knopf gehört in die Überschrift, text direkt darunter. Tippen öffnet und schließt ohne Neuzeichnen; was offen ist,
       bleibt beim Neuzeichnen offen (_hkOffen). */
    _hilfeK(key, titel, punkte, nachsatz = "") {
      const liste = (punkte || []).filter(Boolean);
      if (!liste.length && !nachsatz) return { knopf: "", text: "" };
      if (!this._hkOffen) {
        this._hkOffen = new Set();
        (this.shadowRoot || this).addEventListener("click", (ev) => {
          const b = ev.target && ev.target.closest ? ev.target.closest("[data-hk]") : null;
          if (!b) return;
          ev.preventDefault();
          ev.stopPropagation();
          const k = b.dataset.hk, auf = !this._hkOffen.has(k), wurzel = this.shadowRoot || this;
          if (auf) this._hkOffen.add(k); else this._hkOffen.delete(k);
          wurzel.querySelectorAll(".hk-knopf").forEach((x) => {
            if (x.dataset.hk !== k) return;
            x.classList.toggle("an", auf);
            x.setAttribute("aria-expanded", String(auf));
            const i = x.querySelector("ha-icon");
            if (i) i.setAttribute("icon", auf ? "mdi:help-circle" : "mdi:help-circle-outline");
          });
          wurzel.querySelectorAll(".hk-text").forEach((x) => { if (x.dataset.hkText === k) x.hidden = !auf; });
        }, true);
      }
      const auf = this._hkOffen.has(String(key));
      const k = String(key).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const knopf = `<button type="button" class="hk-knopf${auf ? " an" : ""}" data-hk="${k}" aria-expanded="${auf}" aria-label="Erklärung: ${titel}" title="Erklärung: ${titel}"><ha-icon icon="${auf ? "mdi:help-circle" : "mdi:help-circle-outline"}"></ha-icon></button>`;
      const text = `<div class="hk-text" data-hk-text="${k}"${auf ? "" : " hidden"}><div class="hk-inhalt"><ul>${liste.map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div><button type="button" class="hk-zu" data-hk="${k}"><ha-icon icon="mdi:chevron-up"></ha-icon>Zuklappen</button></div>`;
      return { knopf, text };
    }

    _hilfe(key, titel, punkte, nachsatz = "") {
      if (!this._hilfeOffen) {
        this._hilfeOffen = new Set();
        const wurzel = this.shadowRoot || this;
        wurzel.addEventListener("click", (ev) => {
          const el = ev.target.closest?.("summary")?.parentElement;
          if (el?.dataset?.hilfe) { if (el.open) this._hilfeOffen.delete(el.dataset.hilfe); else this._hilfeOffen.add(el.dataset.hilfe); }
        }, true);
        wurzel.addEventListener("toggle", (ev) => {
          const el = ev.target;
          if (el?.dataset?.hilfe) { if (el.open) this._hilfeOffen.add(el.dataset.hilfe); else this._hilfeOffen.delete(el.dataset.hilfe); }
        }, true);
      }
      const html = `<details class="pebs-hilfe" data-hilfe="${key}"${this._hilfeOffen.has(key) ? " open" : ""}><summary><ha-icon icon="mdi:help-circle-outline"></ha-icon><span>${titel}</span><ha-icon class="pebs-hilfe-pfeil" icon="mdi:chevron-down"></ha-icon></summary><div class="pebs-hilfe-text"><ul>${punkte.filter(Boolean).map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div></details>`;
      if (this._plTeile) { this._plTeile.push([String(key), html]); return ""; } // ab 1.8.0: hinter das Fragezeichen
      return html;
    }

    _hilfeWerte() {
      return this._hilfe("werte", "So funktioniert's", [
        "Je Person steht hier jeder Laborwert mit seinem <b>neuesten Stand</b> – mit dem Datum der Abnahme und dem Referenzbereich des Labors.",
        "<b>Neuer Wert ersetzt den alten</b>: Kommt ein Befund mit einem neueren Wert – auch wenn es nur ein einzelner Wert ist –, steht er sofort in der Tabelle. Alle anderen Werte bleiben mit ihrem eigenen Datum stehen.",
        "Es zählt das <b>Datum der Abnahme</b>, nicht das Hochladen: Lädst du einen alten Befund nach, ersetzt er keine neueren Werte – er steht dann unter „Frühere Werte“.",
        "<b>Antippen</b> klappt einen Wert auf: alle früheren Werte mit Datum, der Befund dazu, „Claude fragen“ und mehr.",
        "<b>Standard</b> (neu in 1.1.0) unter jedem Wert: der übliche Bereich für Erwachsene. Weicht er von der Referenz des Labors ab, gilt die des Labors – sie passt zu dessen Messmethode. Bei Kindern gelten andere Bereiche.",
        "<b>Verlauf</b> (neu in 1.1.0), aufgeklappt: Diagramm aller Messungen mit grünem Zielbereich (min und max). Es zählt die Referenz des neuesten Befunds, ohne sie der Standard. Punkt antippen zeigt Datum und Wert.",
        "<b>Eigenes Ziel</b> (neu in 1.5.0): Wert aufklappen, „Eigenes Ziel …“, Von und/oder Bis eintragen, speichern. Es gilt nur für diese Person, steht unter dem Wert (erreicht, darüber oder darunter) und bestimmt im Diagramm den grünen Bereich statt der Referenz des Labors. ↑/↓ und „Auffällige“ bleiben beim Labor. Ändern oder entfernen geht an derselben Stelle.",
        "<b>Einflüsse</b> (neu in 1.1.0), aufgeklappt: was den Wert beeinflusst, was ihn hebt und was ihn senkt.",
        "<b>Testvorschläge</b> (neu in 1.1.0): welche Untersuchungen fehlen oder wieder fällig sind, warum sie sinnvoll sind und was sie ungefähr kosten.",
        "<b>↑</b> bzw. <b>↓</b>: über bzw. unter dem Referenzbereich – so, wie das Labor es markiert hat, sonst verglichen mit dem Referenzbereich. „Auffällige“ zeigt nur diese Werte.",
        "<b>Gleicher Wert, andere Schreibweise</b> (z. B. „Glucose“ und „Glukose“) erkennt die Integration meist selbst. Sonst den Wert aufklappen und „Zusammenführen …“ – das gilt auch für alle künftigen Befunde.",
        "<b>Falsch gelesen?</b> „Diesen Wert ausblenden“ nimmt nur diesen einen Wert heraus (der davor gilt wieder); im Reiter „Befunde“ lässt Claude den ganzen Befund mit den Seitenbildern neu lesen.",
      ]);
    }

    _hilfeAllgemein() {
      return this._hilfe("allgemein", "Wichtig zu wissen", [
        "<b>Sprung direkt zum Befund (neu in 1.10):</b> Ist bei einem Befund unklar, für wen er ist, steht in seinen Einzelheiten der Knopf <b>Im Berater entscheiden</b>. Er öffnet im peBs Assistenten unter „Zu entscheiden“ genau diesen Befund („Laborwerte: Für wen ist der Befund?“) – der Eintrag ist dort umrandet. Braucht peBs Assistent ab 1.114. Die Personen-Chips darunter bleiben: Damit änderst du eine Zuordnung nachträglich.",
        "<b>Sprung in den Berater – und genau dorthin zurück (neu mit peBs Assistent 1.126):</b> „Im Berater entscheiden“ landet genau beim betroffenen Befund. Er ist umrandet und steht oben im Bild. „Zurück zu den Laborwerten“ und die Zurück-Geste führen in dieselbe Ansicht an dieselbe Stelle – mit allem, was dort aufgeklappt, gefiltert oder gesucht war. Ist der Eintrag im Berater inzwischen erledigt oder zurückgestellt, geht es hier beim nächsten weiter. Gemerkt wird das nur auf diesem Gerät.",
        "<b>Kleines Fragezeichen am Abschnitt (neu in 1.9):</b> Die Erklärung zu einem einzelnen Abschnitt steht jetzt direkt dort – hinter dem kleinen grünen <b>Fragezeichen</b> rechts in seiner Überschrift (in den Einstellungen bei „Quellen“: „So kommen Laborbefunde herein“). Tippen öffnet sie grün umrandet direkt darunter, ein zweiter Tipp oder „Zuklappen“ schließt sie. Das große Fragezeichen über der Karte erklärt weiter die Karte als Ganzes.",
        "<b>Fragezeichen und Zahnrad (neu in 1.8):</b> Alle Erklärungen stehen jetzt hinter dem <b>Fragezeichen</b> rechts über der Karte – immer nur die zu dem, was gerade offen ist, und darunter „Allgemein“. Das <b>Zahnrad</b> daneben öffnet die Einstellungen; dort stehen auch die Schalter „Im Menü mitzählen“. Nur die beiden Zeichen öffnen. Der Bereich geht direkt darunter auf (Erklärungen grün, Einstellungen blau umrandet) und lässt sich oben und unten über die Zeile mit dem Pfeil schließen.",
        "<b>Auf- und Zuklappen (neu in 1.8):</b> Jede aufklappbare Zeile zeigt rechts einen Doppelpfeil und reagiert auf ganzer Breite. Ist sie offen, steht an ihrem Ende die Zeile „Zuklappen“; ein Tipp auf die offene Überschrift schließt sie ebenfalls. Neu in 1.8.1: Aufklappbare Zeilen sind hinterlegt (zugeklappt grau, offen hellgrün bzw. in den Einstellungen hellblau) und schmaler, in den Einstellungen gibt es keine Trennlinien und Leerräume mehr vor den Überschriften, und die Versionsnummer steht rechts in der Kopfzeile neben dem Pfeil. Neu in 1.11: Auch jeder Wert, Befund und Testvorschlag hat rechts den Doppelpfeil und unten „Zuklappen“; „Alle Werte des Befunds“ öffnet den Befund gleich darunter.",
        "<b>Nach einem Neustart (neu in 1.6.1):</b> Neu geholt wird erst, wenn Home Assistant fertig gestartet ist – ein paar Minuten danach ist alles aktuell. So hält das Einlesen den Start nicht auf.",
        "<b>Fragen an Claude als orange Zahl (neu in 1.6):</b> Hast du über „Claude fragen“ etwas gefragt, steht eine orange Zahl mit Sprechblase am Wert, Befund oder Testvorschlag und an „Werte“, „Befunde“ bzw. „Testvorschläge“ (wo du gefragt hast) – genauso links im Menü und oben am Tab. Sie zählt vom Absenden, bis du die Antwort gesehen hast (Eintrag aufklappen). Grau ist sie, wenn „Fragen an Claude“ im Balken über der Karte nicht mitzählt.",
        "<b>Zuletzt aktualisiert (neu in 1.4):</b> Beim ⟳ steht immer mit Datum und Uhrzeit, wann die Daten zuletzt geholt wurden. Drückst du darauf, dreht es sich, bis es fertig ist – danach steht dort die neue Zeit.",
        "<b>Dubletten</b> (neu in 1.3): Kommt derselbe Befund zweimal – gleicher Abnahmetag, gleiche Person und alle Werte gleich –, zählt nur noch der ältere. Das steht im peBs Assistenten oben unter „Zu tun“ nur als Meldung, mit „Zurückholen“; hier hebt „Wieder mitzählen“ es auf. Weichen einzelne Werte ab, fragt der Assistent „Ist das doppelt?“ und zeigt beide Befunde direkt darunter. Ein Endbefund mit mehr Werten als der Teilbefund ist kein Doppel.",
        "<b>Im peBs Assistenten korrigieren</b> (neu in 1.2): Dort steht unter jedem Dokument „Verarbeitet und weitergeleitet an“. „Kein Laborbefund“ zählt einen Befund hier nicht mehr mit. Rückgängig geht an derselben Stelle.",
        "Die Werte stehen hier so, wie das Labor sie gedruckt hat – <b>nichts wird umgerechnet</b>. Ein Wert in einer anderen Einheit (z. B. HbA1c in % und in mmol/mol) ist ein eigener Wert.",
        "<b>Referenzbereiche</b> unterscheiden sich je Labor, Alter und Geschlecht. Ein ↑ oder ↓ ist ein Hinweis, keine Diagnose – was ein Wert bedeutet, klärt die Ärztin bzw. der Arzt.",
        "<b>Datenschutz</b>: Laborwerte sind Gesundheitsdaten. Diese Karte und ihre Dienste sind nur für Administratoren; der Sensor zeigt nur Anzahlen, keine Werte.",
        "<b>Claude fragen</b> unter einem Wert schickt die Frage samt Wert, Referenz und früheren Werten an den peBs Assistenten – die Antwort steht danach unter dem Wert. Unter der letzten Antwort von Claude steht <b>Antworten</b>: Das Feld öffnet sich genau dort, und Claude sieht beim Antworten seine Antwort davor.",
        "<b>Dazu in anderen Integrationen</b>: Unter einem aufgeklappten Wert oder Befund steht zugeklappt, was andere peBs-Integrationen zum Befund wissen (das Dokument im Assistenten, Claude-Fragen, Aufgaben).",
        "<b>Auswahllisten von A bis Z (neu in 1.7):</b> Auswahllisten mit Namen – zum Beispiel Personen, Kategorien, Konten oder Gruppen – sind alphabetisch sortiert, ebenso die Vorschläge, die beim Tippen in einem Feld erscheinen. Umlaute stehen bei ihrem Grundbuchstaben (Ä bei A), Groß- und Kleinschreibung spielt keine Rolle. Einträge wie „alle“, „automatisch“ oder „bitte wählen“ bleiben oben, ein Eintrag zum Neuanlegen bleibt unten. Listen mit eigener Reihenfolge – Zeiträume, Jahre, Sortierung, Zustand, Einheiten – bleiben, wie sie sind.",
        "<b>Groß ansehen und drucken (neu in 1.12):</b> „Befund ansehen“ zeigt das Dokument gleich hier groß, statt in den peBs Assistenten zu springen. Dort gibt es Plus und Minus, zwei Finger zum Zoomen und „Drucken“: Das schickt es direkt an den Drucker zu Hause (Schwarzweiß voreingestellt; Farbe, Seiten und Exemplare wählst du vorher), gespeichert wird nichts. Das Kreuz oder die Zurück-Taste schließt die Ansicht, du bist wieder an derselben Stelle. „Im Assistenten“ springt zum Eintrag im peBs Assistenten (ab 1.127).",
        "<b>Markieren und kopieren:</b> Texte und Zahlen lange antippen (Handy, Tablet) oder mit der Maus ziehen bzw. doppelt klicken – dann wie gewohnt kopieren. Solange etwas markiert ist, zeichnet sich die Karte nicht neu, damit die Markierung bleibt; danach holt sie es nach.",
        "<b>Ansicht bleibt stehen:</b> Was du antippst, bleibt an seiner Stelle auf dem Bildschirm – auch wenn die Karte neu zeichnet oder kurz lädt. Aufgeklapptes rollt nur so weit ins Bild, dass sein Anfang zu sehen ist.",
        "<b>Volle Breite:</b> Die Karte nutzt immer die ganze Breite des Fensters – am Handy, am Tablet und am Rechner.",
        "<b>✕ zum Leeren:</b> Steht in einem Such- oder Eingabefeld etwas, zeigt es rechts ein ✕ – in Suchfeldern immer, in den anderen Feldern, während du darin schreibst (am Rechner auch beim Darüberfahren). Ein Tipp darauf leert das Feld; ein Suchfeld leert sich, ohne dass die Tastatur aufgeht. Strg+Z holt den Text gleich danach zurück. Datum und Uhrzeit haben kein ✕.",
      ]);
    }

    // ------------------------------------------------------------------ Aktionen
    _klick(e) {
      const a = e.target.closest("[data-aktion]");
      if (!a) return;
      // Wer Text markiert (ziehen, doppelt klicken), will kopieren – Zeilen dann nicht auf- und zuklappen
      if (!a.matches("button, a, input, select, label") && (e.detail > 1 || this._auswahl())) return;
      const [art, wert, extra] = a.dataset.aktion.split("|");
      e.stopPropagation();
      if (a.tagName === "A") e.preventDefault();
      this[`_a_${art}`]?.(wert, extra, a);
    }

    _aenderung(e) {
      const el = e.target;
      if (el.dataset.f && this._form) this._form.werte[el.dataset.f] = el.value;
    }

    _eingabe(e) {
      const el = e.target;
      if (el.dataset.suche !== undefined) {
        this._suche = el.value;
        clearTimeout(this._sucheTimer);
        this._sucheTimer = setTimeout(() => this._darstellen(), 250);
      } else if (el.dataset.f && this._form) {
        this._form.werte[el.dataset.f] = el.value;
      }
    }

    async _speichern(knopf, dienst, daten, danach) {
      return this._sp.speichern(knopf, async () => {
        let r;
        try {
          r = await this._dienst(dienst, daten);
        } catch (e) {
          return String(e.message || e);
        }
        if (r && r.ok === false) return r.fehler || "Nicht gespeichert.";
        if (danach) danach(r);
        if (r?.text) this._meldungSpaeter = String(r.text).trim(); // nach dem Neuzeichnen zeigen
        await this._laden();
        return true;
      });
    }

    _a_person(p) {
      const vorher = this._person;
      this._person = p;
      if (p !== OHNE) this._speicherSchreiben(p);
      this._form = null;
      this._markiert = "";
      this._suche = "";
      if (p === OHNE) { // dort wird zugeordnet – alle Befunde gleich aufgeklappt, die Person ist ein Tipp
        this._ansicht = "befunde";
        for (const b of this._d?.befunde || []) if (b.person === "" && !b.aus) this._offen.add(`b:${b.id}`);
      } else if (vorher === OHNE) this._ansicht = "werte";
      this._darstellen();
    }

    _a_ansicht(a) {
      this._ansicht = ["befunde", "tests"].includes(a) ? a : "werte";
      this._form = null;
      this._suche = "";
      this._darstellen();
    }

    _a_nurAuff() {
      this._nurAuff = !this._nurAuff;
      this._darstellen();
    }

    _a_einst() {
      this._einst = !this._einst;
      this._darstellen();
    }

    _umschalten(k) {
      if (this._offen.has(k)) this._offen.delete(k); else this._offen.add(k);
      this._markiert = this._offen.has(k) ? k : "";
      if (this._form && !this._offen.has(`w:${this._form.key}`)) this._form = null;
      this._darstellen();
    }

    _a_wert(key) {
      this._umschalten(`w:${key}`);
    }

    _a_befund(bid) {
      this._umschalten(`b:${bid}`);
    }

    async _a_aktualisieren(_w, _x, knopf) {
      return PebsAktualisieren.anbinden(this.shadowRoot).aktualisieren(knopf, async () => {
        const r = await this._dienst("aktualisieren");
        await this._laden();
        if (r?.ok === false) return r.fehler || "Nicht aktualisiert.";
        const neu = (r?.neu || 0) + (r?.geaendert || 0);
        if (neu) this._meldung(`${anzahl(neu, "Befund", "Befunde")} neu oder geändert.`);
        return true;
      });
    }

    async _a_dokAnsehen(dok) {
      // ab 1.12.0: gleich hier groß (zoomen, drucken) statt Sprung; „Im Assistenten“ in der Ansicht springt dorthin
      const sprung = { ansicht: "dokument", dokument: dok, zurueck: location.pathname + location.search, zurueckText: "Zurück zu den Laborwerten", herkunft: HERKUNFT };
      if (await window.pebsAssistent?.ansehen?.(this._hass, { dokument: dok, titel: "Laborbefund", sprung })) return;
      const ok = await window.pebsAssistent?.oeffnen?.(this._hass, sprung);
      if (!ok) this._meldung("Die Karte des peBs Assistenten steht auf keinem Dashboard.", true);
    }

    // ab 1.10.0: mit Kennung („befund:<id>“) springt der Assistent (ab 1.114) direkt zu genau diesem Befund
    async _a_entscheiden(eintrag) {
      const ok = await window.pebsAssistent?.oeffnen?.(this._hass, { ansicht: "entscheiden", ziel: DOMAIN, gruppe: "person", ...(eintrag ? { eintrag } : {}), zurueck: location.pathname + location.search, zurueckText: "Zurück zu den Laborwerten", herkunft: HERKUNFT });
      if (!ok) {
        this._a_person(OHNE);
        this._meldung("Die Karte des peBs Assistenten steht auf keinem Dashboard – hier zuordnen.");
      }
    }

    _a_zumBefund(bid, _x, el) { // ab 1.11.0: öffnet sich an Ort und Stelle
      if (!this._befund(bid)) return;
      this._form = null;
      PebsEinblenden.fuer(this).umschalten(el, () => { const b = this._befund(bid); return b ? this._befundHtml(b, true) : ""; });
    }

    _a_form(art, key) {
      const e = this._alleWerte().find((x) => x.key === key);
      this._form = { art, key, werte: art === "umbenennen" ? { name: e?.name || "" }
        : art === "ziel" ? this._zielWerte(key) : { nach: "" } };
      this._darstellen();
      requestAnimationFrame(() => this.shadowRoot.querySelector({ umbenennen: '[data-f="name"]', ziel: '[data-f="von"]' }[art] || '[data-f="nach"]')?.focus({ preventScroll: true }));
    }

    _a_formZu() {
      this._form = null;
      this._darstellen();
    }

    // Das Ziel gehört zur gerade gezeigten Person (e kommt aus ihrer Liste, nicht aus _alleWerte)
    _zielWerte(key) {
      const e = (this._d.werte?.[vonDaten(this._person)] || []).find((x) => x.key === key);
      const z = e?.ziel?.passt ? e.ziel : null;
      return { person: vonDaten(this._person), einheit: e?.einheit || "", von: z && z.von !== null ? zielZahl(z.von) : "",
        bis: z && z.bis !== null ? zielZahl(z.bis) : "", notiz: e?.ziel?.notiz || "" };
    }

    async _a_zielSpeichern(key, _x, knopf) {
      const f = this._form?.werte || {};
      if (!String(f.von || "").trim() && !String(f.bis || "").trim()) {
        await this._sp.speichern(knopf, async () => "Bitte mindestens „Von“ oder „Bis“ eintragen.");
        return;
      }
      await this._speichern(knopf, "ziel", { ...f, key }, () => { this._form = null; });
    }

    async _a_zielWeg(key, _x, knopf) {
      await this._speichern(knopf, "ziel", { person: vonDaten(this._person), key, von: "", bis: "" }, () => { this._form = null; });
    }

    async _a_umbenennenSpeichern(key, _x, knopf) {
      const name = String(this._form?.werte?.name ?? "").trim();
      await this._speichern(knopf, "zusammenfuehren", { aktion: "umbenennen", key, name }, () => { this._form = null; });
    }

    async _a_zusammenSpeichern(key, _x, knopf) {
      const nach = this._form?.werte?.nach || "";
      if (!nach) {
        await this._sp.speichern(knopf, async () => "Bitte den Wert wählen, zu dem er gehört.");
        return;
      }
      await this._speichern(knopf, "zusammenfuehren", { aktion: "zusammen", von: key, nach }, () => {
        this._form = null;
        this._offen.delete(`w:${key}`);
        this._offen.add(`w:${nach}`);
        this._markiert = `w:${nach}`;
        this._scrollZu = `w:${nach}`;
      });
    }

    async _a_wertAus(bid, wid, knopf) {
      if (!confirm("Diesen einen Wert dieses Befunds ausblenden? Der Wert davor gilt dann wieder. Im Reiter „Befunde“ lässt er sich wieder zeigen.")) return;
      await this._speichern(knopf, "wert", { befund: bid, wert_id: wid, aus: true });
    }

    async _a_wertAn(bid, wid, knopf) {
      await this._speichern(knopf, "wert", { befund: bid, wert_id: wid, aus: false });
    }

    async _a_personSetzen(bid, name, knopf) {
      await this._speichern(knopf, "befund", { id: bid, person: name }, () => {
        if (this._person === OHNE && !(this._d.befunde || []).some((b) => b.person === "" && b.id !== bid && !b.aus)) this._person = name;
      });
    }

    async _a_personAuto(bid, _x, knopf) {
      await this._speichern(knopf, "befund", { id: bid, automatisch: true });
    }

    async _a_befundAus(bid, aus, knopf) {
      if (aus && !confirm("Diesen Befund nicht mehr mitzählen? Seine Werte verschwinden aus der Tabelle (der Wert davor gilt wieder). „Wieder mitzählen“ holt ihn zurück.")) return;
      await this._speichern(knopf, "befund", { id: bid, aus: !!aus });
    }

    async _a_nachlesen(bid, _x, knopf) {
      await this._speichern(knopf, "nachlesen", { id: bid });
    }

    async _a_nachholen(_w, _x, knopf) {
      await this._speichern(knopf, "nachholen", {});
    }

    async _a_trennen(key, _x, knopf) {
      await this._speichern(knopf, "zusammenfuehren", { aktion: "trennen", key });
    }

    async _a_nameZurueck(key, _x, knopf) {
      await this._speichern(knopf, "zusammenfuehren", { aktion: "umbenennen", key, name: "" });
    }
  }

  customElements.define(TAG, LaborwerteKarte);

  // Sprung aus anderen peBs-Karten (Assistent: Chip „N Laborwerte“ am Befund) – false, wenn die Karte auf keinem
  // Dashboard steht
  window.pebsLaborwerte = Object.assign(window.pebsLaborwerte || {}, {
    version: VERSION,
    da(hass) { return !!(hass && hass.services && hass.services[DOMAIN]); },
    async ort(hass) {
      const c = this._ortCache;
      if (c && Date.now() - c.zeit < 5 * 60000) return c.wert;
      const wert = await hass.callWS({ type: `${DOMAIN}/ort` });
      this._ortCache = { zeit: Date.now(), wert };
      return wert;
    },
    async oeffnen(hass, auftrag = {}) {
      if (!this.da(hass)) return false;
      let ort;
      try { ort = await this.ort(hass); } catch (_err) { return false; }
      if (!ort || !pfadOk(ort.pfad)) return false;
      const q = new URLSearchParams();
      const befund = auftrag.befund || auftrag.dokument;
      if (befund) q.set(PARAM, String(befund).slice(0, 60));
      else if (auftrag.person) q.set(PARAM_PERSON, String(auftrag.person).slice(0, 60));
      navigieren(`${ort.pfad}${q.toString() ? `?${q.toString()}` : ""}`);
      return true;
    },
  });

  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === TAG)) {
    window.customCards.push({ type: TAG, name: "peBs Laborwerte", description: "Je Person die neuesten Laborwerte aus allen Befunden – jeder Wert mit Datum, Referenzbereich und den früheren Werten", preview: false, documentationURL: "https://github.com/bryce2071/peBs-ha-laborwerte" });
  }
  console.info(`%c peBs Laborwerte ${VERSION} `, "background:#c2410c;color:#fff;border-radius:3px");
})();
