"""Eigenes Ziel je Person und Wert (ab 1.5.0)."""

from datetime import date

from conftest import HAUSHALT, befunde

from custom_components.pebs_laborwerte import logik


def _speicher():
    sp = logik.speicher_leer()
    for bid, b in befunde().items():
        logik.befund_uebernehmen(sp, bid, b, {"person": "Anna" if bid in ("d1", "d2") else ""}, date(2026, 12, 20))
    return sp


def _hba1c(sp):
    return next(e for e in logik.stand_rechnen(sp, HAUSHALT)["werte"]["Anna"] if e["key"] == "hba1c")


def test_ziel_setzen_aendern_entfernen():
    sp = _speicher()
    vorher = _hba1c(sp)
    assert "ziel" not in vorher
    assert logik.ziel_setzen(sp, "Anna", "hba1c", vorher["einheit"], "", "7,5", "vereinbart", "z")["ok"]
    e = _hba1c(sp)
    assert e["ziel"]["bis"] == 7.5 and e["ziel"]["von"] is None and e["ziel"]["lage"] == "im"
    assert e["markierung"] == vorher["markierung"]  # das Labor bleibt maßgeblich
    logik.ziel_setzen(sp, "Anna", "hba1c", vorher["einheit"], "", "6", "", "z")
    assert _hba1c(sp)["ziel"]["lage"] == "hoch"
    assert logik.speicher_sauber(sp)["ziele"] == sp["ziele"]
    assert logik.ziel_setzen(sp, "Anna", "hba1c", "", "", "", "", "z")["ok"] and sp["ziele"] == {}


def test_ziel_eingaben_pruefen():
    sp = _speicher()
    for person, von, bis in (("", "1", "2"), ("Anna", "8", "7"), ("Anna", "abc", ""), ("Anna", "<5", "")):
        assert not logik.ziel_setzen(sp, person, "hba1c", "%", von, bis, "", "z")["ok"]
    assert sp["ziele"] == {}


def test_ziel_andere_einheit_und_zusammengefuehrt():
    sp = _speicher()
    logik.ziel_setzen(sp, "Anna", "hba1c", "mmol/mol", "", "58", "", "z")
    z = _hba1c(sp)["ziel"]
    assert z["passt"] is False and z["lage"] == ""
    sp = _speicher()
    logik.ziel_setzen(sp, "Anna", "alterwert", "%", "", "7,5", "", "z")
    logik.zusammenfuehren(sp, "alterwert", "hba1c")
    assert _hba1c(sp)["ziel"]["lage"] == "im"


def test_ziel_lage_mit_vergleich():
    z = {"von": None, "bis": 5.0}
    assert [logik.ziel_lage(x, v, z) for x, v in ((3, "<"), (9, "<"), (6, ">"), (5, ""), (5.1, ""), (None, ""))] == \
        ["im", "", "hoch", "im", "hoch", ""]
    z = {"von": 2.0, "bis": 4.0}
    assert [logik.ziel_lage(x, v, z) for x, v in ((5, "<"), (2, "<"), (1, ""), (3, ">"))] == ["", "niedrig", "niedrig", ""]
