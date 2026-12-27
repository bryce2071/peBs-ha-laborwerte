"""Reine Logik: Zahlen und Referenzen lesen, Schlüssel, Personen, neuester Stand, Zusammenführen, Entscheidungen."""

from __future__ import annotations

import copy

from conftest import BEFUND_ALT, BEFUND_JUNI, BEFUND_MIA, BEFUND_NOVEMBER, BEFUND_OHNE, HAUSHALT

from custom_components.pebs_laborwerte import logik


def _sp_mit(**befunde):
    sp = logik.speicher_leer()
    for i, (bid, roh) in enumerate(befunde.items()):
        meta = roh.pop("_meta", {}) if isinstance(roh, dict) else {}
        zustand, _h = logik.befund_uebernehmen(sp, bid, roh, {"quelle": "assistent", "dok": bid, "paperless_id": 100 + i,
                                                              "stand": f"2026-12-0{i + 1}T10:00:00", **meta})
        assert zustand == "neu", (bid, _h)
    return sp


def _wert(stand, person, key):
    return next(e for e in stand["werte"][person] if e["key"] == key)


def test_zahl_lesen():
    assert logik.zahl_lesen("6,8") == (6.8, "")
    assert logik.zahl_lesen("1.234,5") == (1234.5, "")
    assert logik.zahl_lesen("4.5") == (4.5, "")
    assert logik.zahl_lesen("12.000") == (12.0, "")  # wie der Referenzbereich gelesen – der Vergleich stimmt
    assert logik.zahl_lesen("1.234.567") == (1234567.0, "")
    assert logik.zahl_lesen("<0,5") == (0.5, "<")
    assert logik.zahl_lesen("> 90") == (90.0, ">")
    assert logik.zahl_lesen("−2,1") == (-2.1, "")
    assert logik.zahl_lesen("negativ") == (None, "")
    assert logik.zahl_lesen("++") == (None, "")
    assert logik.zahl_lesen(7) == (7.0, "")


def test_referenz_lesen():
    assert logik.referenz_lesen("4,0–6,0") == (4.0, 6.0)
    assert logik.referenz_lesen("4.0 - 6.0 %") == (4.0, 6.0)
    assert logik.referenz_lesen("70 bis 100") == (70.0, 100.0)
    assert logik.referenz_lesen("<200") == (None, 200.0)
    assert logik.referenz_lesen("bis 5") == (None, 5.0)
    assert logik.referenz_lesen("> 60") == (60.0, None)
    assert logik.referenz_lesen("≥ 60") == (60.0, None)
    assert logik.referenz_lesen("-2 - 2") == (-2.0, 2.0)
    assert logik.referenz_lesen("negativ") == (None, None)
    assert logik.referenz_lesen("") == (None, None)


def test_markierung():
    assert logik.markierung_bestimmen(132, "", 70, 100) == "hoch"
    assert logik.markierung_bestimmen(18, "", 30, 100) == "niedrig"
    assert logik.markierung_bestimmen(0.5, "<", None, 5) == ""
    assert logik.markierung_bestimmen(6, "<", None, 5) == ""  # „<6“ ist nie zu hoch
    assert logik.markierung_bestimmen(90, ">", 60, None) == ""
    assert logik.markierung_bestimmen(None, "", 1, 2, "hoch") == "hoch"  # Markierung des Labors zählt
    assert logik.markierung_bestimmen(5, "", 1, 10, "niedrig") == "niedrig"


def test_schluessel_und_gruppen():
    assert logik.schluessel("HbA1c") == "hba1c"
    assert logik.schluessel("HbA1c (IFCC)") == "hba1cifcc"  # andere Einheit, eigener Wert
    assert logik.schluessel("LDL-Cholesterin") == logik.schluessel("LDL Cholesterin") == "ldlcholesterin"
    assert logik.schluessel("Glucose nüchtern") == logik.schluessel("Glukose nüchtern") == "glukosenuechtern"
    assert logik.schluessel("Kreatinin (Serum)") == logik.schluessel("Kreatinin im Serum") == "kreatinin"
    assert logik.schluessel("TSH basal") == "tsh"
    assert logik.schluessel("25-OH-Vitamin D") == "vitamind"
    assert logik.schluessel("Hämoglobin") == logik.schluessel("Hb") == "haemoglobin"
    assert logik.schluessel("Glukose im Urin") == "glukoseimurin"  # Urin bleibt eigener Wert
    g = logik.gruppe_von
    assert g("glukoseimurin") == "urin" and g("hba1c") == "diabetes" and g("gadantikoerper") == "diabetes"
    assert g("haemoglobin") == "blutbild" and g("ldlcholesterin") == "fette" and g("tsh") == "schilddruese"
    assert g("alkalischephosphatase") == "leber" and g("phosphat") == "mineral" and g("quick") == "gerinnung"
    assert g("crp") == "entzuendung" and g("transglutaminaseiga") == "entzuendung" and g("vitamind") == "vitamine"
    assert g("tpoantikoerper") == "schilddruese" and g("kreatinin") == "niere" and g("xyz") == "sonstiges"


def test_person_angleichen():
    assert logik.person_angleichen("Mia Muster", HAUSHALT) == "Mia"
    assert logik.person_angleichen("Muster, Ben", HAUSHALT) == "Ben"
    assert logik.person_angleichen("anna", HAUSHALT) == "Anna"
    assert logik.person_angleichen("Oma Hilde", HAUSHALT) == "Oma Hilde"  # nicht im Haushalt: bleibt
    assert logik.person_angleichen("", HAUSHALT) == ""


def test_befund_sauber():
    b, h = logik.befund_sauber({"werte": [{"name": "HbA1c", "wert": "6,1"}, {"name": "", "wert": "3"},
                                          {"name": "TSH", "wert": ""}, "kaputt"]}, {"datum": "2026-03-04"})
    assert b["datum"] == "2026-03-04" and [x["name"] for x in b["werte"]] == ["HbA1c"]
    assert logik.befund_sauber({"werte": []}, {})[0] is None
    assert logik.befund_sauber("text", {})[0] is None
    b, h = logik.befund_sauber({"werte": [{"name": "X", "wert": "1"}]}, {})
    assert b["datum"] == "" and h  # ohne Datum zählt der Befund noch nicht


def test_neuester_stand_ersetzt_alte_werte():
    sp = _sp_mit(d1=dict(BEFUND_JUNI, _meta={"person": "Anna"}), d2=dict(BEFUND_NOVEMBER, _meta={"person": "Anna"}),
                 d9=dict(BEFUND_ALT, _meta={"person": "Anna"}))
    stand = logik.stand_rechnen(sp, HAUSHALT)
    hba1c = _wert(stand, "Anna", "hba1c")
    assert (hba1c["wert"], hba1c["datum"], hba1c["befund"]) == ("6,6", "2026-11-20", "d2")
    # der alte Befund (später hochgeladen) ersetzt nichts – er steht unter „Frühere Werte“
    assert [(x["wert"], x["datum"]) for x in hba1c["frueher"]] == [("6,9", "2026-06-10"), ("7,4", "2025-12-01")]
    assert hba1c["markierung"] == "hoch"  # 6,6 über 6,0
    glukose = _wert(stand, "Anna", "glukosenuechtern")  # „Glucose“ im November = „Glukose“ im Juni
    assert glukose["wert"] == "118" and glukose["name"] == "Glucose nüchtern" and glukose["markierung"] == "hoch"
    tsh = _wert(stand, "Anna", "tsh")  # nur im Juni gemessen – bleibt mit seinem Datum
    assert tsh["datum"] == "2026-06-10" and tsh["markierung"] == "" and not tsh["frueher"]
    assert _wert(stand, "Anna", "ferritin")["datum"] == "2025-12-01"  # nur im alten Befund
    ldl = _wert(stand, "Anna", "ldlcholesterin")
    assert ldl["markierung"] == "hoch" and ldl["gruppe"] == "fette"
    anna = next(p for p in stand["personen"] if p["name"] == "Anna")
    assert anna["werte"] == 6 and anna["letzter"] == "2026-11-20" and anna["befunde"] == 3


def test_einzelner_wert_mit_eigenem_datum_und_gleicher_tag():
    neu = {"datum": "2026-12-01", "werte": [{"name": "TSH", "wert": "3,0", "einheit": "mU/l", "datum": "2026-12-03"}]}
    sp = _sp_mit(d1=dict(BEFUND_JUNI, _meta={"person": "Anna"}), d5=dict(neu, _meta={"person": "Anna"}))
    tsh = _wert(logik.stand_rechnen(sp, HAUSHALT), "Anna", "tsh")
    assert (tsh["wert"], tsh["datum"]) == ("3,0", "2026-12-03")
    # derselbe Befund doppelt hochgeladen: keine doppelte Messung
    sp = _sp_mit(d1=dict(BEFUND_JUNI, _meta={"person": "Anna"}), d6=dict(BEFUND_JUNI, _meta={"person": "Anna"}))
    hba1c = _wert(logik.stand_rechnen(sp, HAUSHALT), "Anna", "hba1c")
    assert hba1c["anzahl"] == 1 and hba1c["frueher"] == []


def test_personen_aus_claude_von_hand_und_ohne():
    sp = _sp_mit(d3=dict(BEFUND_MIA), d4=dict(BEFUND_OHNE))
    stand = logik.stand_rechnen(sp, HAUSHALT)
    assert [p["name"] for p in stand["personen"]] == ["Mia", ""]  # „Mia Muster“ → Mia; ohne Person zuletzt
    vit = _wert(stand, "Mia", "vitamind")
    assert vit["markierung"] == "niedrig" and vit["gruppe"] == "vitamine"
    assert _wert(stand, "Mia", "glukoseimurin")["gruppe"] == "urin"
    e = logik.entscheidungen(stand, HAUSHALT, sp)
    assert [x["id"] for x in e] == ["befund:d4"]
    assert [o["wert"] for o in e[0]["felder"][0]["optionen"]] == HAUSHALT and e[0]["dokument"] == "d4"
    sp["hand"]["d4"] = {"person": "Ben"}
    stand = logik.stand_rechnen(sp, HAUSHALT)
    assert _wert(stand, "Ben", "crp")["wert"] == "<0,5" and not logik.entscheidungen(stand, HAUSHALT, sp)
    # nur eine Person im Haushalt: gehört ihr
    sp2 = _sp_mit(d4=dict(BEFUND_OHNE))
    assert [p["name"] for p in logik.stand_rechnen(sp2, ["Anna"])["personen"]] == ["Anna"]


def test_ausblenden_und_nicht_mitzaehlen():
    sp = _sp_mit(d1=dict(BEFUND_JUNI, _meta={"person": "Anna"}), d2=dict(BEFUND_NOVEMBER, _meta={"person": "Anna"}))
    sp["hand"]["d2"] = {"aus_werte": [logik.wert_id({"name": "HbA1c"})]}
    stand = logik.stand_rechnen(sp, HAUSHALT)
    assert _wert(stand, "Anna", "hba1c")["wert"] == "6,9"  # der falsch gelesene Wert ist weg, der davor gilt
    assert next(b for b in stand["befunde"] if b["id"] == "d2")["werte"][0]["aus"] is True
    sp["hand"]["d1"] = {"aus": True}
    stand = logik.stand_rechnen(sp, HAUSHALT)
    assert [e["key"] for e in stand["werte"]["Anna"]] == ["glukosenuechtern"]


def test_zusammenfuehren_umbenennen_trennen():
    roh = {"datum": "2026-12-05", "werte": [{"name": "Blutzucker nüchtern", "wert": "101", "einheit": "mg/dl"}]}
    sp = _sp_mit(d1=dict(BEFUND_JUNI, _meta={"person": "Anna"}), d7=dict(roh, _meta={"person": "Anna"}))
    assert "blutzuckernuechtern" in {e["key"] for e in logik.stand_rechnen(sp, HAUSHALT)["werte"]["Anna"]}
    assert logik.zusammenfuehren(sp, "blutzuckernuechtern", "glukosenuechtern")["ok"]
    stand = logik.stand_rechnen(sp, HAUSHALT)
    g = _wert(stand, "Anna", "glukosenuechtern")
    assert g["wert"] == "101" and g["frueher"][0]["wert"] == "132" and set(g["namen"]) >= {"Blutzucker nüchtern"}
    assert not logik.zusammenfuehren(sp, "glukosenuechtern", "blutzuckernuechtern")["ok"]  # schon einer
    # umbenennen: Anzeigename, und Claude darf den neuen Namen schreiben – er landet beim selben Wert
    assert logik.umbenennen(sp, "glukosenuechtern", "Nüchternzucker")["ok"]
    assert _wert(logik.stand_rechnen(sp, HAUSHALT), "Anna", "glukosenuechtern")["name"] == "Nüchternzucker"
    assert logik.wert_schluessel(sp, "Nüchternzucker") == "glukosenuechtern"
    assert not logik.umbenennen(sp, "glukosenuechtern", "TSH")["ok"]  # das ist ein anderer Wert
    assert logik.trennen(sp, "blutzuckernuechtern")["ok"]
    assert "blutzuckernuechtern" in {e["key"] for e in logik.stand_rechnen(sp, HAUSHALT)["werte"]["Anna"]}
    assert logik.umbenennen(sp, "glukosenuechtern", "")["ok"]
    assert _wert(logik.stand_rechnen(sp, HAUSHALT), "Anna", "glukosenuechtern")["name"] == "Glukose nüchtern"


def test_kreis_beim_zusammenfuehren_haengt_nicht():
    sp = logik.speicher_leer()
    sp["namen"] = {"a": {"zu": "b"}, "b": {"zu": "a"}}
    assert logik.aufloesen(sp, "a") in ("a", "b")


def test_uebernehmen_gleich_geaendert_und_doppelte():
    sp = logik.speicher_leer()
    meta = {"quelle": "assistent", "dok": "d1", "paperless_id": 500, "stand": "s1", "person": "Anna"}
    assert logik.befund_uebernehmen(sp, "d1", dict(BEFUND_JUNI), meta)[0] == "neu"
    assert logik.befund_uebernehmen(sp, "d1", dict(BEFUND_JUNI), {**meta, "stand": "s2"})[0] == "gleich"
    assert sp["befunde"]["d1"]["stand"] == "s2"
    assert logik.befund_uebernehmen(sp, "d1", dict(BEFUND_NOVEMBER), meta)[0] == "geaendert"
    assert logik.befund_uebernehmen(sp, "d1", {"werte": []}, meta)[0] == "fehler"
    # derselbe Befund aus „Werte lesen“ (p500) und später aus dem Assistenten: der aus „Werte lesen“ fällt weg
    logik.befund_uebernehmen(sp, "p500", dict(BEFUND_NOVEMBER), {"quelle": "lesen", "paperless_id": 500})
    assert logik.doppelte_entfernen(sp) == 1 and set(sp["befunde"]) == {"d1"}


def test_namen_fuer_claude_und_verbund():
    sp = _sp_mit(d1=dict(BEFUND_JUNI, _meta={"person": "Anna"}), d3=dict(BEFUND_MIA))
    stand = logik.stand_rechnen(sp, HAUSHALT)
    namen = logik.namen_fuer_claude(stand)
    assert {"name": "HbA1c", "einheit": "%"} in namen and len({n["name"] for n in namen}) == len(namen)
    treffer = logik.verbund_suchen(stand, ["dokument:d3", "paperless:100", "buchung:x"], "custom:k")
    assert {t["id"] for t in treffer} == {"d1", "d3"}
    assert all(t["link"]["parameter"]["pebs_labor"] == t["id"] and t["stark"] for t in treffer)
    assert logik.verbund_suchen(stand, "kaputt", "custom:k") == []


def test_speicher_sauber():
    sp = logik.speicher_sauber({"befunde": {"d1": {"werte": []}, "KAPUTT!": {"werte": []}, "d2": "x"},
                                "namen": {"a": {"zu": "b"}, "": {}}, "hand": [], "neu": 1})
    assert set(sp["befunde"]) == {"d1"} and sp["namen"] == {"a": {"zu": "b"}} and sp["hand"] == {}
    assert logik.speicher_sauber(None) == logik.speicher_leer()


def test_doppelte_befunde():
    """Ab 1.3.0: alle Werte gleich → von selbst; einzelne anders → fragen; Teilbefund, anderer Tag, andere Person nicht."""
    anders = copy.deepcopy(BEFUND_JUNI)
    anders["werte"][1]["wert"] = "182"
    sp = _sp_mit(d1=copy.deepcopy(BEFUND_JUNI), d2=copy.deepcopy(BEFUND_JUNI), d3=anders)
    for b in sp["befunde"].values():
        b["person"] = "Anna"
    liste = logik.stand_rechnen(sp, HAUSHALT)["befunde"]
    assert logik.dubletten_aussortieren(sp, liste, "z") == 1 and sp["hand"]["d2"]["doppelt_von"] == "d1"
    stand = logik.stand_rechnen(sp, HAUSHALT)
    assert [m["id"] for m in logik.dubletten_meldungen(sp, stand["befunde"])] == ["d2"]
    f = logik.dubletten_fragen(sp, stand["befunde"])
    assert [x["id"] for x in f] == ["doppelt:d1,d3"] and len(f[0]["paar"]) == 2
    assert [a[1] for a in f[0]["paar"][1]["angaben"] if len(a) > 2] == ["182 mg/dl"]
    # zurückgeholt: nie wieder von selbst
    von = logik.dublette_weg(sp["hand"]["d2"])
    sp["verschieden"][logik.paar_schluessel("d2", von)] = {}
    assert logik.dubletten_aussortieren(sp, logik.stand_rechnen(sp, HAUSHALT)["befunde"], "z") == 0
    # behaltener weg: der andere zählt wieder
    sp["hand"]["d3"] = {"aus": True, "doppelt_von": "d1", "doppelt_auto": "z"}
    sp["befunde"].pop("d1")
    logik.dubletten_aussortieren(sp, [], "z")
    assert "aus" not in sp["hand"]["d3"]

    teil = copy.deepcopy(BEFUND_JUNI)
    teil["werte"] = teil["werte"][:3]
    tag = {**copy.deepcopy(BEFUND_JUNI), "datum": "2026-06-11"}
    sp = _sp_mit(d1=copy.deepcopy(BEFUND_JUNI), d2=teil, d3=tag, d4=copy.deepcopy(BEFUND_JUNI))
    sp["befunde"]["d1"]["person"], sp["befunde"]["d4"]["person"] = "Anna", "Ben"
    assert logik.dubletten_finden(sp, logik.stand_rechnen(sp, HAUSHALT)["befunde"]) == []
