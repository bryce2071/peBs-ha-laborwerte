# peBs Laborwerte

Home-Assistant-Integration: **je Person die neuesten Laborwerte aus allen Befunden** – jeder Wert mit dem Datum der
Abnahme, dem Referenzbereich des Labors und den früheren Werten. Kommt ein neuerer Wert – auch nur ein einzelner –,
ersetzt er den alten in der Tabelle; alle anderen Werte bleiben mit ihrem eigenen Datum stehen.

> **Start von Home Assistant (ab 1.6.1):** Neu geholt wird erst, wenn Home Assistant fertig gestartet ist – so hält das
> Einlesen den Start nicht auf. Ein paar Minuten danach ist alles aktuell.

## Woher die Befunde kommen

| Quelle | Was | Wie |
|---|---|---|
| **peBs Assistent** (ab 1.74.0) | Laborbefunde (auch Arztbriefe mit Laborwerten), die im Assistenten hochgeladen werden oder über „00 Eingang“, Mail oder direkt über Paperless hereinkommen | Claude liest bei der Auswertung jeden Wert (Feld `labor`); Dienst `pebs_assistent.labor_belege` |
| **Ältere Befunde** | im Assistenten schon ausgewertet, bevor es diese Integration gab, oder nur in Paperless | Karte › Zahnrad › „Jetzt nachholen“ (Dienst `nachholen` → `pebs_assistent.labor_nachholen`) – je Schub 6 Aufträge „Werte lesen“ (`art: labor`); Claude liest sie mit der nächsten geplanten Aufgabe, der nächste Schub folgt von selbst, bis alle da sind |
| **Neu lesen** | ein Befund, den Claude falsch oder unsicher gelesen hat | „Claude neu lesen lassen“ (Dienst `nachlesen`) – mit den Seitenbildern aus Paperless |

Für Claude kostet das nichts extra: Es ist dieselbe geplante Aufgabe, die im Assistenten die Dokumente auswertet (keine
KI-Aufrufe aus Home Assistant). Die Regeln für Claude stehen im Assistenten (`logik.LABOR_ANLEITUNG`) und kommen mit den
Daten – die bekannten Werte dafür liefert diese Integration (Dienst `namen`), damit Claude einen Wert, den es schon gibt,
genau so schreibt.

## So wird gerechnet

- **Gleicher Wert** = gleicher Schlüssel: Name ohne Groß-/Kleinschreibung, Umlaute, Leer- und Satzzeichen und ohne
  Material („im Serum“, „(EDTA)“), bekannte Schreibweisen vereinheitlicht (Glucose/Glukose, GPT/ALT, TSH basal/TSH,
  25-OH-Vitamin D/Vitamin D …). „im Urin“ bleibt ein eigener Wert, ebenso ein Wert in einer anderen Einheit
  („HbA1c (IFCC)“ in mmol/mol neben „HbA1c“ in %). Von Hand: zusammenführen, umbenennen, wieder trennen – gilt auch für
  künftige Befunde.
- **Neuester Stand** = spätestes Abnahmedatum (Datum des Werts, sonst des Befunds); am selben Tag zählt der zuletzt
  ausgewertete Befund. Ein alter Befund, der später hochgeladen wird, ersetzt also keinen neueren Wert – er steht unter
  „Frühere Werte“. Dieselbe Messung zweimal (Befund doppelt hochgeladen) zählt einmal.
- **↑ / ↓**: die Markierung des Labors (von Claude gelesen), sonst der Vergleich mit dem Referenzbereich. Werte werden
  nie umgerechnet; die Zahl dient nur diesem Vergleich.
- **Person**: von Hand › laut peBs Assistent (dort ebenfalls von Hand wählbar) › von Claude im Befund erkannt › die
  einzige Person im Haushalt. Haushalt = Personen in Home Assistant. Unklare Befunde stehen im Assistenten unter
  „Zu entscheiden“ (Dienste `assistent_offen`, `assistent_entscheiden`); die Wahl gilt dann auch für das Dokument im
  Assistenten (Dienst `pebs_assistent.person`).

## Karte

`custom:pebs-laborwerte-karte` (wird automatisch geladen). Reiter je Person, „Werte“ nach Gruppen (Blutzucker &
Diabetes, Blutbild, Blutfette, Leber, Niere, Schilddrüse …), „Befunde“ mit allen Werten je Befund, Suche, Filter
„Auffällige“, Erklärungen zugeklappt. Unter jedem Wert und Befund die gemeinsamen Bausteine aller peBs-Karten
(Kopieren, Teilen, Als Aufgabe, Claude fragen, peBs-Verbund).

```yaml
type: custom:pebs-laborwerte-karte
titel: Laborwerte   # optional
person: Anna        # optional: diese Person zuerst
```

## Standard, Einflüsse, Verlauf und Testvorschläge (ab 1.1.0)

- **Standard** unter jedem Wert: üblicher Bereich für Erwachsene. Die Referenz des Labors hat Vorrang; ↑/↓ richten sich
  weiter nur nach dem Labor. Umgerechnet wird nie – in einer anderen Einheit steht der Standard nur als Text.
- **Aufgeklappt**: Verlaufsdiagramm mit Zielbereich (min/max) und was den Wert beeinflusst, hebt und senkt.
- **Testvorschläge** je Person: fehlt, wieder fällig oder vorhanden – mit Grund, Abstand, wer zahlt und Preis für
  Selbstzahler.

Das Wissen steht mit Quellen in `wissen.py`. Es ist allgemein und ersetzt keine ärztliche Beratung.

## Datenschutz

Laborwerte sind Gesundheitsdaten: Die Dienste sind aus der Oberfläche nur für Administratoren aufrufbar (andere
Integrationen dürfen), der Sensor `sensor.pebs_laborwerte` zeigt nur die Zahl der Werte und Befunde – keine Werte und
keine Angaben je Person. Das Repo enthält nur erfundene Beispiele.

## Dienste

| Dienst | Zweck |
|---|---|
| `daten` | alles für die Karte (nur Antwort) |
| `verbund_korrektur` | ab 1.2.0: Dokument aus dem peBs Assistenten heraus zurücknehmen, ändern oder wieder zählen |
| `aktualisieren` | Befunde und Aufträge jetzt beim Assistenten neu lesen |
| `namen` | bekannte Werte mit Einheit für Claude (nur Antwort) |
| `befund` | Person (`person`, `automatisch`) oder `aus` (nicht mitzählen) |
| `wert` | einen einzelnen Wert ausblenden bzw. wieder zeigen (`befund`, `wert_id`, `aus`) |
| `ziel` | ab 1.5.0: eigenes Ziel (`person`, `key`, `einheit`, `von`, `bis`, `notiz`); beide Grenzen leer = entfernen |
| `zusammenfuehren` | `aktion` zusammen (`von`, `nach`), trennen (`key`), umbenennen (`key`, `name`) |
| `nachholen` | ältere Befunde an Claude geben |
| `nachlesen` | einen Befund mit Seitenbildern neu lesen lassen (`id`, `grund`, `sofort`) |
| `assistent_offen`, `assistent_entscheiden` | „Zu entscheiden“ im peBs Assistenten |
| `verbund_suchen` | peBs-Verbund: Befunde zu `dokument:` und `paperless:` (nur Antwort) |

## Installation

Im Marketplace von Home Assistant dieses Repository hinzufügen (Kategorie Integration), herunterladen, Home Assistant
neu starten und die Integration „peBs Laborwerte“ hinzufügen. Voraussetzung: peBs Assistent ab 1.74.0.

## Lizenz

MIT – siehe [LICENSE](LICENSE).

## Haftungsausschluss

Privates Hobbyprojekt – kostenlos und ohne Gewähr. Die Nutzung erfolgt auf eigene Gefahr; prüfe Ergebnisse und
Einstellungen selbst, bevor du dich darauf verlässt. Kein Medizinprodukt: Standardbereiche, Einflüsse und Testvorschläge sind allgemeine
Informationen und ersetzen keine ärztliche Beratung.

*Private hobby project, provided free of charge and without any warranty – use at your own risk.*
