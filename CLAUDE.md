# Hinweise für Claude

**Erster Schritt bei jeder Änderung** (Regel des Nutzers vom 2.1.2027): die Prüfliste durchgehen – `docs/pruefliste.md` im Repo
peBs-ha-assistent. Sind alle festen Regeln in dieser Karte enthalten und richtig umgesetzt, und stimmen die Hilfetexte hinter dem
Fragezeichen noch? Was fehlt oder falsch ist, gleich mit ändern und ihm danach sagen. Schnellprüfung (zeigt nur Abweichungen):
`python werkzeuge/karten_pruefen.py <Repo-Ordner>` im Repo peBs-ha-assistent.

## Versionsnummern und Releases

- Jede Änderung an `custom_components/` bekommt eine neue Versionsnummer `x.y.z`: Fehlerbehebung → z, neue Funktion → y, große Umstellung → x.
- Die Nummer steht an diesen Stellen und muss überall gleich sein (der Test `tests/test_paket.py` prüft das):
  - `custom_components/pebs_laborwerte/manifest.json` („version“)
  - `custom_components/pebs_laborwerte/const.py` (`VERSION`)
  - `custom_components/pebs_laborwerte/frontend/pebs-laborwerte-karte.js` (`VERSION`)
- Nach dem Push auf `main` legt die Action „Release“ (`.github/workflows/release.yml`) Tag und GitHub-Release mit dieser Nummer an (ohne „v“). Die Commit-Texte seit dem letzten Release werden zu den Release-Notes – deshalb als Betreff „x.y.z: Was ist neu“ und darunter kurz auf Deutsch, was sich ändert.
- Ohne neue Nummer gibt es kein Release, und der Marketplace in Home Assistant bietet kein Update an. Tags und Releases nicht von Hand anlegen oder verschieben.
- In Home Assistant installieren: warten, bis GitHub das Release zeigt (`git ls-remote --tags origin`), dann im Marketplace `update_information` und `download` für dieses Repo. Den Neustart nie selbst auslösen, sondern in die Neustart-Zentrale eintragen (`pebs_logs_auswertung.neustart`: vor der Installation `aktion: arbeite`, danach `aktion: wunsch`; Regel seit 29.12.2026) – sie prüft auch, dass kein Update installiert wird und kein Backup läuft (Wunsch des Nutzers).

## Datenschutz

- Laborwerte sind Gesundheitsdaten. Das Repo ist öffentlich: keine echten Namen, Labore, Werte oder Befundtexte in Code, Tests oder Commits. Tests nutzen den erfundenen Haushalt in `tests/conftest.py` (Anna, Ben, Mia; Labor Musterstadt).
- Echte Befunde nur in Home Assistant ansehen; Werte nicht in den Chat übernehmen. Gelesen werden die Befunde von der geplanten Claude-Aufgabe des peBs Assistenten, nicht im Chat.
- Dienste aus der Oberfläche nur für Administratoren (`__init__._ausfuehren`); andere Integrationen ohne Benutzer dürfen. Der Sensor zeigt nur Anzahlen (Zustände sieht jeder Benutzer, der Verlauf bleibt in der Datenbank) – keine Werte, keine Angaben je Person (`test_sensor_ohne_werte`).

## Aufbau

- Reine Logik ohne Home Assistant (`python -m pytest tests`): `logik.py` – Zahlen und Referenzbereiche lesen
  (`zahl_lesen`: ein einzelner Punkt ist ein Dezimalpunkt, Referenzbereiche gleich gelesen; `referenz_lesen`),
  Markierung (`markierung_bestimmen`: die des Labors zuerst), Schlüssel (`schluessel`: ohne Material, `SYNONYME`),
  Gruppen (`gruppe_von`, `const.GRUPPEN` – kurze Wortteile nur am Anfang oder Ende), Personen (`person_angleichen`,
  `befund_person`), Befunde übernehmen (`befund_sauber`, `befund_uebernehmen`, `doppelte_entfernen`), Namen
  (`aufloesen`, `zusammenfuehren`, `trennen`, `umbenennen` – der Schlüssel des neuen Namens zeigt auf den Wert, damit
  Claude ihn künftig so schreiben darf), der neueste Stand (`stand_rechnen`), „Zu entscheiden“ (`entscheidungen`),
  Claude (`namen_fuer_claude`), Verbund (`verbund_suchen`).
- `wissen.py` (ab 1.1.0): `WISSEN` (Standardbereich je Einheit, Einflüsse, heben, senken), `ALIAS` (nur fürs Wissen –
  `SYNONYME` dafür nicht ändern, sonst verschieben sich Schlüssel), `TESTS` (Vorschläge mit Abstand, Kostenträger, Preis
  1,0–1,15-fache GOÄ), `STAND`. Medizinische Angaben und Preise nur mit Quelle ändern, keine Dosierungen, nichts zum
  Ändern von Medikamenten. Tritt eine neue GOÄ in Kraft (im Gespräch: 2028), Preise neu prüfen. In der Karte:
  `_wissenHtml`, `_verlaufHtml` (SVG, Zielbereich = Referenz des neuesten Befunds, sonst Standard), `_testsHtml`.
- Eigenes Ziel ab 1.5.0: Speicher `ziele[<Person>][<Schlüssel>]` (`von`, `bis`, `einheit`, `notiz`, `zeit`), Dienst `ziel`
  → `logik.ziel_setzen`; `ziel_fuer` hängt es in `stand_rechnen` als `ziel` an den Wert (`lage` im|hoch|niedrig|leer,
  `passt` = gleiche Einheit, nie umrechnen). Zusammengeführte Schlüssel über `aufloesen`. In der Karte `_zielHtml`,
  Formular `ziel`; im Diagramm geht das eigene Ziel vor Labor und Standard. ↑/↓, „Auffällige“ und Zähler bleiben beim
  Labor. Ziele sind Gesundheitsdaten: nur in `daten`, nie im Sensor.
- Home-Assistant-Teil: `kern.py` (Speicher `.storage/pebs_laborwerte`, Zeitplan, Signale, Dienste, Fundstellen der Karten),
  `quellen.py` (Dienste des peBs Assistenten), `__init__.py` (Dienste nur für Administratoren, Websocket
  `pebs_laborwerte/ort` und `/abonnieren`, Karte), `sensor.py`, `config_flow.py`, Karte in `frontend/`.
- Kennungen: Befund = Kennung des Dokuments im Assistenten („d…“), auch wenn er über „Werte lesen“ nachgeholt wurde;
  `p<Paperless-Kennung>` für Befunde nur in Paperless. Wert im Befund = `logik.wert_id` (`<Schlüssel>@<Datum des Werts>`)
  zum Ausblenden. Speicher: `befunde`, `hand` (je Befund `person`, `aus`, `aus_werte`), `namen` (je Schlüssel `zu`,
  `name`), `lesen` (Stand der Aufträge, `uebernommen`), `nachholen`, `entschieden`.
- Neu gelesen (`werte_lesen` mit Schlüssel „d…“) bleibt, bis der Assistent das Dokument neu auswertet
  (`kern._belege_uebernehmen` vergleicht `lesen[…].uebernommen` mit `stand`) – wie in peBs Einkäufe. Ab 1.0.1: Der
  Assistent (ab 1.74.1) schreibt die gelesenen Werte auch in die Auswertung des Dokuments und liefert es dann mit
  `labor_belege`; der Befund bekommt dabei `quelle` „assistent“ – wird das Dokument dort gelöscht, verschwindet er
  hier mit (`test_nachgelesener_befund_gehoert_dem_assistenten`). Befunde nur in Paperless (`p…`) bleiben „lesen“.
- Nachholen ab 1.0.1: geht von selbst weiter (`kern._weiter_nachholen` am Ende von `aktualisieren` mit Teil „lesen“) –
  solange der letzte Schub etwas abgegeben hat (`nachholen.neu`), noch etwas übrig ist (`rest`) und kein Auftrag mehr
  offen ist. Aufträge, die der Assistent nicht mehr meldet, bekommen den Status „unbekannt“ (warten nicht ewig). Die
  Karte zeigt oben „N Laborbefunde warten auf Claude“ mit dem nächsten Lauf (`_hinweiseHtml`).
- Person ändern: liegt der Befund als Dokument im Assistenten, über `pebs_assistent.person` (gilt dann überall: Assistent,
  Kostenaufstellung, hier); sonst `hand[…].person`.
- Karte: Bausteine „Position halten“, „Rückmeldung beim Speichern“, „Animierter Aktualisieren-Knopf“, „✕ zum Leeren“,
  „Markieren und kopieren“, „Weitergeben“, „Verbund“ sind dieselben wie in allen peBs-Karten (übernommen aus peBs
  Einkäufe 1.6.0) – Änderungen dort hierher mitziehen. Von selbst rollt die Karte nur über `PebsPosition.zeigen` – kein
  `scrollIntoView`. Neue Funktionen in den zugeklappten Erklärungen der Karte beschreiben (`_hilfe`, Wunsch des
  Nutzers). Gruppen kommen von der Integration (`daten.gruppen`), nicht fest in der Karte.

## Zusammenspiel mit dem peBs Assistenten (dort mitziehen, wenn sich etwas ändert)

- **peBs Assistent** (ab 1.74.0): liest `pebs_assistent.labor_belege` (je Befund `id`, `labor`, `paperless_id`, `titel`,
  `person`, `stand`, `datum`, `abgeschlossen`; Regeln für Claude `logik.LABOR_ANLEITUNG` dort, Feld `labor` = {datum,
  labor, fuer, werte [{name, wert, einheit, referenz, markierung, datum}], sicherheit, hinweis}), gibt Aufträge über
  `pebs_assistent.werte_lesen` mit `art: labor` (Schlüssel = Befund-Kennung) und `pebs_assistent.labor_nachholen`
  (`bekannte`, `bekannte_dokumente`, `max`); Antworten über `werte_lesen` `stand` (`labor`, `dok`, `person`). Der
  Assistent holt `namen` (Feld `labor_namen` für Claude) und springt mit `window.pebsLaborwerte.oeffnen(hass,
  { dokument })` (Chip „N Laborwerte“ am Dokument). Signal `pebs_assistent_neu`, Ereignis
  `pebs_assistent_werte_gelesen` (`herkunft` = pebs_laborwerte). „Zu entscheiden“ über `assistent_offen`/
  `assistent_entscheiden` (Gruppe `person`, Feld `typ: "auswahl"`).
- **peBs-Verbund**: Dienst `verbund_suchen` (Bezüge `dokument:`, `paperless:` → Befunde mit Link `pebs_labor`), in der
  Karte `PebsVerbund` unter jedem aufgeklappten Wert und Befund. Keine eigenen Einträge (kein `verbund_eintraege`).
- `PebsPosition` ab 1.1.1: fängt `wurzel.innerHTML = …` ab und hält die Höhe der Karte, bis die neue `ha-card` ihren
  Inhalt zeigt (Lit zeichnet erst im nächsten Microtask – vorher rollte die Seite beim Tippen ganz nach oben); beim
  Tippen gelten zuerst Elemente mit `data-…`/`id`, dann erst Klassen. Gleich in allen peBs-Karten (seit 24.12.2026).

## Korrigieren aus dem peBs Assistenten (ab 1.2.0)

- Dienst `verbund_korrektur` (Vertrag: `docs/verbund.md` im Repo peBs-ha-assistent, Punkt 9; `aktion` stand | weg | zurueck |
  aendern | annehmen, `paperless_id`/`dokument`, `id`, `wert`). „Kein Laborbefund“ zählt einen Befund hier nicht mehr mit. Code: `logik.korrektur_stand` und `kern._befund_aendern` (Feld `aus`); `LESEN_HINWEIS` für Dokumente, die der Nutzer hierher gibt.
  Die Karte des Assistenten zeigt die Knöpfe unter „Verarbeitet und weitergeleitet an“ – ändern sich Felder, dort mitziehen.

## Dubletten (Regel für alle peBs-Integrationen, festgelegt am 27.12.2026)

- Wunsch des Nutzers: Vor jedem automatischen Anlegen oder Übernehmen prüfen, ob es das schon gibt.
  - Sicher doppelt: das neue Exemplar von selbst weg, das ältere bleibt mit allem, was daran hängt. Nur eine Meldung
    „… war eine Dublette“ – keine Aufgabe, zählt nirgends mit –, mit „Zurückholen“, wo es geht.
  - Unsicher: eine Frage „Ist das doppelt?“ mit Ja und Nein und beiden Dokumenten bzw. Einträgen direkt darunter
    (nebeneinander, am Handy untereinander). Nur dann eine Aufgabe.
  - Anderes Datum, anderer Betrag, andere Nummer oder eine andere Person im Haushalt: kein Doppel, keine Frage.
- Dokumente (Paperless, Synology Drive) prüft und löscht nur peBs Assistent; hier geht es um die eigenen Einträge.
  Vorbild: Repo peBs-ha-assistent, `dubletten_logik.py`, `dubletten.py`, in der Karte `_dublettenHtml` und
  `_dubletteFrageHtml` (dort in der CLAUDE.md: „Dubletten ab“).
- Umgesetzt ab 1.3.0 (`logik.py`, Abschnitt „Doppelte Befunde“): `doppelt_art` (gleicher Abnahmetag, gleiche Person,
  mindestens `DOPPELT_WERTE` gemeinsame Werte und `DOPPELT_ANTEIL` des größeren Befunds; alle gleich → sicher, ab
  `DOPPELT_GLEICH` → fragen; Teil- und Endbefund sind kein Doppel), `dubletten_aussortieren` nach jedem Lesen
  (`hand[id]`: aus, doppelt_von, doppelt_auto), `dubletten_meldungen` (ohne Werte), `dubletten_fragen` (Feld `paar`).
  „Wieder mitzählen“/„Nein“ merkt das Paar in `sp["verschieden"]`. Vertrag: `docs/verbund.md` im Repo peBs-ha-assistent.

## Aktualisieren-Knopf und „Zuletzt aktualisiert“ (feste Regel für alle peBs-Karten, 27.12.2026)

- Jeder Knopf, der Daten neu holt, nutzt den gemeinsamen Baustein `PebsAktualisieren` (Attribut `data-pebs-ak`, unverändert
  aus den anderen Karten): Solange es läuft, dreht sich das ⟳; danach kurz ✓ (grün) oder rot mit dem Grund. Holt die
  Integration von selbst Daten, setzt die Karte `data-pebs-ak="laeuft"`.
- Beim Knopf steht immer `pebsStand(zeit)`: „Zuletzt aktualisiert: TT.MM.JJJJ, HH:MM Uhr“ – mit Datum, nicht „Stand“,
  „heute“ oder „vor 5 Min.“. `zeit` ist der letzte gelungene Abruf der Integration; lädt der Knopf nur die Ansicht neu,
  der Zeitpunkt dieses Ladens. Nach dem Aktualisieren muss dort die neue Zeit stehen.
- `pebsStand` steht direkt hinter `PebsAktualisieren` und ist in allen peBs-Karten gleich.

## „Antworten“ im Baustein „Weitergeben“ (gemeinsamer Baustein, von Anfang an; Erklärung in der Karte ab 1.5.1)

- Wunsch des Nutzers (20.12.2026): direkt unter Claudes Antwort antworten können, ohne woandershin zu springen.
- Unter der letzten beantworteten Rückfrage aus „Claude fragen“ steht „Antworten“ – das Feld öffnet sich genau dort
  (`fragenFormular(karte, k, auf)`), gesendet über `pebs_assistent.frage` mit `antwort_auf`; Claude sieht dabei Frage
  und Antwort davor. Erklärung zugeklappt in der Hilfe („Claude antworten“). Abhaken durch Claude
  (`erledigen` → `<domain>.eintrag_erledigt`, peBs Assistent ab 1.68.0) gibt diese Karte nicht mit – ohne ändert sich
  nichts. Den Baustein in allen peBs-Karten gleich halten (Vorlage: eine aktuelle Karte, z. B. peBs Kontoauszüge).

## Fragen an Claude als orange Zahl (ab 1.6.0, Regel für alle peBs-Karten mit „Claude fragen“)

- Wunsch des Nutzers (27.12.2026): Alles, was er in Home Assistant in ein Claude-Feld eingibt, bekommt eine orange Zahl
  und zählt in jedem Bereich mit, wo das geht – vom Absenden, bis die Antwort gesehen ist.
- Der Baustein „Weitergeben“ (gleich in allen peBs-Karten, Stand peBs Assistent 1.97.0) schickt beim Fragen den Reiter
  mit (`pebsReiter()` der Karte) und hat die Helfer `claudeAnzahl` (je Eintrag, Schlüssel wie bei
  `PebsWeitergeben.knoepfe`), `claudeJeReiter` (Fragen ohne oder mit unbekanntem Reiter zählen beim angegebenen Reiter,
  so ergeben die Reiter zusammen alle Fragen der Karte), `claudeZahl` (orange mit Sprechblase, `.pebs-claude-zahl`) und
  `claudeNeu` (in `set hass`: neu zeichnen, wenn sich die Zahlen ändern). Daten: `sensor.pebs_assistent_in_arbeit`,
  Attribute `claude_schluessel` und `claude_reiter`. peBs Menü-Zahlen färbt die Zahl grau, wenn „Fragen an Claude“ der
  Karte nicht mitzählt.
- Hier: Ansicht „Werte“/„Befunde“/„Testvorschläge“ gilt als Reiter (`pebsReiter()` = `_ansicht`, Zahl an den Knöpfen über `_czReiter()`, ältere Fragen ohne Reiter bei „Werte“), `_cz(...ids)` je Wert (`labor:wert:<Person>:<key>`), Testvorschlag (`labor:test:<Person>:<key>`) und Befund (`labor:befund:<id>`). Hilfe: Punkt in „Wichtig zu wissen“.
- Neue Einträge mit „Claude fragen“ bekommen die Zahl ebenso, neue Bereiche die Summe ihrer Einträge.

## Zeitgeber erst nach dem Start (ab 1.6.1, gemeinsamer Baustein)

- `nach_start.py` ist in allen Integrationen mit diesem Baustein gleich (Änderungen überall mitziehen): `async_call_later`
  und `async_track_time_interval` von dort statt aus `homeassistant.helpers.event` nehmen – `tests/test_nach_start.py`
  prüft das. Die Zeit läuft erst ab dem fertigen Start. Grund: Home Assistant wartet am Ende des Starts auf alle
  angemeldeten Aufgaben, höchstens 5 Minuten; das Einlesen hielt den Start so lange auf. Auch der erste Lauf beim Start
  gehört dahin – kein `hass.async_create_task` in `async_start`.
  Eingebaut in (Stand 27.12.2026): Assistent, Kostenaufstellung, Versicherungen, Strom & Wasser, Gehaltsabrechnungen,
  Kontoauszüge, Krankenkassenleistungen, Diabetes-Live, Hausanalyse, Garantieablaufliste, Google Play, Laborwerte,
  Einkäufe, Update-Überwachung, Grundlast, YouTube-Serien, FRITZ!Box-Infos, BVB-Infos, Geräteverwaltung. Bewusst nicht:
  YourLoops und Medikamente (Alarme und Erinnerungen sollen nach einem Neustart nicht später kommen), Warmwasser und
  Aquarium (Steuerung), Logs-Auswertung (misst den Start selbst); Fahrtenbuch und Dawarich warten schon selbst mit
  `async_at_started`; die übrigen haben beim Start keine solche Aufgabe.

## Veröffentlichung: Lizenz, Haftungsausschluss, keine echten Daten

Das Repo ist öffentlich. Seit 6.12.2026 gilt (so für alle peBs-Repos festgelegt):

- Lizenz MIT (Datei `LICENSE`). Die README endet mit dem Abschnitt „Haftungsausschluss“ (privates Hobbyprojekt,
  kostenlos und ohne Gewähr, Nutzung auf eigene Gefahr, darunter eine englische Zeile) – beim Überarbeiten der
  README stehen lassen.
- Tests, Beispiele und Kommentare nur mit erfundenen Namen und Orten (z. B. „Musterstadt“): keine echten Namen,
  Adressen, Koordinaten, Kennzeichen, Vertrags- oder Versichertennummern, Zugangsdaten oder Messwerte.

## ✕ zum Leeren (gemeinsamer Baustein)

- Regel für alle peBs-Karten (Wunsch des Nutzers vom 8.12.2026): in jedem Eingabe- und Suchfeld ein ✕ zum Löschen des
  Eingetippten. `PebsLeeren` in `custom_components/pebs_laborwerte/frontend/pebs-laborwerte-karte.js` steht vor
  „Markieren und kopieren“ und ist in allen peBs-Karten mit Eingabefeldern gleich – Änderungen in allen Karten
  mitziehen; für neue Karten unverändert aus einer bestehenden nehmen. Eingebunden mit
  `PebsLeeren.anbinden(this.shadowRoot)` in `LaborwerteKarte`. Neue Felder brauchen nichts: Der Baustein kennzeichnet
  sie selbst (MutationObserver, Attribut `data-pebs-x`).
- Verhalten: Steht etwas im Feld, zeigt es rechts ein ✕ – in Suchfeldern immer (`type="search"` oder „such“, „search“,
  „filter“ in Name, Klasse, Platzhalter bzw. `data-*` → `data-pebs-x="suche"`), in anderen Feldern nur mit Fokus, am
  Rechner auch beim Darüberfahren. Schmale Felder (unter 110 px, `data-pebs-x-eng`) bekommen ein kleineres ✕,
  mehrzeilige eins oben rechts (links vom Rollbalken). Tipp aufs ✕: Feld leer, `input` sofort, `change` beim Verlassen
  des Felds wie beim Tippen – oder sofort, wenn es nicht ausgewählt war; ein nicht ausgewähltes Suchfeld bekommt dabei
  keinen Fokus (am Handy geht keine Tastatur auf). Strg+Z gleich danach holt den Text zurück.
- Technik: Das ✕ ist ein Hintergrundbild im Feld (kein zusätzliches Element, das Layout bleibt); der Tipp in seinen
  Bereich wird in der Capture-Phase der Wurzel abgefangen (`pointerdown`, `mousedown`, `click`). Felder ohne
  Platzhalter bekommen `placeholder=" "`, damit `:placeholder-shown` „leer“ erkennt. Seit 28.12.2026 (Version 1.6.2)
  prüft auch `mousedown` den Tipp, wenn kein `pointerdown` ankam – am Handy schluckt der Griff zum Vergrößern
  niedriger Textfelder (unten rechts, für Finger rund 30 px groß) sonst die Berührung, nur `mousedown` und `click`
  kommen an.
- Ohne ✕ bleiben Datum und Uhrzeit, Haken, Schieber und Dateiauswahl, schreibgeschützte Felder und Felder mit
  `data-pebs-x="aus"` – für Felder mit eigenem Knopf zum Leeren (hier keins).
- Erklärt zugeklappt unter „Wichtig zu wissen“ (Punkt „✕ zum Leeren“, seit 1.6.4).

## Gemeinsame Bausteine (Stand 28.12.2026)

- `PebsPosition` ab 1.6.5 (28.12.2026) wieder gleich wie in allen peBs-Karten (aus peBs Einkäufe): kennt „Weitere zeigen“-Knöpfe: Mit dem Attribut `data-pebs-weiter` am Knopf (bei Umschaltern nur zugeklappt) hält er fest, was über dem Knopf steht, und neue Zeilen wachsen nach unten.

## Auswahllisten von A bis Z (gemeinsamer Baustein, ab 1.7.0)

- Regel für alle peBs-Karten (Wunsch des Nutzers vom 30.12.2026): alle Pull-Down-Felder alphabetisch von A bis Z – deutsch
  sortiert, Groß/klein egal, Umlaute beim Grundbuchstaben, Zahlen nach ihrem Wert.
- Baustein `PebsAz` (steht vor „✕ zum Leeren“, in allen peBs-Karten gleich – Änderungen überall mitziehen), eingebunden mit
  `PebsAz.anbinden(…)` direkt nach `PebsLeeren.anbinden(…)`. Er sortiert nach jedem Zeichnen jede `<datalist>` und jedes
  `<select>` mit dem Attribut `data-pebs-az`; die Auswahl bleibt erhalten. Oben bleiben Einträge mit leerem Wert („alle“,
  „automatisch“, „bitte wählen“), unten Einträge zum Neuanlegen (Wert beginnt mit „+“ oder „__“, oder ist „-“).
- Kein `data-pebs-az` bekommen Listen mit eigener Reihenfolge: Zeiträume, Jahre, Sortierung, Zustand, Einheiten, Stufen,
  Ja/Nein. Eine `<datalist>` mit eigener Reihenfolge bekommt `data-pebs-az="aus"`.
- Hier gekennzeichnet – `pebs-laborwerte-karte.js`: `data-f="nach"`.
- Neue Auswahllisten mit Namen (Personen, Kategorien, Konten, Gruppen …) immer mit `data-pebs-az` anlegen. Vorbild für
  Sortieren schon beim Erzeugen: peBs Geräteverwaltung (`az`, `azPaare`). Erklärt zugeklappt in der Hilfe der Karte
  („Auswahllisten von A bis Z“).

## Fragezeichen und Zahnrad (ab 1.8.0, gemeinsamer Baustein `PebsLeiste`)

- Regel des Nutzers für alle peBs-Karten (30.12.2026, Muster: peBs FRITZ!Box-Infos 1.14.0): Erklärungen stehen nur hinter
  einem Fragezeichen, Einstellungen nur hinter einem Zahnrad – beide rechts außen in einer schmalen Zeile über der Karte.
  Nur die Zeichen öffnen (nicht die Zeile, kein Pfeil nach unten). Der Bereich geht direkt darunter auf: Erklärungen grün
  umrandet, Einstellungen blau (`#1976d2`), Kopf- und Fußzeile in der Rahmenfarbe mit Pfeil nach oben, beide schließen auf
  ganzer Breite. Abschnitte der Erklärungen als kräftige Balken: „Zu den Einstellungen“ (nur solange sie offen sind),
  „Zum Reiter …“ (nur der gerade offene Reiter – nicht überall dieselbe Hilfe), „Allgemein“.
- Baustein `PebsLeiste` (Block „Fragezeichen und Zahnrad (gleich in allen peBs-Karten)“, Vorlage: peBs-ha-update-ueberwachung (ab 1.3.0)) –
  unverändert übernehmen. Er hält Zeile und Bereiche in einem eigenen Knoten (`#pl`) und setzt ihn nach jedem Zeichnen an
  den Anfang des Schattenbaums: `PebsLeiste.zeichnen(this, { hilfe, einst, einstHilfe, geaendert, neu })` direkt nach
  dem Zeichnen, vor dem Anbinden der Klicks. Offen/zu: `PebsLeiste.offen(karte, name)`, `PebsLeiste.oeffnen(…)`.
- peBs Menü-Zahlen (ab 2.14.0): `pebsEinstellungenPlatz()` gibt `PebsLeiste.platz(this)` zurück – bei offenen
  Einstellungen `#pl-mz`, sonst `null`. Dort stehen die Schalter „Im Menü mitzählen“; Menü-Zahlen zeigt für die Karte kein
  eigenes Zahnrad mehr. Hat die Karte keine eigenen Einstellungen, zeigt sie das Zahnrad nur, wenn Menü-Zahlen nachfragt.
- In dieser Karte:
  - `this._einst` ist jetzt ein Zugriff auf `PebsLeiste` (offen/zu); `_einstHtml()` steht im blauen Bereich, das Zahnrad in der Kopfzeile der Karte gibt es nicht mehr. Erklärungen aus `_einstHtml()` stehen bei offenen Einstellungen als „Zu den Einstellungen“ hinter dem Fragezeichen.
  - `_darstellen` sammelt alle `_hilfe`-Blöcke in `this._plTeile` (Paare aus Schlüssel und HTML): `allgemein` steht unter „Allgemein“, der Rest unter dem Abschnitt zur offenen Ansicht bzw. zum offenen Reiter.
- Auf- und Zuklappen: gemeinsamer Baustein `PebsKlappen` (unverändert aus peBs News 1.10.0), eingebunden mit
  `PebsKlappen.anbinden(shadowRoot)` – Doppelpfeil rechts an jeder aufklappbaren Zeile, ganze Zeile antippbar, Zeile
  „Zuklappen“ am Ende; ausnehmen mit `data-pebs-klapp="aus"`. Keine eigene `summary::after`-Gestaltung in der Karte.
- Neue Erklärungen weiter mit `_hilfe(…)` im betroffenen Reiter schreiben – sie landen von selbst hinter dem Fragezeichen.
  Nicht wieder unten in den Reiter oder als eigenen Reiter „Hilfe“/„Einstellungen“ bauen.
- Geprüft am 30.12.2026 im Test-Browser (echtes Chrome mit nachgebautem Home Assistant: Fragezeichen, Reiterwechsel,
  Zuklappen, Platz für Menü-Zahlen übersteht das Neuzeichnen); im echten Home Assistant vom Nutzer noch nicht angesehen.

### Zeilenfarben, Version in der Kopfzeile (ab 1.8.1, Baustein `PebsLeiste` wie in peBs-ha-youtube 1.26.5)

- Aufklappbare Zeilen im grünen und blauen Bereich hinterlegt (`--pl-zeile` grau, `--pl-zeile-offen` hellgrün/hellblau, oben und „Zuklappen“ unten) und schmaler.
- Im blauen Bereich keine Trennlinien (`section`, `hr`) und kein Leerraum vor den Überschriften-Balken.
- Versionsnummer rechts in der Kopfzeile: Getter `pebsVersion` der Karte (oder `version` an `PebsLeiste.zeichnen`); eigene Versionszeilen in Erklärungen/Einstellungen entfernt.

## Kleines Fragezeichen am Abschnitt (ab 1.9.0)

- Wunsch des Nutzers (31.12.2026, Regel für alle peBs-Karten, Vorbild peBs Assistent 1.113.0): Die Erklärung zu einem
  einzelnen Abschnitt oder Kasten steht nicht oben hinter dem großen Fragezeichen, sondern hinter einem kleinen grünen
  Fragezeichen rechts in der Überschrift des Abschnitts. Hinter dem großen Fragezeichen bleibt, was die ganze Karte, einen
  ganzen Reiter oder die Einstellungen erklärt.
- Baustein in der Karte: `_hilfeK(key, titel, punkte, nachsatz)` → `{ knopf, text }` (gleich in allen Karten mit diesem
  Umbau; Stil `.hk-knopf`, `.hk-text`, `.hk-zu`, `.hk-kopf`). `knopf` gehört in die Überschrift, `text` direkt darunter.
  Auf und zu geht ohne Neuzeichnen (ein Klick-Hörer an der Wurzel, Attribut `data-hk`); offen bleibt über `_hkOffen`
  auch nach dem Neuzeichnen. Kein Knopf in einen `<button>` setzen.
- Hier: in den Einstellungen „Quellen“ (`herein`); die Erklärung der Ansicht „Tests“ (`tests`) gilt für die ganze Ansicht und bleibt hinter dem großen Fragezeichen.
- Neue Abschnitte mit eigener Erklärung genauso bauen, nicht mit `_hilfe(…)`.
- Geprüft am 31.12.2026: Baustein für sich im Test-Browser (öffnen, schließen, Neuzeichnen, 40 px Tippfläche), die Karte
  selbst nur mit `node --check` und den Tests – nicht im Bild und nicht im echten Home Assistant.

## Sprung direkt zum Eintrag im peBs Assistenten (ab 1.10.0)

- Vorhaben des Nutzers (31.12.2026/1.1.2027): Fragen stehen nur im Persönlichen Assistenten, ein Tipp in der Karte
  springt direkt zur Entscheidung (peBs Assistent ab 1.114.0, Parameter `eintrag`). Hier: In den Einzelheiten eines
  Befunds ohne Person steht „Im Berater entscheiden“ (`entscheiden|befund:<id>` → `_a_entscheiden(eintrag)`, Gruppe
  `person`, Kennung wie in `logik.entscheidungen`). Der Sammel-Hinweis „Ohne Zuordnung“ springt weiter zur Gruppe.
  Die Personen-Chips bleiben (nachträglich ändern = Korrektur).


## Aufklappen statt Springen, Doppelpfeil an jeder Zeile (ab 1.11.0)

- Regeln des Nutzers (2.1.2027) für alle peBs-Karten: (1) „So wenig wie möglich rumspringen“ – was er antippt, öffnet sich
  genau dort als aufklappender Bereich; springen darf nur der Weg in den Persönlichen Berater. (2) Jede aufklappbare Zeile
  hat rechts einen Doppelpfeil (kein einfacher Pfeil links – der sieht aus wie ein Haken), reagiert auf ganzer Breite und
  hat unten eine Zeile „Zuklappen“, ebenfalls auf ganzer Breite.
- Baustein `PebsKlappen` (Stand 02.01.2027, gleich in allen Karten) kann das auch für Bereiche mit eigenem Verfahren:
  `${PebsKlappen.kopf(offen)}` in die Zeile oben (`kopf(offen, true)` mit dem Wort „aufklappen“, `kopf(offen, false, true)`,
  wenn der Inhalt in derselben Zeile steckt), `${PebsKlappen.fuss('data-aktion="…"')}` ans Ende mit denselben data-Angaben,
  `${PebsKlappen.kopfKlein(offen)}` an kleine Knöpfe. Keine eigenen `mdi:chevron-up/down` mehr in solche Zeilen.
- Baustein `PebsEinblenden` („An Ort und Stelle aufklappen“, gleich in allen Karten): `PebsEinblenden.fuer(this)` mit `.aktionen` (wer
  bekommt den Doppelpfeil) und `.orte`; beim Antippen `.umschalten(el, () => html)`, nach jedem Zeichnen und vor dem Anbinden der
  Klicks `.zeichnen()`, beim Wechsel des Reiters `.leeren()`.
- `_befundHtml(b, immer)`: `immer` = eingeblendet und ganz offen.

## Volle Breite

Regel des Nutzers (30.12.2026) für alle peBs-Karten: Die Karte nutzt immer die ganze Breite, passend zum Gerät. Keine feste
Höchstbreite (`max-width` in Pixeln) und kein `margin: 0 auto` am äußeren Rahmen (`:host`, `ha-card`, äußerster Behälter); begrenzt
werden dürfen nur Teile im Inneren. Steht eine Karte allein auf einer Ansicht, gehört sie in eine Ansicht vom Typ `panel`.
In der Karte hinter dem Fragezeichen erklärt („Volle Breite“).

## „Befund ansehen“ an Ort und Stelle (ab 1.12.0)

- `_a_dokAnsehen` zeigt den Befund in der gemeinsamen Ansicht des Assistenten (`ansehen` mit `dokument`), statt dorthin zu springen;
  ohne sie wie bisher der Sprung. Feld `sprung` → Knopf „Im Assistenten“ in der Ansicht (ab Assistent 1.127.0).

## Rückweg aus dem peBs Assistenten (Erklärung ab 1.12.1)

- Regel des Nutzers vom 2.1.2027 für alle peBs-Karten: Ein Sprung in den Berater endet genau beim Eintrag, „Zurück zu …“ und die
  Zurück-Geste führen wieder an dieselbe Stelle hier – ist der Eintrag dort erledigt, zum nächsten.
- Das macht allein `pebs-rueckweg.js` im Repo peBs-ha-assistent (ab 1.126.0, Abschnitt „Sprung direkt zum Eintrag“ in dessen
  CLAUDE.md); hier ist dafür kein Code nötig. Voraussetzung: Der Knopf trägt die Kennung in einem `data-`Merkmal, und dieselbe geht
  als `eintrag` an `oeffnen`. Neue Felder für Reiter oder Filter dort in `FELDER` aufnehmen oder in `pebsZustand()` nennen.
- Erklärt hinter dem Fragezeichen („Sprung in den Berater – und genau dorthin zurück“); `werkzeuge/karten_pruefen.py` prüft das.
