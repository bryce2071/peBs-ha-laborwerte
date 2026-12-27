"""Reine Logik für peBs Laborwerte – ohne Home Assistant (testbar mit ``python -m pytest tests``).

Laborbefunde kommen vom peBs Assistenten: Claude liest bei der Auswertung eines Laborbefunds jeden Wert (Feld „labor“
mit name, wert wie gedruckt, einheit, referenz, markierung, datum); ältere Befunde aus Paperless und Befunde, die Claude
neu lesen soll, kommen über „Werte lesen“. Hier wird daraus je Person die Tabelle mit dem **neuesten Stand jedes
Werts**:

- Gleicher Wert = gleicher Schlüssel (``schluessel``: Name klein, ohne Umlaute, Leer- und Satzzeichen, mit bekannten
  Schreibweisen wie Glucose/Glukose). Von Hand lassen sich zwei Werte zusammenführen oder umbenennen
  (``sp["namen"]``) – das gilt dann auch für alle künftigen Befunde.
- Es zählt das Abnahmedatum (Datum des Werts, sonst des Befunds) – nicht, wann der Befund hochgeladen wurde. Ein älterer
  Befund, der später kommt, ersetzt einen neueren Wert also nicht; er steht dann unter „Frühere Werte“.
- Werte werden nie umgerechnet: Es steht da, was das Labor gedruckt hat. Die Zahl (``zahl_lesen``) dient nur dazu, mit
  dem Referenzbereich zu vergleichen, wenn das Labor den Wert nicht selbst markiert hat.
"""

from __future__ import annotations

from datetime import date
import re
from typing import Any

from .const import (
    DOPPELT_ANTEIL,
    DOPPELT_GLEICH,
    DOPPELT_WERTE,
    GRUPPEN,
    MAX_FRUEHER,
    MAX_NAMEN_FUER_CLAUDE,
    MAX_WERTE_JE_BEFUND,
    ZU_ENTSCHEIDEN_MAX,
)

_LEER = re.compile(r"\s+")
_UMLAUTE = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss", "µ": "u", "μ": "u", "γ": "gamma",
                          "α": "alpha", "β": "beta"})
# Angaben zum Material oder zur Methode, die nicht zum Namen gehören („im Serum“, „(EDTA)“) – „im Urin“ bleibt
_MATERIAL = re.compile(r"\s*\((?:serum|plasma|edta|edta-blut|citrat|citratplasma|vollblut|venoes|venös|kapillaer|"
                       r"kapillär|heparin|heparinplasma|nuechtern)\)|\s+(?:im|i\.)\s*(?:serum|plasma|vollblut)\b",
                       re.IGNORECASE)
_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,59}$")

# Gleiche Werte, andere Schreibweise (nach dem Vereinheitlichen durch _roh_schluessel). Nur eindeutige Fälle – was nicht
# dasteht, führt man in der Karte von Hand zusammen.
SYNONYME: dict[str, str] = {
    "glucose": "glukose", "blutglukose": "glukose", "blutzucker": "glukose",
    "glucosenuechtern": "glukosenuechtern", "nuechternglukose": "glukosenuechtern",
    "nuechternglucose": "glukosenuechtern", "nuechternblutzucker": "glukosenuechtern",
    "hba1cdcct": "hba1c", "haemoglobina1c": "hba1c", "hba1cngsp": "hba1c",
    "creatinin": "kreatinin", "kreatininenzymatisch": "kreatinin",
    "tshbasal": "tsh", "thyreotropin": "tsh",
    "freiest4": "ft4", "freiesthyroxin": "ft4", "ft4freiesthyroxin": "ft4",
    "freiest3": "ft3", "freiestrijodthyronin": "ft3",
    "hb": "haemoglobin", "hgb": "haemoglobin", "hamoglobin": "haemoglobin",
    "hk": "haematokrit", "hkt": "haematokrit", "hct": "haematokrit", "hamatokrit": "haematokrit",
    "leukocyten": "leukozyten", "leuko": "leukozyten", "wbc": "leukozyten",
    "thrombocyten": "thrombozyten", "thrombo": "thrombozyten", "plt": "thrombozyten",
    "erythrocyten": "erythrozyten", "ery": "erythrozyten", "rbc": "erythrozyten",
    "creaktivesprotein": "crp", "creaktivesproteincrp": "crp", "crpcreaktivesprotein": "crp",
    "alt": "gpt", "alat": "gpt", "gptalt": "gpt", "altgpt": "gpt",
    "ast": "got", "asat": "got", "gotast": "got", "astgot": "got",
    "gammagt": "ggt", "gammaglutamyltransferase": "ggt", "ygt": "ggt",
    "ap": "alkalischephosphatase", "alkphosphatase": "alkalischephosphatase",
    "harnsaeurinsaeure": "harnsaeure", "urat": "harnsaeure",
    "gfr": "egfr", "egfrckdepi": "egfr", "gfrckdepi": "egfr", "egfrmdrd": "egfr", "gfrmdrd": "egfr",
    "vitamind3": "vitamind", "25ohvitamind": "vitamind", "25ohd": "vitamind", "vitamind25oh": "vitamind",
    "25hydroxyvitamind": "vitamind", "25ohvitamind3": "vitamind",
    "kalzium": "calcium", "triglyzeride": "triglyceride", "triglyceride": "triglyceride",
    "gesamtcholesterin": "cholesterin", "cholesteringesamt": "cholesterin",
    "hdl": "hdlcholesterin", "ldl": "ldlcholesterin",
    "vitaminb12": "vitaminb12", "cobalamin": "vitaminb12", "b12": "vitaminb12",
    "quickwert": "quick", "thromboplastinzeit": "quick", "inrwert": "inr",
}


# ---------------------------------------------------------------- Grundbausteine

def txt(wert: Any, laenge: int = 200) -> str:
    """Einzeiliger, gekürzter Text ohne Steuerzeichen."""
    if wert is None or isinstance(wert, (dict, list)):
        return ""
    return _LEER.sub(" ", str(wert)).strip()[:laenge].rstrip()


def datum_iso(wert: Any, heute: date | None = None) -> str:
    """JJJJ-MM-TT aus JJJJ-MM-TT (auch mit Uhrzeit) oder TT.MM.JJJJ; "" bei Unsinn."""
    s = txt(wert, 40)
    if m := re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", s):
        j, mo, t = int(m[1]), int(m[2]), int(m[3])
    elif m := re.match(r"^(\d{1,2})\.(\d{1,2})\.(\d{4})$", s):
        t, mo, j = int(m[1]), int(m[2]), int(m[3])
    else:
        return ""
    try:
        tag = date(j, mo, t)
    except ValueError:
        return ""
    heute = heute or date.today()
    if tag.year < 1950 or tag > date(heute.year + 1, 12, 31):
        return ""
    return tag.isoformat()


def datum_de(iso: str) -> str:
    s = str(iso or "")[:10]
    return f"{s[8:10]}.{s[5:7]}.{s[:4]}" if len(s) == 10 else s


def kennung_sauber(wert: Any) -> str:
    """Kennung eines Befunds (d… aus dem Assistenten, p<Paperless> aus „Werte lesen“) – "" bei Unsinn."""
    s = txt(wert, 60).lower()
    return s if _ID.match(s) else ""


def _vergleich_text(s: str) -> str:
    s = txt(s, 80).lower().translate(_UMLAUTE)
    return _LEER.sub(" ", re.sub(r"[^a-z0-9 ]+", " ", s)).strip()


def _roh_schluessel(name: Any) -> str:
    s = _MATERIAL.sub("", txt(name, 80))
    return re.sub(r"[^a-z0-9]+", "", s.lower().translate(_UMLAUTE))


def schluessel(name: Any) -> str:
    """Schlüssel eines Werts: Name ohne Groß-/Kleinschreibung, Umlaute, Leer- und Satzzeichen und ohne Material
    („im Serum“), bekannte Schreibweisen vereinheitlicht. „HbA1c“ und „HbA1c (IFCC)“ bleiben verschieden."""
    s = _roh_schluessel(name)
    return SYNONYME.get(s, s)


def zahl_lesen(wert: Any) -> tuple[float | None, str]:
    """Zahl aus einem Laborwert, wie er gedruckt ist: „6,8“, „1.234,5“, „<0,5“, „> 90“, „-2,1“ → (Zahl, Vergleich).

    Vergleich ist „<“, „>“ oder „“. Ein einzelner Punkt gilt als Dezimalpunkt („4.5“ = 4,5) – Referenzbereiche werden
    genauso gelesen, der Vergleich mit ihnen stimmt also auch bei „12.000“. Text („negativ“, „++“) → (None, "")."""
    if isinstance(wert, bool) or wert is None:
        return None, ""
    if isinstance(wert, (int, float)):
        return float(wert), ""
    s = txt(wert, 40).replace("−", "-").replace("–", "-").replace(" ", "")
    vergleich = ""
    if m := re.match(r"^(<=|>=|≤|≥|<|>|kleiner|unter|bis|groesser|größer|über|ueber)", s, re.IGNORECASE):
        vergleich = "<" if m[1].lower() in ("<", "<=", "≤", "kleiner", "unter", "bis") else ">"
        s = s[m.end():].lstrip("=")
    m = re.match(r"^([+-]?)(\d+(?:[.,]\d+)*)", s)
    if not m:
        return None, ""
    zahl = m[2]
    if "," in zahl:
        zahl = zahl.replace(".", "").replace(",", ".")
    elif zahl.count(".") > 1:
        zahl = zahl.replace(".", "")
    try:
        x = float(zahl)
    except ValueError:
        return None, ""
    if m[1] == "-":
        x = -x
    return (round(x, 6), vergleich) if abs(x) < 1e9 else (None, "")


_ZAHL = r"[+-]?\d+(?:[.,]\d+)*"


def referenz_lesen(wert: Any) -> tuple[float | None, float | None]:
    """Referenzbereich wie gedruckt → (unten, oben): „4,0–6,0“, „4.0 - 6.0“, „<200“, „bis 5“, „> 60“, „ab 60“.

    Unlesbares (Text wie „negativ“, mehrere Bereiche) → (None, None)."""
    s = txt(wert, 60).lower().replace("−", "-").replace("–", "-").replace("—", "-").replace(" bis ", "-")
    s = s.replace("≤", "<").replace("≥", ">")
    if m := re.match(rf"^\s*(?:<=?|kleiner(?: als)?|unter|bis)\s*({_ZAHL})", s):
        return None, zahl_lesen(m[1])[0]
    if m := re.match(rf"^\s*(?:>=?|größer(?: als)?|groesser(?: als)?|über|ueber|ab)\s*({_ZAHL})", s):
        return zahl_lesen(m[1])[0], None
    if m := re.match(rf"^\s*({_ZAHL})\s*-\s*({_ZAHL})", s):
        unten, oben = zahl_lesen(m[1])[0], zahl_lesen(m[2])[0]
        if unten is not None and oben is not None and unten <= oben:
            return unten, oben
    return None, None


def markierung_bestimmen(zahl: float | None, vergleich: str, unten: float | None, oben: float | None,
                         markierung: str = "") -> str:
    """„hoch“, „niedrig“ oder „“: die Markierung des Labors (von Claude gelesen) zählt zuerst, sonst der Vergleich mit
    dem Referenzbereich. „<0,5“ ist nie zu hoch, „>90“ nie zu niedrig."""
    if markierung in ("hoch", "niedrig"):
        return markierung
    if zahl is None:
        return ""
    if oben is not None and zahl > oben and vergleich != "<":
        return "hoch"
    if unten is not None and zahl < unten and vergleich != ">":
        return "niedrig"
    return ""


def gruppe_von(key: str) -> str:
    """Gruppe für die Tabelle (const.GRUPPEN) – die erste, deren Wortteil im Schlüssel steckt; kurze Wortteile (bis
    3 Zeichen) nur am Anfang oder Ende."""
    for g in GRUPPEN:
        for teil in g["teile"]:
            if key == teil or (len(teil) > 3 and teil in key) or key.startswith(teil) or key.endswith(teil):
                return g["key"]
    return "sonstiges"


def person_angleichen(name: Any, haushalt: list[str]) -> str:
    """Name aus dem Befund (bzw. von Claude) an die Personen in Home Assistant angleichen: gleicher Name, gleicher
    Vorname („Peter Muster“ → „Peter“), „Muster, Peter“. Passt keiner eindeutig, bleibt der Name, wie er ist."""
    n = txt(name, 60)
    if not n:
        return ""
    if "," in n:  # „Nachname, Vorname“
        nach, _, vor = n.partition(",")
        n2 = f"{vor.strip()} {nach.strip()}".strip()
    else:
        n2 = n
    k = _vergleich_text(n2)
    for h in haushalt:
        if _vergleich_text(h) == k:
            return h
    woerter = k.split()
    if woerter:
        treffer = [h for h in haushalt if _vergleich_text(h).split()[:1] == woerter[:1]]
        if len(treffer) == 1:
            return treffer[0]
        treffer = [h for h in haushalt if woerter[0] in _vergleich_text(h).split()]
        if len(treffer) == 1:
            return treffer[0]
    return n


# ---------------------------------------------------------------- Speicher

def speicher_leer() -> dict[str, Any]:
    return {"befunde": {}, "hand": {}, "namen": {}, "lesen": {}, "nachholen": {}, "entschieden": {},
            "einstellungen": {}, "verschieden": {}, "ziele": {}}


def speicher_sauber(roh: Any) -> dict[str, Any]:
    """Gespeicherte Daten prüfen (fehlende Teile ergänzen, Kaputtes weglassen)."""
    sp = speicher_leer()
    if not isinstance(roh, dict):
        return sp
    for teil in sp:
        if isinstance(roh.get(teil), dict):
            sp[teil] = roh[teil]
    sp["befunde"] = {k: b for k, b in sp["befunde"].items()
                     if kennung_sauber(k) == k and isinstance(b, dict) and isinstance(b.get("werte"), list)}
    sp["namen"] = {k: v for k, v in sp["namen"].items() if isinstance(v, dict) and k}
    sp["hand"] = {k: v for k, v in sp["hand"].items() if isinstance(v, dict)}
    sp["ziele"] = {p: {k: z for k, z in x.items() if isinstance(z, dict)} for p, x in sp["ziele"].items()
                   if p and isinstance(x, dict)}
    return sp


# ---------------------------------------------------------------- Befunde übernehmen

def befund_sauber(labor: Any, meta: dict[str, Any] | None = None, heute: date | None = None
                  ) -> tuple[dict[str, Any] | None, list[str]]:
    """Feld „labor“ aus dem peBs Assistenten bzw. aus „Werte lesen“ prüfen. Rückgabe (Befund oder None, Hinweise).

    Befund: datum (Abnahme, sonst Datum des Dokuments), labor, fuer (Person laut Claude), werte [{name, wert, einheit,
    referenz, markierung, datum?}], sicherheit, hinweis. Werte ohne Namen oder ohne Wert fallen weg."""
    meta = meta or {}
    if not isinstance(labor, dict):
        return None, ["„labor“ ist kein Objekt."]
    hinweise: list[str] = []
    werte: list[dict[str, Any]] = []
    for x in labor.get("werte") or []:
        if not isinstance(x, dict):
            continue
        name, wert = txt(x.get("name"), 80), txt(x.get("wert"), 40)
        if not name or not wert or not schluessel(name):
            continue
        if len(werte) >= MAX_WERTE_JE_BEFUND:
            hinweise.append(f"Mehr als {MAX_WERTE_JE_BEFUND} Werte – der Rest fehlt.")
            break
        markierung = txt(x.get("markierung"), 12).lower()
        w: dict[str, Any] = {"name": name, "wert": wert, "einheit": txt(x.get("einheit"), 24),
                             "referenz": txt(x.get("referenz"), 48),
                             "markierung": markierung if markierung in ("hoch", "niedrig") else ""}
        if d := datum_iso(x.get("datum"), heute):
            w["datum"] = d
        werte.append(w)
    if not werte:
        return None, hinweise + ["Keine lesbaren Werte."]
    sicherheit = txt(labor.get("sicherheit"), 10).lower()
    befund = {
        "datum": datum_iso(labor.get("datum"), heute) or datum_iso(meta.get("datum"), heute),
        "labor": txt(labor.get("labor"), 80), "fuer": txt(labor.get("fuer"), 60), "werte": werte,
        "sicherheit": sicherheit if sicherheit in ("hoch", "mittel", "niedrig") else "",
        "hinweis": txt(labor.get("hinweis"), 300),
    }
    if not befund["datum"]:
        hinweise.append("Kein Datum – der Befund zählt erst, wenn ein Datum da ist.")
    return befund, hinweise


def _vergleichbar(b: dict[str, Any]) -> Any:
    return (b.get("datum"), b.get("labor"), b.get("fuer"), b.get("person"), b.get("titel"), b.get("werte"),
            b.get("paperless_id"), b.get("dok"), b.get("abgeschlossen"))


def befund_uebernehmen(sp: dict[str, Any], bid: str, labor: Any, meta: dict[str, Any],
                       heute: date | None = None) -> tuple[str, list[str]]:
    """Einen Befund speichern (neu oder erneuert). meta: quelle (assistent | lesen), dok, paperless_id, titel, person
    (laut Assistent, auch von Hand dort), stand, datum (des Dokuments). Rückgabe (neu | geaendert | gleich | fehler,
    Hinweise)."""
    befund, hinweise = befund_sauber(labor, meta, heute)
    if befund is None:
        return "fehler", hinweise
    pid = meta.get("paperless_id")
    neu = {
        "id": bid, "quelle": txt(meta.get("quelle"), 20) or "assistent", "dok": kennung_sauber(meta.get("dok")),
        "paperless_id": pid if isinstance(pid, int) and not isinstance(pid, bool) and pid > 0 else None,
        "titel": txt(meta.get("titel"), 120), "person": txt(meta.get("person"), 60),
        "stand": txt(meta.get("stand"), 40), "abgeschlossen": bool(meta.get("abgeschlossen")), **befund,
    }
    alt = sp["befunde"].get(bid)
    if alt is not None and _vergleichbar(alt) == _vergleichbar(neu):
        if alt.get("stand") != neu["stand"]:
            alt["stand"] = neu["stand"]
        return "gleich", hinweise
    sp["befunde"][bid] = neu
    return ("geaendert" if alt is not None else "neu"), hinweise


def doppelte_entfernen(sp: dict[str, Any]) -> int:
    """Ein Befund aus „Werte lesen“ (p<Paperless-Kennung>) fällt weg, sobald dasselbe Paperless-Dokument als
    ausgewerteter Befund aus dem Assistenten da ist (z. B. später über den Altbestand ausgewertet)."""
    aus_assistent = {b.get("paperless_id") for b in sp["befunde"].values()
                     if b.get("quelle") == "assistent" and b.get("paperless_id")}
    weg = [bid for bid, b in sp["befunde"].items()
           if b.get("quelle") == "lesen" and bid.startswith("p") and b.get("paperless_id") in aus_assistent]
    for bid in weg:
        sp["befunde"].pop(bid, None)
    return len(weg)


# ---------------------------------------------------------------- Doppelte Befunde (ab 1.3.0)

def paar_schluessel(a: str, b: str) -> str:
    return "|".join(sorted((a, b)))


def doppelt_art(sp: dict[str, Any], a: dict[str, Any], b: dict[str, Any]) -> str:
    """Derselbe Laborbefund zweimal? „sicher“, „unsicher“ oder „“. a, b: Befunde aus stand_rechnen. Nur bei gleichem
    Abnahmetag und gleicher Person. Hat einer deutlich mehr Werte, ist es kein Doppel, sondern Teil- und Endbefund –
    gleiche Werte zählen ohnehin nur einmal."""
    if not a["datum"] or a["datum"] != b["datum"] or (a["person"] and b["person"] and a["person"] != b["person"]):
        return ""
    if paar_schluessel(a["id"], b["id"]) in sp["verschieden"]:
        return ""

    def werte(x: dict[str, Any]) -> dict[str, tuple[str, str]]:
        return {f"{wert_schluessel(sp, w['name'])}@{w['datum']}": (_vergleich_text(w["wert"]), _vergleich_text(w["einheit"]))
                for w in x["werte"]}

    wa, wb = werte(a), werte(b)
    beide = wa.keys() & wb.keys()
    if len(beide) < DOPPELT_WERTE or len(beide) < DOPPELT_ANTEIL * max(len(wa), len(wb)):
        return ""
    gleich = sum(1 for k in beide if wa[k] == wb[k])
    labor = {_vergleich_text(x["labor"]) for x in (a, b) if x["labor"]}
    if gleich == len(beide) and len(labor) < 2 and a["person"] == b["person"]:
        return "sicher"
    return "unsicher" if gleich >= DOPPELT_GLEICH * len(beide) else ""


def _doppelt_rang(sp: dict[str, Any], b: dict[str, Any]) -> tuple[Any, ...]:
    h = sp["hand"].get(b["id"]) or {}
    return (not (h.get("person") or h.get("aus_werte")), b["stand"] or "9999", b["id"])


def dubletten_finden(sp: dict[str, Any], befunde: list[dict[str, Any]]) -> list[tuple[str, dict[str, Any], dict[str, Any]]]:
    """(sicher | unsicher, bleibt, doppelt) – es bleibt der ältere bzw. der mit deinen Änderungen."""
    je: dict[str, list[dict[str, Any]]] = {}
    for b in befunde:
        if not b["aus"] and b["datum"] and b["werte"]:
            je.setdefault(b["datum"], []).append(b)
    aus = []
    for liste in je.values():
        liste = sorted(liste, key=lambda b: _doppelt_rang(sp, b))
        weg: set[str] = set()
        for i, a in enumerate(liste):
            for b in liste[i + 1:]:
                if a["id"] not in weg and b["id"] not in weg and (art := doppelt_art(sp, a, b)):
                    aus.append((art, a, b))
                    weg.add(b["id"])
    return aus


def dubletten_aussortieren(sp: dict[str, Any], befunde: list[dict[str, Any]], zeit: str) -> int:
    """Sicher doppelte Befunde zählen von selbst nicht mehr mit – nur eine Meldung. Fehlt der behaltene inzwischen, zählt
    der andere wieder. Rückgabe: wie viele sich geändert haben."""
    n = 0
    for bid, h in sp["hand"].items():
        if h.get("doppelt_von") and bid in sp["befunde"] and h["doppelt_von"] not in sp["befunde"]:
            dublette_weg(h)
            n += 1
    for art, bleibt, b in dubletten_finden(sp, befunde):
        if art == "sicher":
            sp["hand"].setdefault(b["id"], {}).update(aus=True, doppelt_von=bleibt["id"], doppelt_auto=zeit)
            n += 1
    return n


def dublette_weg(h: dict[str, Any]) -> str:
    """Markierung entfernen – Rückgabe: der Befund, der geblieben war."""
    von = str(h.get("doppelt_von") or "")
    for k in ("aus", "doppelt_von", "doppelt_auto", "doppelt_gesehen"):
        h.pop(k, None)
    return von


def _befund_name(b: dict[str, Any]) -> str:
    return "Laborbefund" + (f" {b['labor']}" if b["labor"] else "") + (f" vom {datum_de(b['datum'])}" if b["datum"] else "")


def _dok_felder(b: dict[str, Any]) -> dict[str, Any]:
    return {**({"dokument": b["dok"]} if b["dok"] else {}),
            **({"paperless_id": b["paperless_id"]} if b["paperless_id"] else {})}


def dubletten_meldungen(sp: dict[str, Any], befunde: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Feld meldungen von assistent_offen (peBs Assistent ab 1.91.0) – ohne Werte."""
    aus = []
    for b in befunde:
        h = sp["hand"].get(b["id"]) or {}
        if h.get("doppelt_auto") and h.get("aus") and not h.get("doppelt_gesehen"):
            aus.append({"id": b["id"], "titel": f"{_befund_name(b)} war eine Dublette",
                        "text": f"{b['anzahl']} gleiche Werte · zählt nur noch einmal", "zurueck": True, **_dok_felder(b)})
    return aus[:ZU_ENTSCHEIDEN_MAX]


def dubletten_fragen(sp: dict[str, Any], befunde: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """„Ist das doppelt?“ – beide Befunde direkt unter der Frage, abweichende Werte hervorgehoben."""
    aus = []
    for art, a, b in dubletten_finden(sp, befunde):
        if art != "unsicher":
            continue
        je = [{wert_schluessel(sp, w["name"]): " ".join(x for x in (w["wert"], w["einheit"]) if x) for w in x["werte"]}
              for x in (a, b)]
        namen = {wert_schluessel(sp, w["name"]): w["name"] for x in (b, a) for w in x["werte"]}
        anders = [k for k in namen if _vergleich_text(je[0].get(k, "")) != _vergleich_text(je[1].get(k, ""))]
        paar = [{"titel": titel, "text": " · ".join(t for t in (x["titel"], x["labor"], x["person"]) if t),
                 "angaben": [["Werte", str(x["anzahl"])],
                             *([namen[k], w.get(k) or "fehlt", True] for k in anders[:12])], **_dok_felder(x)}
                for titel, x, w in (("Bleibt bei „Ja“", a, je[0]), ("Zählt bei „Ja“ nicht mehr mit", b, je[1]))]
        aus.append({
            "id": f"doppelt:{a['id']},{b['id']}", "datum": a["datum"], "titel": f"Ist das doppelt? {_befund_name(a)}",
            "unter": f"{a['anzahl']} und {b['anzahl']} Werte vom selben Tag",
            "hinweis": ("Fast alle Werte sind gleich" + (f", {len(anders)} nicht" if anders else "")
                        + ". „Ja“ behält den älteren Befund, „Nein“ lässt beide zählen."),
            "paar": paar,
            "aktionen": [{"key": "ja", "name": "Ja, doppelt", "icon": "mdi:check", "haupt": True},
                         {"key": "nein", "name": "Nein, zwei Befunde", "icon": "mdi:call-split"}],
        })
    return aus[:ZU_ENTSCHEIDEN_MAX]


# ---------------------------------------------------------------- Namen: zusammenführen, umbenennen

def aufloesen(sp: dict[str, Any], key: str) -> str:
    """Schlüssel nach dem Zusammenführen: der Wert, in den er geführt wurde (auch über mehrere Schritte)."""
    gesehen = {key}
    for _ in range(12):
        zu = str((sp["namen"].get(key) or {}).get("zu") or "")
        if not zu or zu in gesehen:
            break
        gesehen.add(zu)
        key = zu
    return key


def wert_schluessel(sp: dict[str, Any], name: Any) -> str:
    return aufloesen(sp, schluessel(name))


def gemessene_schluessel(sp: dict[str, Any]) -> set[str]:
    """Schlüssel aller Namen, unter denen es Messungen gibt (vor dem Zusammenführen)."""
    return {schluessel(w.get("name")) for b in sp["befunde"].values() for w in b.get("werte") or []
            if isinstance(w, dict)}


def wert_id(w: dict[str, Any]) -> str:
    """Kennung eines Werts in seinem Befund (zum Ausblenden): Schlüssel des Namens und Datum."""
    return f"{schluessel(w.get('name'))}@{w.get('datum') or ''}"


def zusammenfuehren(sp: dict[str, Any], von: str, nach: str) -> dict[str, Any]:
    """Wert „von“ gehört zu „nach“ (z. B. „Blutzucker nüchtern“ zu „Glukose nüchtern“) – für alle Personen und alle
    künftigen Befunde."""
    von, nach = txt(von, 80), txt(nach, 80)
    if not von or not nach:
        return {"ok": False, "fehler": "Welche zwei Werte? (von, nach)"}
    ziel = aufloesen(sp, nach)
    if aufloesen(sp, von) == ziel:
        return {"ok": False, "fehler": "Die beiden Werte sind schon einer."}
    if von == ziel:
        return {"ok": False, "fehler": "Ein Wert lässt sich nicht in sich selbst führen."}
    eintrag = dict(sp["namen"].get(von) or {})
    eintrag.pop("name", None)
    eintrag["zu"] = ziel
    sp["namen"][von] = eintrag
    return {"ok": True, "text": "Zusammengeführt – gilt auch für alle künftigen Befunde."}


def trennen(sp: dict[str, Any], key: str) -> dict[str, Any]:
    """Zusammenführen rückgängig: der Wert steht wieder für sich."""
    eintrag = sp["namen"].get(key)
    if not eintrag or not eintrag.get("zu"):
        return {"ok": False, "fehler": "Dieser Wert ist mit keinem anderen zusammengeführt."}
    eintrag.pop("zu", None)
    if not eintrag:
        sp["namen"].pop(key, None)
    return {"ok": True, "text": "Getrennt – der Wert steht wieder für sich."}


def umbenennen(sp: dict[str, Any], key: str, name: Any) -> dict[str, Any]:
    """Anzeigename eines Werts. Damit Claude künftig diesen Namen schreibt und der Wert trotzdem hierher gehört, zeigt
    der Schlüssel des neuen Namens auf den Wert. Leerer Name = wieder der Name aus dem neuesten Befund."""
    key = aufloesen(sp, txt(key, 80))
    if not key:
        return {"ok": False, "fehler": "Welcher Wert?"}
    name = txt(name, 80)
    eintrag = dict(sp["namen"].get(key) or {})
    if not name:
        eintrag.pop("name", None)
        if eintrag:
            sp["namen"][key] = eintrag
        else:
            sp["namen"].pop(key, None)
        return {"ok": True, "text": "Wieder der Name aus dem Befund."}
    neu_key = schluessel(name)
    if not neu_key:
        return {"ok": False, "fehler": "Der Name braucht Buchstaben oder Ziffern."}
    if neu_key != key and aufloesen(sp, neu_key) != key and \
            (aufloesen(sp, neu_key) != neu_key or neu_key in gemessene_schluessel(sp)):
        return {"ok": False, "fehler": f"„{name}“ ist schon ein anderer Wert – dann lieber zusammenführen."}
    eintrag["name"] = name
    sp["namen"][key] = eintrag
    if neu_key != key:
        verweis = dict(sp["namen"].get(neu_key) or {})
        verweis["zu"] = key
        verweis.pop("name", None)
        sp["namen"][neu_key] = verweis
    return {"ok": True, "text": f"Heißt jetzt „{name}“."}


# ---------------------------------------------------------------- Rechnen: neuester Stand je Person und Wert

def befund_person(b: dict[str, Any], hand: dict[str, Any], haushalt: list[str]) -> tuple[str, str]:
    """(Person, woher): von Hand hier › laut Assistent (dort auch von Hand wählbar) › laut Claude im Befund › bei nur
    einer Person im Haushalt diese. woher: hand, assistent, claude, haushalt oder „“ (unklar)."""
    h = hand.get(b["id"]) or {}
    if isinstance(h.get("person"), str):
        return person_angleichen(h["person"], haushalt), "hand"
    if b.get("person"):
        return person_angleichen(b["person"], haushalt), "assistent"
    if b.get("fuer"):
        return person_angleichen(b["fuer"], haushalt), "claude"
    if len(haushalt) == 1:
        return haushalt[0], "haushalt"
    return "", ""


def _messung(b: dict[str, Any], w: dict[str, Any]) -> dict[str, Any]:
    zahl, vergleich = zahl_lesen(w.get("wert"))
    unten, oben = referenz_lesen(w.get("referenz"))
    return {
        "wert": w["wert"], "einheit": w.get("einheit") or "", "referenz": w.get("referenz") or "",
        "zahl": zahl, "vergleich": vergleich, "unten": unten, "oben": oben,
        "markierung": markierung_bestimmen(zahl, vergleich, unten, oben, w.get("markierung") or ""),
        "datum": w.get("datum") or b.get("datum") or "", "befund": b["id"], "labor": b.get("labor") or "",
        "wert_id": wert_id(w), "name": w["name"], "_stand": b.get("stand") or "",
    }


def _gleich(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Dieselbe Messung zweimal (Befund doppelt hochgeladen, Papier und PDF)."""
    return a["datum"] == b["datum"] and _vergleich_text(a["wert"]) == _vergleich_text(b["wert"]) and \
        _vergleich_text(a["einheit"]) == _vergleich_text(b["einheit"])


# ---------------------------------------------------------------- Eigenes Ziel je Person und Wert (ab 1.5.0)

def ziel_setzen(sp: dict[str, Any], person: Any, key: Any, einheit: Any, von: Any, bis: Any, notiz: Any,
                jetzt: str) -> dict[str, Any]:
    """Eigenes Ziel (z. B. mit der Praxis vereinbart). Gilt nur in der Einheit, in der es eingetragen wurde. Die
    Markierung des Labors bleibt, wie sie ist. Beide Grenzen leer = Ziel entfernen."""
    person, key = txt(person, 80), aufloesen(sp, txt(key, 80))
    if not person or not key:
        return {"ok": False, "fehler": "Ein Ziel braucht eine Person und einen Wert."}
    grenzen: list[float | None] = []
    for roh, name in ((von, "Von"), (bis, "Bis")):
        if roh is None or not txt(roh, 40):
            grenzen.append(None)
            continue
        zahl, vergleich = zahl_lesen(roh)
        if zahl is None or vergleich or zahl < 0:
            return {"ok": False, "fehler": f"„{name}“ bitte als einfache Zahl eintragen, z. B. 6,5."}
        grenzen.append(zahl)
    u, o = grenzen
    eigene = {k: z for k, z in (sp["ziele"].get(person) or {}).items() if aufloesen(sp, k) != key}
    if u is None and o is None:
        text = "Eigenes Ziel entfernt – es gilt wieder der Bereich des Labors."
    elif u is not None and o is not None and u >= o:
        return {"ok": False, "fehler": "„Von“ muss kleiner sein als „Bis“."}
    else:
        eigene[key] = {"von": u, "bis": o, "einheit": txt(einheit, 40), "notiz": txt(notiz, 200), "zeit": jetzt}
        text = "Eigenes Ziel gespeichert."
    if eigene:
        sp["ziele"][person] = eigene
    else:
        sp["ziele"].pop(person, None)
    return {"ok": True, "text": text}


def ziel_lage(zahl: float | None, vergleich: str, ziel: dict[str, Any]) -> str:
    """Wo eine Messung zum eigenen Ziel liegt: „im“, „hoch“, „niedrig“ oder „“ (nicht zu sagen, z. B. „<5“ bei Ziel 2–4)."""
    if zahl is None:
        return ""
    u, o = ziel.get("von"), ziel.get("bis")
    if vergleich == "<":
        if u is not None:
            return "niedrig" if zahl <= u else ""
        return "im" if zahl <= o else ""
    if vergleich == ">":
        if o is not None:
            return "hoch" if zahl >= o else ""
        return "im" if zahl >= u else ""
    if o is not None and zahl > o:
        return "hoch"
    return "niedrig" if u is not None and zahl < u else "im"


def ziel_fuer(sp: dict[str, Any], person: str, key: str, messung: dict[str, Any]) -> dict[str, Any] | None:
    """Eigenes Ziel eines Werts mit der Lage der neuesten Messung. passt = False: andere Einheit, nicht vergleichbar."""
    eigene = sp["ziele"].get(person) or {}
    z = eigene.get(key) or next((x for k, x in eigene.items() if aufloesen(sp, k) == key), None)
    if not z or (z.get("von") is None and z.get("bis") is None):
        return None
    passt = _einheit_gleich(z.get("einheit"), messung.get("einheit"))
    return {"von": z.get("von"), "bis": z.get("bis"), "einheit": z.get("einheit") or "", "notiz": z.get("notiz") or "",
            "zeit": z.get("zeit") or "", "passt": passt,
            "lage": ziel_lage(messung.get("zahl"), messung.get("vergleich") or "", z) if passt else ""}


def _einheit_gleich(a: Any, b: Any) -> bool:
    def norm(x: Any) -> str:
        return str(x or "").casefold().replace("μ", "µ").replace(" ", "")
    return norm(a) == norm(b)


def stand_rechnen(sp: dict[str, Any], haushalt: list[str]) -> dict[str, Any]:
    """Je Person die Tabelle: je Wert der neueste (spätestes Abnahmedatum; gleicher Tag: zuletzt ausgewertet) mit den
    früheren darunter. Dazu die Liste der Befunde und eine Übersicht je Person."""
    hand = sp["hand"]
    messungen: dict[tuple[str, str], list[dict[str, Any]]] = {}
    befunde: list[dict[str, Any]] = []
    for b in sp["befunde"].values():
        h = hand.get(b["id"]) or {}
        person, von = befund_person(b, hand, haushalt)
        aus_werte = set(h.get("aus_werte") or [])
        zeile_werte = []
        for w in b.get("werte") or []:
            if not isinstance(w, dict) or not w.get("name") or not w.get("wert"):
                continue
            m = _messung(b, w)
            m["aus"] = m["wert_id"] in aus_werte
            zeile_werte.append({k: m[k] for k in ("wert_id", "name", "wert", "einheit", "referenz", "markierung",
                                                  "datum", "aus")})
            if h.get("aus") or m["aus"] or not m["datum"]:
                continue
            messungen.setdefault((person, wert_schluessel(sp, w["name"])), []).append(m)
        befunde.append({
            "id": b["id"], "quelle": b.get("quelle") or "", "dok": b.get("dok") or "",
            "paperless_id": b.get("paperless_id"), "titel": b.get("titel") or "", "datum": b.get("datum") or "",
            "labor": b.get("labor") or "", "person": person, "person_von": von, "anzahl": len(zeile_werte),
            "aus": bool(h.get("aus")), "doppelt_von": str(h.get("doppelt_von") or "") if h.get("aus") else "",
            "stand": b.get("stand") or "", "sicherheit": b.get("sicherheit") or "",
            "hinweis": b.get("hinweis") or "", "werte": zeile_werte,
        })
    werte: dict[str, list[dict[str, Any]]] = {}
    for (person, key), liste in messungen.items():
        liste.sort(key=lambda m: (m["datum"], m["_stand"]), reverse=True)
        eindeutig: list[dict[str, Any]] = []
        for m in liste:
            if not any(_gleich(m, x) for x in eindeutig):
                eindeutig.append(m)
        neu = eindeutig[0]
        namen = []
        for m in eindeutig:
            if m["name"] not in namen:
                namen.append(m["name"])
        anzeige = txt((sp["namen"].get(key) or {}).get("name"), 80) or neu["name"]
        eintrag = {k: v for k, v in neu.items() if not k.startswith("_")}
        eintrag.update(key=key, name=anzeige, gruppe=gruppe_von(key), namen=namen[:6], anzahl=len(eindeutig),
                       frueher=[{k: m[k] for k in ("wert", "einheit", "referenz", "markierung", "datum", "befund",
                                                     "labor", "wert_id", "zahl", "vergleich")}
                                for m in eindeutig[1:MAX_FRUEHER + 1]])
        if person and (ziel := ziel_fuer(sp, person, key, neu)):
            eintrag["ziel"] = ziel
        werte.setdefault(person, []).append(eintrag)
    reihenfolge = {g["key"]: i for i, g in enumerate(GRUPPEN)}
    for liste in werte.values():
        liste.sort(key=lambda e: (reihenfolge.get(e["gruppe"], 99), _vergleich_text(e["name"])))
    befunde.sort(key=lambda b: (b["datum"], b["stand"]), reverse=True)
    namen_personen = [p for p in haushalt if p in werte or any(b["person"] == p for b in befunde)]
    namen_personen += sorted(p for p in {*werte, *(b["person"] for b in befunde)} if p and p not in namen_personen)
    if "" in werte or any(not b["person"] for b in befunde if not b["aus"]):
        namen_personen.append("")
    personen = []
    for p in namen_personen:
        liste = werte.get(p) or []
        eigene = [b for b in befunde if b["person"] == p and not b["aus"]]
        personen.append({"name": p, "werte": len(liste),
                         "ausserhalb": sum(1 for e in liste if e["markierung"]),
                         "letzter": max((e["datum"] for e in liste), default=""), "befunde": len(eigene)})
    return {"personen": personen, "werte": werte, "befunde": befunde,
            "anzahl": sum(len(x) for x in werte.values()),
            "letzter": max((b["datum"] for b in befunde if not b["aus"]), default="")}


# ---------------------------------------------------------------- Für den peBs Assistenten und den Verbund

def namen_fuer_claude(berechnet: dict[str, Any]) -> list[dict[str, str]]:
    """Bekannte Werte mit Einheit (der neueste Stand aller Personen) – Claude schreibt einen Wert, den es schon gibt,
    genau so, damit der neue den alten ersetzt."""
    gesehen: dict[str, dict[str, str]] = {}
    for liste in (berechnet.get("werte") or {}).values():
        for e in liste:
            gesehen.setdefault(e["key"], {"name": e["name"], "einheit": e["einheit"]})
    return sorted(gesehen.values(), key=lambda x: _vergleich_text(x["name"]))[:MAX_NAMEN_FUER_CLAUDE]


def entscheidungen(berechnet: dict[str, Any], haushalt: list[str], sp: dict[str, Any]) -> list[dict[str, Any]]:
    """„Zu entscheiden“ im peBs Assistenten: Befunde, bei denen unklar ist, für wen sie sind."""
    if len(haushalt) < 2:
        return []
    aus = []
    for b in berechnet.get("befunde") or []:
        if b["aus"] or b["person"] or not b["werte"] or (sp["entschieden"].get(b["id"]) or {}).get("so"):
            continue
        aus.append({
            "id": f"befund:{b['id']}", "datum": b["datum"],
            "titel": "Laborbefund" + (f" {b['labor']}" if b["labor"] else ""),
            "unter": f"{b['anzahl']} Werte" + (f" · {b['titel']}" if b["titel"] else ""),
            "hinweis": ("Für wen ist dieser Laborbefund? Claude konnte es nicht erkennen. Wähle die Person – ihre "
                        "Werte kommen dann in ihre Tabelle in peBs Laborwerte (neuere Werte ersetzen ältere). "
                        "„Nicht mitzählen“ nimmt den Befund heraus (z. B. kein echter Befund). „Dokument anzeigen“ "
                        "zeigt den Befund."),
            **({"dokument": b["dok"]} if b["dok"] else {}),
            **({"paperless_id": b["paperless_id"]} if b["paperless_id"] else {}),
            "felder": [{"key": "person", "name": "Person", "typ": "auswahl", "pflicht": True, "wert": "",
                        "optionen": [{"wert": p, "name": p} for p in haushalt]}],
            "aktionen": [{"key": "person", "name": "Person wählen …", "icon": "mdi:account-outline",
                          "formular": True, "haupt": True},
                         {"key": "aus", "name": "Nicht mitzählen", "icon": "mdi:eye-off-outline",
                          "frage": "Diesen Befund nicht mitzählen?"}],
            "details": [{"id": f"wert:{b['id']}:{i}", "titel": w["name"],
                         "text": " ".join(x for x in (w["wert"], w["einheit"]) if x)
                         + (f" (Ref. {w['referenz']})" if w["referenz"] else "")}
                        for i, w in enumerate(b["werte"][:40])],
            "details_titel": "Werte",
        })
    return aus[:ZU_ENTSCHEIDEN_MAX]


def verbund_bezuege(b: dict[str, Any]) -> list[str]:
    aus = []
    if b.get("dok"):
        aus.append(f"dokument:{b['dok']}")
    elif str(b.get("id") or "").startswith("d"):
        aus.append(f"dokument:{b['id']}")
    if b.get("paperless_id"):
        aus.append(f"paperless:{b['paperless_id']}")
    return aus


def verbund_suchen(berechnet: dict[str, Any], bezuege: Any, karte: str) -> list[dict[str, Any]]:
    """peBs-Verbund: Befunde zu Bezügen anderer Integrationen (dokument:<Kennung im Assistenten>, paperless:<Kennung>).
    Gesundheitsdaten bleiben hier: nur Datum, Labor und Zahl der Werte – keine Werte, keine Person."""
    gesucht = {txt(x, 80) for x in bezuege if txt(x, 80)} if isinstance(bezuege, list) else set()
    treffer = []
    for b in berechnet.get("befunde") or []:
        for bezug in verbund_bezuege(b):
            if bezug not in gesucht:
                continue
            treffer.append({
                "art": "laborbefund", "id": b["id"],
                "titel": "Laborbefund" + (f" {b['labor']}" if b["labor"] else "")
                         + (f" vom {datum_de(b['datum'])}" if b["datum"] else ""),
                "text": f"{b['anzahl']} Werte in peBs Laborwerte" + (" – zählt nicht mit" if b["aus"] else ""),
                "datum": b["datum"], "bezug": bezug, "stark": True,
                "link": {"karte": karte, "parameter": {"pebs_labor": b["id"]}},
            })
            break
    return treffer


LESEN_HINWEIS = "Es enthält Laborwerte. Füll das Feld labor nach labor_anleitung mit allen Messwerten."


def korrektur_stand(berechnet: dict[str, Any], d: dict[str, Any], karte: str) -> dict[str, Any]:
    """Ab 1.2.0, Dienst ``verbund_korrektur`` (Vertrag in docs/verbund.md des peBs Assistenten), Aktion stand – ohne
    Werte und ohne Person."""
    bezuege = [f"{a}:{w}" for a, w in (("dokument", d.get("dokument")), ("paperless", d.get("paperless_id"))) if w]
    aus = {b["id"]: bool(b["aus"]) for b in berechnet.get("befunde") or []}
    return {"ok": True, "annehmen": "lesen", "lesen_hinweis": LESEN_HINWEIS, "posten": [
        {"id": t["id"], "treffer": t["id"], "titel": t["titel"], "weg": aus.get(t["id"], False),
         "text": "zählt nicht mit" if aus.get(t["id"]) else "", "weg_text": "Kein Laborbefund"}
        for t in verbund_suchen(berechnet, bezuege, karte)]}
