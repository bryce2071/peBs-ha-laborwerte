"""Allgemeines Wissen zu Laborwerten – ohne Home Assistant und ohne Daten einer Person.

- ``WISSEN``: je Wert der übliche Bereich für Erwachsene (``standard``), was er aussagt, was ihn beeinflusst und was ihn
  hebt oder senkt. Der Referenzbereich des Labors hat immer Vorrang; der Standard ist nur die Einordnung daneben.
- ``TESTS``: Untersuchungen, die sinnvoll sein können – warum, wie oft, wer zahlt und was sie als Selbstzahler kosten.

Bewusst allgemein gehalten: keine Diagnose, keine Dosierungen, nichts zum Absetzen oder Ändern von Medikamenten.
Beim Ändern: Quelle prüfen und ``STAND`` nachziehen.
"""

from __future__ import annotations

from datetime import date
from typing import Any

from .logik import schluessel

STAND = "2026-12"

QUELLEN: dict[str, tuple[str, str]] = {
    "impp": ("Referenzbereiche für Erwachsene (IMPP/AMBOSS)", "https://www.amboss.com/media/de/pdf/laborwertliste"),
    "fette": ("AOK: Blutfettwerte", "https://www.aok.de/pk/magazin/koerper-psyche/herz-und-kreislauf/"
              "blutfettwerte-bedeutung-risiken-und-tipps-zum-ausgleich/"),
    "ukm": ("Uniklinikum Münster: Fettstoffwechselstörungen",
            "https://web.ukm.de/fileadmin/ukminternet/daten/kliniken/medd/07_Ambulanzen/"
            "Patienteninformation__Fettstoffwechselstoerungen_Stand_Maerz_2022_.pdf"),
    "esc": ("ESC/EAS-Leitlinie, Update 2025", "https://link.springer.com/article/10.1007/s12181-026-00795-7"),
    "dmp": ("AOK/DMP Diabetes Typ 1", "https://www.aok.de/gp/fileadmin/user_upload/Arzt_Praxis/Publikationen/"
            "dmp_arzt_info_bv_dmp_diabetes_typ1_2021_07_01.pdf"),
    "kvbw": ("KV Baden-Württemberg: Untersuchungen im DMP Typ 1", "https://www.kvbawue.de/api-file-fetcher?fid=5210"),
    "niere": ("DDG: Nephropathie bei Diabetes", "https://www.ddg.info/fileadmin/user_upload/"
              "DuS_2024_S02_Praxisempfehlungen_Diabetes-und-Nephropatie.pdf"),
    "vitd": ("Verbraucherzentrale/RKI: Vitamin D", "https://www.verbraucherzentrale.de/wissen/lebensmittel/"
             "nahrungsergaenzungsmittel/vitamin-dversorgung-in-deutschland-80200"),
    "metformin": ("AkdÄ: Metformin und Vitamin B12", "https://www.akdae.de/arzneimittelsicherheit/drug-safety-mail/"
                  "newsdetail/drug-safety-mail-2022-34"),
    "checkup": ("G-BA: Gesundheits-Check-up", "https://www.g-ba.de/themen/methodenbewertung/erwachsene/"
                "gesundheitsuntersuchungen/"),
    "preise": ("Preisliste Labor Münster (10/2026)", "https://www.labor-muenster.de/ihr-labor/angebote-fuer/patienten/"
               "preisliste/"),
}

# Gleichbedeutende Einheiten (nach einheit_norm)
_EINHEIT = {"iu/l": "u/l", "ie/l": "u/l", "miu/l": "mu/l", "mie/l": "mu/l", "uiu/ml": "mu/l", "uu/ml": "mu/l",
            "uie/ml": "mu/l", "ng/ml": "ug/l", "pg/ml": "ng/l", "tsd./ul": "/nl", "tsd/ul": "/nl", "10^9/l": "/nl",
            "10^3/ul": "/nl", "mio./ul": "/pl", "mio/ul": "/pl", "10^12/l": "/pl", "10^6/ul": "/pl",
            "mg/gkreatinin": "mg/g", "mg/gkrea": "mg/g", "ml/min/1,73m2": "ml/min", "ml/min/1.73m2": "ml/min",
            "ml/min/1,73m²": "ml/min", "ml/min/1.73m²": "ml/min"}


def einheit_norm(e: Any) -> str:
    s = str(e or "").lower().replace("µ", "u").replace("μ", "u").replace(" ", "")
    return _EINHEIT.get(s, s)


def _w(standard: list[tuple], was: str, einfluss: list[str], heben: list[str], senken: list[str],
       quelle: str = "impp", zusatz: str = "", achtung: str = "", ohne: str = "") -> dict[str, Any]:
    """standard: (Einheit, unten, oben) für alle oder (Einheit, (unten, oben) Männer, (unten, oben) Frauen)."""
    return {"standard": standard, "was": was, "einfluss": einfluss, "heben": heben, "senken": senken,
            "quelle": quelle, "zusatz": zusatz, "achtung": achtung, "ohne": ohne}


_LEBER_SENKEN = ["Alkohol weglassen", "Übergewicht langsam abbauen (hilft bei Fettleber am meisten)",
                 "regelmäßige Bewegung", "Medikamente und Nahrungsergänzung mit der Ärztin durchgehen"]
_NICHT_HEBEN = ["Ein niedriger Wert ist meist ohne Bedeutung – nichts zu tun."]
_BLUTBILD_ARZT = ["Die Ursache klären lassen – gezielt senken lässt sich der Wert nicht."]
_ROT_HEBEN = ["Ursache klären lassen (Eisen, Vitamin B12, Folsäure, Blutverlust, Niere)",
              "bei nachgewiesenem Mangel: Eisen, B12 oder Folsäure nach ärztlicher Anweisung",
              "eisenreich essen (Fleisch, Hülsenfrüchte, Vollkorn) zusammen mit Vitamin C"]
_ROT_SENKEN = ["genug trinken (Flüssigkeitsmangel täuscht hohe Werte vor)", "nicht rauchen",
               "Schlafapnoe und Lungenkrankheiten abklären lassen"]

WISSEN: dict[str, dict[str, Any]] = {
    "hba1c": _w([("%", 4.0, 6.0), ("mmol/mol", 20, 42)], "Durchschnittlicher Blutzucker der letzten 8 bis 12 Wochen.",
                ["Ernährung, Bewegung, Gewicht", "Diabetes-Behandlung (Insulin, Tabletten)", "Cortison und Infekte (höher)",
                 "Blutarmut, Blutverlust, Nierenschwäche und Eisenmangel verfälschen den Wert"],
                ["Nur bei vielen Unterzuckerungen ein Thema: Behandlung ärztlich anpassen lassen."],
                ["weniger schnelle Kohlenhydrate und zuckerhaltige Getränke", "Bewegung, auch kurz nach dem Essen",
                 "Übergewicht abbauen", "Kohlenhydrate, Insulin- bzw. Pumpeneinstellung mit der Diabetespraxis besprechen"],
                "dmp", "Bei Diabetes gilt ein eigenes Ziel: oft um 6,5–7,5 %, bei Typ 1 höchstens 7,5 % ohne "
                "problematische Unterzuckerungen.", "Mit Insulin nicht zu schnell oder zu tief senken – Gefahr der Unterzuckerung."),
    "glukose": _w([("mg/dl", 55, 100), ("mmol/l", 3.1, 5.6)], "Blutzucker im Moment der Blutabnahme (Standard gilt nüchtern).",
                  ["letzte Mahlzeit und Getränke", "Insulin und Diabetes-Tabletten", "Stress, Infekte, schlechter Schlaf",
                   "Cortison (auch als Spritze) erhöht deutlich", "Bewegung (senkt)"],
                  ["Unter 70 mg/dl mit Diabetes: sofort schnelle Kohlenhydrate (Traubenzucker, Saft), nachmessen",
                   "häufige niedrige Werte ärztlich besprechen"],
                  ["Bewegung", "weniger schnelle Kohlenhydrate", "Übergewicht abbauen",
                   "bei Diabetes: Korrektur nach dem eigenen Behandlungsplan"], "impp",
                  "Bei Diabetes sagen HbA1c und die Zeit im Zielbereich mehr als ein einzelner Laborwert."),
    "cholesterin": _w([("mg/dl", None, 190), ("mmol/l", None, 4.9)], "Summe aller Cholesterin-Anteile; wichtiger ist LDL.",
                      ["Veranlagung", "gesättigte Fette", "Schilddrüsenunterfunktion (höher)", "Cholesterinsenker (niedriger)"],
                      _NICHT_HEBEN, ["siehe LDL-Cholesterin"], "fette"),
    "ldlcholesterin": _w([("mg/dl", None, 116), ("mmol/l", None, 3.0)],
                         "Das Cholesterin, das sich in den Gefäßen ablagert – wichtigster Fettwert für Herz und Gefäße.",
                         ["Veranlagung (großer Anteil)", "gesättigte Fette und Transfette", "Übergewicht, Bewegungsmangel",
                          "Schilddrüsenunterfunktion (höher)", "Cholesterinsenker (niedriger)"], _NICHT_HEBEN,
                         ["Butter, Wurst, fettes Fleisch und Kokosfett durch Raps-, Olivenöl und Nüsse ersetzen",
                          "mehr lösliche Ballaststoffe (Hafer, Hülsenfrüchte, Flohsamen)", "Übergewicht abbauen, nicht rauchen",
                          "reicht das nicht: Medikamente (z. B. Statin) ärztlich besprechen"], "ukm",
                         "Das Ziel hängt vom Risiko ab: niedrig unter 116, hoch unter 70, sehr hoch (z. B. nach Herzinfarkt) "
                         "unter 55 mg/dl. Diabetes zählt oft als hohes Risiko – das eigene Ziel ärztlich festlegen."),
    "hdlcholesterin": _w([("mg/dl", (40, None), (50, None)), ("mmol/l", (1.0, None), (1.3, None))],
                         "Transportiert Cholesterin zurück zur Leber.",
                         ["Veranlagung", "Bewegung (höher)", "Rauchen, Übergewicht, hohe Triglyzeride (niedriger)",
                          "schlecht eingestellter Diabetes (niedriger)"],
                         ["regelmäßiger Ausdauersport (Radfahren, zügig gehen, schwimmen)", "nicht rauchen",
                          "Übergewicht abbauen", "pflanzliche Öle, Nüsse und Fisch statt tierischer Fette",
                          "erhöhte Triglyzeride senken – HDL steigt dann oft mit"],
                         ["Senken ist nicht nötig; sehr hohe Werte ärztlich einordnen lassen."], "fette",
                         "HDL ist vor allem ein Risikohinweis – behandelt wird LDL. Manche Labore nennen strengere Grenzen."),
    "triglyceride": _w([("mg/dl", None, 150), ("mmol/l", None, 1.7)], "Nahrungs- und Speicherfette im Blut.",
                       ["letzte Mahlzeit (nüchtern messen!)", "Alkohol, Zucker, Weißmehl, Süßgetränke", "Übergewicht",
                        "erhöhter Blutzucker", "Veranlagung", "Cortison, manche Blutdruckmittel und Hormone"], _NICHT_HEBEN,
                       ["Alkohol weglassen – wirkt oft am schnellsten", "Zucker, Säfte und Weißmehl stark reduzieren",
                        "schon einige Kilo weniger Gewicht helfen", "Ausdauerbewegung", "Blutzucker gut einstellen",
                        "ein- bis zweimal pro Woche fetter Seefisch"], "fette",
                       "Über 500 mg/dl zeitnah, über 1000 mg/dl sofort ärztlich abklären (Gefahr für die Bauchspeicheldrüse)."),
    "lpa": _w([("mg/dl", None, 50), ("nmol/l", None, 120)], "Vererbter Risikofaktor für Herz und Gefäße.",
              ["fast nur Veranlagung – ändert sich im Leben kaum", "Nierenkrankheit, Wechseljahre"], _NICHT_HEBEN,
              ["Lebensstil ändert ihn kaum. Bei hohem Wert LDL, Blutdruck und Blutzucker umso besser einstellen."], "ukm"),
    "gpt": _w([("u/l", (None, 45), (None, 35))], "Leberenzym – steigt, wenn Leberzellen gereizt sind.",
              ["Fettleber, Übergewicht, Alkohol", "Medikamente (z. B. Schmerzmittel, Statine)", "Virusinfekte"],
              _NICHT_HEBEN, _LEBER_SENKEN),
    "got": _w([("u/l", (None, 35), (None, 30))], "Enzym aus Leber und Muskeln.",
              ["Leberreizung, Alkohol", "harter Sport in den Tagen davor", "Medikamente"], _NICHT_HEBEN,
              _LEBER_SENKEN + ["2–3 Tage vor der Abnahme kein harter Sport"]),
    "ggt": _w([("u/l", (None, 55), (None, 38))], "Leberenzym – reagiert empfindlich auf Alkohol und Gallestau.",
              ["Alkohol", "Fettleber, Übergewicht", "Gallensteine", "Medikamente"], _NICHT_HEBEN, _LEBER_SENKEN),
    "alkalischephosphatase": _w([("u/l", (40, 130), (35, 105))], "Enzym aus Galle und Knochen.",
                                ["Gallestau", "Knochenumbau, Vitamin-D-Mangel", "Wachstum (Jugendliche deutlich höher)"],
                                ["Selten bedeutsam; Zink- oder Magnesiummangel und Schilddrüse prüfen lassen."],
                                ["Ursache klären lassen (Galle oder Knochen)", "Vitamin-D-Mangel ausgleichen"]),
    "bilirubin": _w([("mg/dl", None, 1.1), ("umol/l", None, 19)], "Abbauprodukt des roten Blutfarbstoffs.",
                    ["Fasten und Infekte (höher)", "Gilbert-Meulengracht (harmlose Veranlagung)", "Leber, Galle, Blutzerfall"],
                    _NICHT_HEBEN, ["nicht lange fasten, genug trinken", "deutlich erhöht oder gelbe Augen: ärztlich abklären"]),
    "ldh": _w([("u/l", 120, 240)], "Unspezifisches Zellenzym.",
              ["harter Sport", "Transport oder Lagerung der Probe (oft falsch hoch)", "Leber, Blutzerfall, Infekte"],
              _NICHT_HEBEN, ["Wert wiederholen lassen, vorher kein harter Sport", "bleibt er hoch: Ursache klären lassen"]),
    "ck": _w([("u/l", (None, 170), (None, 145))], "Muskelenzym.",
             ["Sport, Muskelkater, Spritzen in den Muskel", "viel Muskelmasse", "Statine", "Schilddrüsenunterfunktion"],
             _NICHT_HEBEN, ["3–5 Tage vor der Abnahme kein Krafttraining, dann neu messen",
                            "bei Muskelschmerzen mit Statin: bald ärztlich melden, nicht selbst absetzen"]),
    "kreatinin": _w([("mg/dl", (None, 1.1), (None, 0.9)), ("umol/l", (None, 100), (None, 80))],
                    "Abfallstoff aus den Muskeln, den die Niere ausscheidet.",
                    ["Nierenfunktion", "Muskelmasse, viel Fleisch, Kreatin (höher)", "zu wenig getrunken"],
                    ["Niedrig ist meist harmlos (wenig Muskelmasse) – Krafttraining baut Muskeln auf."],
                    ["genug trinken", "Schmerzmittel wie Ibuprofen und Diclofenac meiden",
                     "Blutdruck und Blutzucker gut einstellen", "kein Kreatinpulver vor der Messung"]),
    "egfr": _w([("ml/min", 60, None)], "Geschätzte Filterleistung der Niere.",
               ["Alter (sinkt langsam)", "Blutdruck, Blutzucker", "Flüssigkeitsmangel", "Schmerzmittel (NSAR)"],
               ["Blutdruck und Blutzucker gut einstellen", "Ibuprofen und Diclofenac meiden", "genug trinken, nicht rauchen",
                "nierenschützende Medikamente ärztlich besprechen"], ["Senken ist nicht nötig."], "niere",
               "Ab 90 normal, 60–89 leicht vermindert; unter 60 über drei Monate gilt als Nierenschwäche."),
    "albuminkreatininquotientimurin": _w([("mg/g", None, 30)], "Frühestes Zeichen, dass die Niere Eiweiß durchlässt.",
                                         ["Blutzucker und Blutdruck", "Harnwegsinfekt, Fieber, harter Sport am Vortag (falsch hoch)"],
                                         _NICHT_HEBEN,
                                         ["erhöhten Wert erst 2-mal bestätigen lassen", "Blutdruck und Blutzucker gut einstellen",
                                          "nicht rauchen, weniger Salz", "nierenschützende Medikamente ärztlich besprechen"], "niere"),
    "albuminimurin": _w([("mg/l", None, 20)], "Eiweiß im Urin; genauer ist der Quotient mit Kreatinin.",
                        ["Trinkmenge", "Harnwegsinfekt, Fieber, Sport", "Blutdruck, Blutzucker"], _NICHT_HEBEN,
                        ["wie beim Albumin/Kreatinin-Quotienten"], "niere"),
    "kreatininimurin": _w([], "Hilfswert, um die Trinkmenge herauszurechnen.", ["Trinkmenge", "Muskelmasse"],
                          ["Nichts zu tun."], ["Nichts zu tun."], "niere", ohne="kein eigenes Ziel (Hilfswert für den Quotienten)"),
    "harnsaeure": _w([("mg/dl", (3.6, 8.2), (2.3, 6.1))], "Abbauprodukt von Purinen; hohe Werte können Gicht auslösen.",
                     ["Fleisch, Innereien, Meeresfrüchte", "Bier, Alkohol, Fruchtzucker", "Übergewicht, Fasten",
                      "Entwässerungsmittel"], _NICHT_HEBEN,
                     ["Bier und Süßgetränke weglassen", "weniger Fleisch und Innereien", "genug trinken, langsam abnehmen"],
                     zusatz="Mit Gicht gilt meist ein Ziel unter 6 mg/dl."),
    "haemoglobin": _w([("g/dl", (13.6, 17.2), (12.0, 15.0))], "Roter Blutfarbstoff, trägt den Sauerstoff.",
                      ["Eisen, Vitamin B12, Folsäure", "Blutverlust", "Trinkmenge", "Rauchen, Höhe (höher)", "Nierenschwäche"],
                      _ROT_HEBEN, _ROT_SENKEN),
    "haematokrit": _w([("%", (39, 49), (33, 43))], "Anteil der Blutzellen am Blut.",
                      ["Trinkmenge", "wie Hämoglobin", "SGLT2-Hemmer (etwas höher)"], _ROT_HEBEN, _ROT_SENKEN),
    "erythrozyten": _w([("/pl", (4.3, 5.9), (3.5, 5.0))], "Zahl der roten Blutkörperchen.",
                       ["Eisen, B12, Folsäure", "Trinkmenge", "Rauchen"], _ROT_HEBEN, _ROT_SENKEN),
    "leukozyten": _w([("/nl", 4.0, 10.0)], "Weiße Blutkörperchen – Abwehr.",
                     ["Infekte", "Cortison, Rauchen, Stress (höher)", "Virusinfekte, manche Medikamente (niedriger)"],
                     ["nach einem Infekt in einigen Wochen wiederholen", "bleibt er niedrig: ärztlich abklären"],
                     ["nicht rauchen", "nach Infekt oder Cortison wiederholen lassen"]),
    "thrombozyten": _w([("/nl", 150, 400)], "Blutplättchen – Gerinnung.",
                       ["Infekte, Entzündung, Eisenmangel (höher)", "Medikamente, Alkohol, Leber (niedriger)",
                        "Verklumpen im EDTA-Röhrchen (falsch niedrig)"],
                       ["im Citrat-Röhrchen nachmessen lassen", "Alkohol weglassen", "Ursache klären lassen"], _BLUTBILD_ARZT),
    "mcv": _w([("fl", 81, 100)], "Größe der roten Blutkörperchen.",
              ["Eisenmangel (kleiner)", "B12-/Folsäuremangel, Alkohol, Schilddrüse (größer)"],
              ["Eisenmangel prüfen und ausgleichen lassen"], ["B12 und Folsäure prüfen lassen", "Alkohol weglassen"]),
    "mch": _w([("pg", 27, 34)], "Blutfarbstoff je rotem Blutkörperchen.",
              ["Eisenmangel (niedriger)", "B12-/Folsäuremangel (höher)"],
              ["Eisenmangel prüfen und ausgleichen lassen"], ["B12 und Folsäure prüfen lassen"]),
    "mchc": _w([("g/dl", 32, 36)], "Konzentration des Blutfarbstoffs in den Zellen.",
               ["Eisenmangel (niedriger)", "Messung und Lagerung der Probe"],
               ["Eisenmangel prüfen und ausgleichen lassen"], ["meist messtechnisch – wiederholen lassen"]),
    "gesamthbfuerhba1c": _w([], "Hilfswert, mit dem das Labor den HbA1c berechnet.", ["wie Hämoglobin"], ["Nichts zu tun."],
                            ["Nichts zu tun."], ohne="kein eigenes Ziel (Hilfswert für den HbA1c)"),
    "makrozytaereerythrozyten": _w([], "Anteil besonders großer roter Blutkörperchen.",
                                   ["B12-/Folsäuremangel, Alkohol"], ["Nichts zu tun."], ["B12 und Folsäure prüfen lassen"],
                                   ohne="kein allgemeiner Standard – je Gerät verschieden"),
    "mikrozytaereerythrozyten": _w([], "Anteil besonders kleiner roter Blutkörperchen.", ["Eisenmangel, Veranlagung"],
                                   ["Nichts zu tun."], ["Eisenmangel prüfen lassen"],
                                   ohne="kein allgemeiner Standard – je Gerät verschieden"),
    "ferritin": _w([("ug/l", (30, 284), (15, 186))], "Eisenspeicher.",
                   ["Ernährung, Blutverlust, Blutspenden", "Entzündung, Leber, Alkohol (täuscht hohe Werte vor)"],
                   ["Ursache klären lassen (Blutverlust, Aufnahme)", "Fleisch, Hülsenfrüchte, Vollkorn mit Vitamin C; "
                    "Kaffee und Tee mit Abstand", "Eisentabletten nur bei nachgewiesenem Mangel"],
                   ["CRP mitbestimmen (Entzündung?)", "kein Eisen einnehmen, Alkohol weglassen",
                    "bleibt er hoch: Transferrinsättigung und Leber prüfen lassen"]),
    "eisen": _w([("ug/dl", 45, 160)], "Schwankt stark über den Tag; Ferritin sagt mehr.", ["Tageszeit, Mahlzeiten", "Entzündung"],
                ["siehe Ferritin"], ["siehe Ferritin"]),
    "tsh": _w([("mu/l", 0.4, 4.0)], "Steuerhormon der Schilddrüse – hoch bedeutet eher Unterfunktion, niedrig Überfunktion.",
              ["Tageszeit (morgens höher)", "Schilddrüsenhormone, Jod", "Biotin (Haar-/Nagelpräparate) verfälscht",
               "Cortison, akute Krankheit"],
              ["Dosis von Schilddrüsenhormonen ärztlich prüfen lassen"],
              ["ärztlich mit fT4 und Antikörpern abklären", "Schilddrüsentabletten nüchtern und regelmäßig nehmen",
               "Biotin 2–3 Tage vor der Abnahme pausieren"]),
    "ft3": _w([("ng/l", 2.0, 4.4), ("pmol/l", 3.1, 6.8)], "Aktives Schilddrüsenhormon.",
              ["Schilddrüse", "schwere Krankheit, Fasten (niedriger)", "Biotin verfälscht"],
              ["ärztlich mit TSH beurteilen lassen"], ["ärztlich mit TSH beurteilen lassen"]),
    "ft4": _w([("ng/dl", 0.8, 1.8), ("pmol/l", 10, 23)], "Speicherform des Schilddrüsenhormons.",
              ["Schilddrüse", "Tablette vor der Abnahme (höher)", "Biotin verfälscht"],
              ["ärztlich mit TSH beurteilen lassen"],
              ["Schilddrüsentablette erst nach der Abnahme nehmen", "ärztlich mit TSH beurteilen lassen"]),
    "vitamind": _w([("ug/l", 20, 50), ("nmol/l", 50, 125)], "Vitamin-D-Speicher.",
                   ["Sonne und Jahreszeit (im Winter niedriger)", "Alter, dunkle Haut, Übergewicht", "Präparate"],
                   ["April bis September regelmäßig kurz ins Freie, ohne Sonnenbrand", "fetter Seefisch, Eier, Pilze",
                    "Präparat bei Mangel – Verbraucherzentrale: ohne ärztlichen Rat höchstens 20 µg (800 IE) am Tag"],
                   ["Präparate pausieren und ärztlich besprechen – zu viel schadet den Nieren"], "vitd"),
    "vitaminb12": _w([("ng/l", 200, 900), ("pmol/l", 148, 664)], "Wichtig für Nerven und Blutbildung.",
                     ["vegane Ernährung", "Metformin und Magensäureblocker (niedriger)", "Aufnahmestörung im Darm"],
                     ["Fleisch, Fisch, Milch, Eier", "bei Mangel oder veganer Ernährung ein Präparat"],
                     ["ohne Präparat hohe Werte ärztlich abklären"], "metformin"),
    "crp": _w([("mg/dl", None, 0.5), ("mg/l", None, 5)], "Entzündungswert.",
              ["Infekte, Verletzungen, Zahnfleischentzündung", "Übergewicht, Rauchen (leicht höher)"], _NICHT_HEBEN,
              ["Infekt auskurieren und nach 2–4 Wochen wiederholen", "nicht rauchen, abnehmen, Zähne prüfen lassen"]),
    "kalium": _w([("mmol/l", 3.6, 5.2)], "Wichtig für Herzrhythmus und Muskeln.",
                 ["Entwässerungsmittel, Durchfall, Insulin (niedriger)", "Nierenschwäche, Blutdruckmittel (höher)",
                  "schwierige Blutabnahme (falsch hoch)"],
                 ["Obst, Gemüse, Kartoffeln, Nüsse", "Medikamente ärztlich prüfen lassen"],
                 ["Wert sofort kontrollieren lassen", "keine Kalium- oder Diätsalz-Produkte"],
                 achtung="Deutliche Abweichungen sind für das Herz gefährlich – umgehend ärztlich klären."),
    "natrium": _w([("mmol/l", 135, 145)], "Wasser- und Salzhaushalt.", ["Trinkmenge", "Entwässerungsmittel", "hoher Blutzucker"],
                  ["ärztlich klären – oft Medikamente oder zu viel Wasser"], ["genug trinken"]),
    "calcium": _w([("mg/dl", 8.8, 10.6), ("mmol/l", 2.2, 2.65)], "Knochen, Muskeln, Nerven.",
                  ["Vitamin D, Nebenschilddrüse", "Eiweiß im Blut"], ["Vitamin D prüfen lassen", "Milchprodukte, calciumreiches Wasser"],
                  ["Vitamin-D- und Calciumpräparate ärztlich prüfen lassen"]),
    "magnesium": _w([("mg/dl", (1.8, 2.6), (1.9, 2.5)), ("mmol/l", (0.73, 1.06), (0.77, 1.03))], "Muskeln, Nerven, Herzrhythmus.",
                    ["Diabetes, Entwässerungsmittel, Magensäureblocker, Alkohol (niedriger)"],
                    ["Nüsse, Vollkorn, Hülsenfrüchte", "Präparat bei Mangel; mit Nierenschwäche nur nach Rücksprache"],
                    ["Magnesiumpräparate weglassen, Niere prüfen lassen"]),
}

# Andere Schlüssel für denselben Wert (nur für das Wissen – die Schlüssel der Werte selbst bleiben, wie sie sind)
ALIAS: dict[str, str] = {
    "gotasat": "got", "gotastasat": "got", "gptalat": "gpt", "gptaltalat": "gpt", "bilirubingesamt": "bilirubin",
    "gesamtbilirubin": "bilirubin", "hba1cifcc": "hba1c", "glukosenuechtern": "glukose", "glukoseimplasma": "glukose",
    "lipoproteina": "lpa", "lipoproteinalpa": "lpa", "lpalipoproteina": "lpa", "creatinkinase": "ck", "kreatinkinase": "ck",
    "ckgesamt": "ck", "cknac": "ck", "albuminkreatininquotient": "albuminkreatininquotientimurin",
    "albuminkreatininratio": "albuminkreatininquotientimurin", "uacr": "albuminkreatininquotientimurin",
    "acr": "albuminkreatininquotientimurin", "mikroalbumin": "albuminimurin", "mikroalbuminimurin": "albuminimurin",
    "calciumgesamt": "calcium",
    "apolipoproteinb": "apob", "apolipoproteinb100": "apob", "holotranscobalamin": "holotc", "aktivesvitaminb12": "holotc",
    "vitaminb12aktivholotranscobalamin": "holotc", "transglutaminaseigaantikoerper": "transglutaminaseiga",
    "transglutaminaseigaak": "transglutaminaseiga", "ttgiga": "transglutaminaseiga", "tpoantikoerper": "tpoak",
    "tpoakmak": "tpoak", "antitpo": "tpoak",
}


def wissen_schluessel(eintrag: dict[str, Any]) -> str:
    """Kanonischer Schlüssel eines Werts: über den Schlüssel, den Anzeigenamen und die Namen in den Befunden."""
    kandidaten = [str(eintrag.get("key") or "")]
    kandidaten += [schluessel(n) for n in [eintrag.get("name"), *(eintrag.get("namen") or [])] if n]
    for k in kandidaten:
        k = ALIAS.get(k, k)
        if k in WISSEN:
            return k
    return ALIAS.get(kandidaten[0], kandidaten[0])


def _zahl(x: float) -> str:
    return f"{x:g}".replace(".", ",")


def bereich_text(unten: float | None, oben: float | None) -> str:
    if unten is not None and oben is not None:
        return f"{_zahl(unten)}–{_zahl(oben)}"
    if oben is not None:
        return f"unter {_zahl(oben)}"
    return f"ab {_zahl(unten)}" if unten is not None else ""


_ANZEIGE = {"ug/l": "µg/l", "ug/dl": "µg/dl", "umol/l": "µmol/l", "u/l": "U/l", "mu/l": "mU/l"}


def standard_fuer(w: dict[str, Any], einheit: Any) -> dict[str, Any]:
    """Standardbereich in der Einheit des Werts: {text, unten, oben}. Unterscheidet er sich nach Geschlecht, stehen beide
    im Text und die Grenzen bleiben leer (das Geschlecht ist nicht bekannt). In einer anderen Einheit wird nie
    umgerechnet – dann nur als Text mit seiner Einheit."""
    if not w["standard"]:
        return {"text": w["ohne"], "unten": None, "oben": None}
    n = einheit_norm(einheit)
    treffer = next((s for s in w["standard"] if s[0] == n), None)
    s = treffer or w["standard"][0]
    e = str(einheit or "").strip() if treffer else _ANZEIGE.get(s[0], s[0])
    if isinstance(s[1], tuple):
        return {"text": f"Männer {bereich_text(*s[1])}, Frauen {bereich_text(*s[2])} {e}".strip(), "unten": None, "oben": None}
    return {"text": f"{bereich_text(s[1], s[2])} {e}".strip(),
            "unten": s[1] if treffer else None, "oben": s[2] if treffer else None}


def quelle(key: str) -> dict[str, str]:
    name, url = QUELLEN[key]
    return {"name": name, "url": url}


def wissen_fuer(eintrag: dict[str, Any]) -> dict[str, Any] | None:
    """Alles, was die Karte zu einem Wert zeigt – None, wenn nichts hinterlegt ist."""
    w = WISSEN.get(wissen_schluessel(eintrag))
    if w is None:
        return None
    return {"standard": standard_fuer(w, eintrag.get("einheit")), "quelle": quelle(w["quelle"]),
            **{k: w[k] for k in ("was", "einfluss", "heben", "senken", "zusatz", "achtung")}}


# ---------------------------------------------------------------- Welche Tests noch sinnvoll sein können

# Preise: Selbstzahler je Untersuchung, 1,0- bis 1,15-facher GOÄ-Satz laut veröffentlichten Preislisten mehrerer Labore
# (2026). Ohne ärztlichen Auftrag kommen 19 % Mehrwertsteuer dazu.
BLUTABNAHME = (4.19, 5.36)
MWST = 1.19
TEST_GRUPPEN = (
    {"key": "regel", "name": "Regelmäßig bei Diabetes", "icon": "mdi:calendar-sync-outline",
     "text": "Gehört zur normalen Diabetes-Betreuung. Die Krankenkasse zahlt."},
    {"key": "einmal", "name": "Einmal im Leben", "icon": "mdi:numeric-1-circle-outline",
     "text": "Ändert sich kaum – eine Messung genügt."},
    {"key": "anlass", "name": "Nur mit Anlass", "icon": "mdi:help-circle-outline",
     "text": "Ohne Beschwerden oder Risiko bringt der Test meist nichts. Mit Anlass zahlt in der Regel die Kasse."},
)


def _t(key: str, gruppe: str, name: str, werte: tuple[str, ...], preis: tuple[float, float], monate: int, oft: str,
       warum: str, zahlt: str, quelle_key: str) -> dict[str, Any]:
    return {"key": key, "gruppe": gruppe, "name": name, "werte": werte, "preis": preis, "monate": monate, "oft": oft,
            "warum": warum, "zahlt": zahlt, "quelle": quelle_key}


_KASSE = "Krankenkasse (Diabetes-Programm bzw. ärztlicher Auftrag)"
_ANLASS = "Krankenkasse bei ärztlichem Anlass, sonst selbst"
TESTS: tuple[dict[str, Any], ...] = (
    _t("hba1c", "regel", "HbA1c", ("hba1c",), (11.66, 13.41), 6, "alle 3 bis 6 Monate",
       "Zeigt, wie gut der Blutzucker über Monate eingestellt war.", _KASSE, "kvbw"),
    _t("uacr", "regel", "Albumin/Kreatinin im Urin", ("albuminkreatininquotientimurin",), (11.07, 12.73), 12, "jährlich",
       "Findet Nierenschäden früher als jeder Blutwert – dann lassen sie sich noch gut bremsen.", _KASSE, "kvbw"),
    _t("egfr", "regel", "Kreatinin mit eGFR", ("egfr", "kreatinin"), (2.33, 2.68), 12, "jährlich",
       "Filterleistung der Niere; wichtig auch für die Dosis vieler Medikamente.", _KASSE, "kvbw"),
    _t("lipide", "regel", "Blutfette (Cholesterin, LDL, HDL, Triglyzeride)", ("ldlcholesterin", "triglyceride"),
       (9.32, 10.72), 12, "jährlich",
       "Diabetes erhöht das Risiko für Herz und Gefäße; LDL ist der wichtigste beeinflussbare Wert.",
       _KASSE + "; ohne Diabetes ab 35 alle drei Jahre im Check-up", "checkup"),
    _t("lpa", "einmal", "Lipoprotein(a)", ("lpa",), (17.49, 20.11), 0, "einmal",
       "Vererbter Risikofaktor, den kein anderer Wert zeigt. Die europäische Leitlinie empfiehlt eine Messung im Leben. "
       "Ein hoher Wert heißt: LDL und Blutdruck strenger einstellen.", _ANLASS, "esc"),
    _t("apob", "anlass", "Apolipoprotein B", ("apob",), (11.66, 13.41), 0, "bei Bedarf",
       "Zählt die gefäßschädlichen Teilchen; genauer als LDL bei Diabetes, Übergewicht oder hohen Triglyzeriden. "
       "Kostenlose Näherung: Gesamtcholesterin minus HDL (Non-HDL), Ziel höchstens 30 mg/dl über dem LDL-Ziel.", _ANLASS, "esc"),
    _t("b12", "anlass", "Vitamin B12 bzw. Holo-TC", ("vitaminb12", "holotc"), (14.57, 32.18), 0, "bei Bedarf",
       "Sinnvoll mit Metformin, Magensäureblockern, veganer Ernährung, Kribbeln in den Füßen oder Blutarmut – ein Mangel "
       "wird leicht mit Nervenschäden durch Diabetes verwechselt.", _ANLASS, "metformin"),
    _t("schilddruese", "anlass", "TSH (Schilddrüse)", ("tsh",), (14.57, 16.76), 0, "bei Beschwerden",
       "Typ-1-Diabetes tritt öfter zusammen mit Schilddrüsenkrankheiten auf. Für Erwachsene bei Anzeichen wie Müdigkeit oder "
       "Gewichtsänderung, bei Kindern mit Typ 1 alle ein bis zwei Jahre.", _ANLASS, "dmp"),
    _t("tpo", "anlass", "TPO-Antikörper", ("tpoak",), (26.23, 30.16), 0, "einmal, wenn TSH auffällig ist",
       "Klärt, ob eine Autoimmunkrankheit (Hashimoto) dahintersteckt. Ohne auffälliges TSH unnötig.", _ANLASS, "dmp"),
    _t("zoeliakie", "anlass", "Zöliakie (Transglutaminase-IgA mit Gesamt-IgA)", ("transglutaminaseiga",),
       (34.97, 40.21), 0, "bei Beschwerden",
       "Zöliakie ist bei Typ-1-Diabetes häufiger. Für Erwachsene bei Durchfall, Eisenmangel oder unerklärlichen "
       "Unterzuckerungen; vorher nicht glutenfrei essen, sonst wird der Test falsch negativ.", _ANLASS, "dmp"),
    _t("cystatin", "anlass", "Cystatin C", ("cystatinc",), (11.66, 13.41), 0, "bei Bedarf",
       "Genauere Nierenfunktion, wenn die eGFR grenzwertig ist oder viel bzw. wenig Muskelmasse sie verfälscht.",
       _ANLASS, "niere"),
    _t("ferritin", "anlass", "Ferritin (Eisenspeicher)", ("ferritin",), (14.57, 16.76), 0, "bei Bedarf",
       "Bei Müdigkeit, Haarausfall, Blutarmut oder starker Regelblutung. Eisenmangel verfälscht auch den HbA1c.",
       _ANLASS, "preise"),
    _t("magnesium", "anlass", "Kalium und Magnesium", ("kalium", "magnesium"), (4.08, 7.26), 0, "bei Bedarf",
       "Mit Entwässerungs- oder Blutdruckmitteln, bei Wadenkrämpfen oder Herzstolpern.", _ANLASS, "preise"),
    _t("harnsaeure", "anlass", "Harnsäure", ("harnsaeure",), (2.33, 2.68), 0, "bei Beschwerden",
       "Bei Gelenkschmerzen (Gicht) oder Nierensteinen.", _ANLASS, "preise"),
    _t("vitamind", "anlass", "Vitamin D (25-OH)", ("vitamind",), (27.98, 32.18), 0, "bei Risiko",
       "Bei Osteoporose, Nieren- oder Darmkrankheit oder wer kaum ins Freie kommt. Ohne Risiko bringt der Test wenig.",
       _ANLASS, "vitd"),
    _t("cpeptid", "anlass", "C-Peptid", ("cpeptid",), (18.65, 32.18), 0, "einmal, bei unklarem Diabetes-Typ",
       "Zeigt, ob der Körper noch eigenes Insulin bildet. Nur nötig, wenn Typ 1 oder 2 unklar ist.", _ANLASS, "preise"),
)


def _monate_zwischen(iso: str, heute: date) -> int:
    try:
        d = date.fromisoformat(iso[:10])
    except ValueError:
        return 0
    return (heute.year - d.year) * 12 + heute.month - d.month - (1 if heute.day < d.day else 0)


def tests_fuer(werte: list[dict[str, Any]], heute: date) -> list[dict[str, Any]]:
    """Testvorschläge für eine Person. stand: „fehlt“ (kein Wert da), „faellig“ (älter als der übliche Abstand) oder
    „da“. Maßgeblich ist das älteste der neuesten Daten der zugehörigen Werte, soweit vorhanden."""
    letzte: dict[str, str] = {}
    for e in werte:
        k = wissen_schluessel(e)
        letzte[k] = max(letzte.get(k, ""), str(e.get("datum") or ""))
    aus = []
    for t in TESTS:
        daten = [letzte[k] for k in t["werte"] if letzte.get(k)]
        letzter = min(daten) if daten else ""
        stand = "fehlt" if not letzter else (
            "faellig" if t["monate"] and _monate_zwischen(letzter, heute) >= t["monate"] else "da")
        aus.append({**{k: t[k] for k in ("key", "gruppe", "name", "oft", "warum", "zahlt")}, "preis": list(t["preis"]),
                    "letzter": letzter, "stand": stand, "quelle": quelle(t["quelle"])})
    return aus


def daten_ergaenzen(berechnet: dict[str, Any], heute: date) -> dict[str, Any]:
    """Teile für „daten“: Wissen je Schlüssel und Einheit einmal, Vorschläge je Person."""
    wissen: dict[str, Any] = {}
    for liste in berechnet["werte"].values():
        for e in liste:
            k = f"{e['key']}|{e.get('einheit') or ''}"
            if k not in wissen and (w := wissen_fuer(e)):
                wissen[k] = w
    return {"wissen": wissen, "wissen_stand": STAND,
            "tests": {p: tests_fuer(liste, heute) for p, liste in berechnet["werte"].items() if p},
            "test_gruppen": list(TEST_GRUPPEN), "blutabnahme": list(BLUTABNAHME), "mwst": MWST,
            "preis_quelle": quelle("preise")}
