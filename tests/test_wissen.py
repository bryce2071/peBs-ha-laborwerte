"""Standardbereiche, Einflüsse und Testvorschläge."""

from datetime import date

from conftest import HAUSHALT, befunde

from custom_components.pebs_laborwerte import logik, wissen


def _stand():
    sp = logik.speicher_leer()
    for bid, b in befunde().items():
        logik.befund_uebernehmen(sp, bid, b, {"person": "Anna" if bid in ("d1", "d2") else ""}, date(2026, 12, 20))
    return logik.stand_rechnen(sp, HAUSHALT)


def test_wissen_vollstaendig():
    for k, w in wissen.WISSEN.items():
        assert w["was"] and w["einfluss"] and w["heben"] and w["senken"], k
        assert w["standard"] or w["ohne"], k
        assert w["quelle"] in wissen.QUELLEN, k
        for s in w["standard"]:
            assert wissen.einheit_norm(s[0]) == s[0], (k, s)
            for u, o in ([s[1], s[2]] if isinstance(s[1], tuple) else [(s[1], s[2])]):
                assert (u, o) != (None, None) and (u is None or o is None or u < o), k
    for ziel in wissen.ALIAS.values():
        assert ziel in wissen.WISSEN or any(ziel in t["werte"] for t in wissen.TESTS), ziel


def test_namen_aus_befunden_finden_das_wissen():
    for name in ("GOT (ASAT)", "GPT (ALAT)", "Gamma-GT", "Cholesterin gesamt", "Triglyzeride", "Bilirubin gesamt", "CK",
                 "Albumin/Kreatinin-Quotient im Urin", "Albumin im Urin", "Kreatinin im Urin", "Gesamt-Hb für HbA1c",
                 "Makrozytäre Erythrozyten", "Lipoprotein(a)", "HbA1c (IFCC)", "25-OH-Vitamin D", "fT3", "MCHC"):
        assert wissen.wissen_fuer({"key": logik.schluessel(name), "name": name, "einheit": ""}), name
    assert wissen.wissen_fuer({"key": "glukoseimurin", "name": "Glukose im Urin"}) is None


def test_standard_je_einheit_und_geschlecht():
    crp = wissen.WISSEN["crp"]
    assert wissen.standard_fuer(crp, "mg/l")["oben"] == 5 and wissen.standard_fuer(crp, "mg/dl")["oben"] == 0.5
    fremd = wissen.standard_fuer(crp, "nmol/l")  # nie umrechnen: nur Text mit eigener Einheit
    assert fremd["oben"] is None and "mg/dl" in fremd["text"]
    hdl = wissen.standard_fuer(wissen.WISSEN["hdlcholesterin"], "mg/dl")
    assert "Männer ab 40" in hdl["text"] and "Frauen ab 50" in hdl["text"] and hdl["unten"] is None
    assert wissen.standard_fuer(wissen.WISSEN["vitamind"], "ng/ml")["unten"] == 20
    assert wissen.standard_fuer(wissen.WISSEN["thrombozyten"], "Tsd./µl")["oben"] == 400


def test_testvorschlaege():
    b = _stand()
    t = {x["key"]: x for x in wissen.tests_fuer(b["werte"]["Anna"], date(2026, 12, 20))}
    assert t["hba1c"]["stand"] == "da" and t["lpa"]["stand"] == "fehlt" and t["egfr"]["stand"] == "da"
    t = {x["key"]: x for x in wissen.tests_fuer(b["werte"]["Anna"], date(2027, 8, 1))}
    assert t["hba1c"]["stand"] == "faellig" and t["egfr"]["stand"] == "faellig" and t["schilddruese"]["stand"] == "da"
    gruppen = {g["key"] for g in wissen.TEST_GRUPPEN}
    for x in wissen.TESTS:
        assert x["gruppe"] in gruppen and 0 < x["preis"][0] <= x["preis"][1] and x["quelle"] in wissen.QUELLEN
        assert (x["monate"] > 0) == (x["gruppe"] == "regel")


def test_daten_ergaenzen():
    d = wissen.daten_ergaenzen(_stand(), date(2026, 12, 20))
    assert "hba1c|%" in d["wissen"] and "" not in d["tests"] and d["tests"]["Anna"]
