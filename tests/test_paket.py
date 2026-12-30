"""Paket: Versionsnummern gleich, Dienste übersetzt, nur Administratoren, Karte passt zur Integration."""

import asyncio
import json
import re
import types

from conftest import PAKET
import ha_attrappe
import pytest
import yaml

import custom_components.pebs_laborwerte as paket
from custom_components.pebs_laborwerte.const import DIENSTE, GRUPPEN, NUR_ANTWORT

KARTE = PAKET / "frontend" / "pebs-laborwerte-karte.js"


def test_versionen_gleich():
    manifest = json.loads((PAKET / "manifest.json").read_text())["version"]
    const = re.search(r'^VERSION: Final = "([^"]+)"', (PAKET / "const.py").read_text(), re.M).group(1)
    js = re.search(r'const VERSION = "([^"]+)"', KARTE.read_text()).group(1)
    assert manifest == const == js


def test_dienste_vollstaendig_und_uebersetzt():
    dienste = yaml.safe_load((PAKET / "services.yaml").read_text())
    assert set(dienste) == set(DIENSTE) and set(NUR_ANTWORT) <= set(DIENSTE)
    for sprache in ("de", "en"):
        t = json.loads((PAKET / "translations" / f"{sprache}.json").read_text())
        for name, inhalt in dienste.items():
            assert name in t["services"], (sprache, name)
            for feld in ((inhalt or {}).get("fields") or {}):
                assert feld in t["services"][name]["fields"], (sprache, name, feld)


def test_uebersetzungen_gleiche_schluessel_ohne_klammern():
    def schluessel(d, p=""):
        aus = set()
        for k, v in d.items():
            aus.add(p + k)
            if isinstance(v, dict):
                aus |= schluessel(v, p + k + ".")
        return aus

    def texte(x):
        if isinstance(x, dict):
            for v in x.values():
                yield from texte(v)
        elif isinstance(x, str):
            yield x

    de = json.loads((PAKET / "translations" / "de.json").read_text())
    en = json.loads((PAKET / "translations" / "en.json").read_text())
    assert schluessel(de) == schluessel(en)
    for t in (de, en):
        assert not [s for s in texte(t) if "{" in s or "}" in s]


def test_gruppen_eindeutig():
    keys = [g["key"] for g in GRUPPEN]
    assert len(keys) == len(set(keys)) and keys[-1] == "sonstiges"
    assert all(g["icon"].startswith("mdi:") and g["name"] for g in GRUPPEN)


def test_karte_nutzt_nur_vorhandene_dienste():
    js = KARTE.read_text()
    genutzt = set(re.findall(r'_dienst\("([a-z_]+)"', js)) | set(re.findall(r'_speichern\(knopf, "([a-z_]+)"', js))
    assert genutzt and genutzt <= set(DIENSTE), genutzt - set(DIENSTE)


def test_karte_kennt_die_gruppen_nicht_fest():
    """Die Karte bekommt die Gruppen von der Integration – keine eigene Liste, die auseinanderlaufen kann."""
    js = KARTE.read_text()
    for g in GRUPPEN:
        assert f'"{g["name"]}"' not in js, g["name"]


def test_gemeinsame_bausteine_vollstaendig():
    """Die Bausteine, die in allen peBs-Karten gleich sind, sind da – und die Karte rollt nie selbst ganz nach oben."""
    js = KARTE.read_text()
    for baustein in ("class PebsPosition", "class PebsSpeichern", "class PebsAktualisieren", "class PebsLeeren",
                     "class PebsMarkieren", "class PebsWeitergeben", "class PebsVerbund"):
        assert baustein in js
    # Der gemeinsame Baustein „Auf- und Zuklappen“ (PebsKlappen) holt nach dem Zuklappen nur die Überschrift wieder ins
    # Bild, wenn sie hinausgeschoben war – die Karte selbst rollt weiter nie.
    a, e = js.find("class PebsKlappen"), js.find("Ende „Auf- und Zuklappen“")
    ohne_klappen = js[:a] + js[e:] if a >= 0 and e > a else js
    assert "PebsPosition.anbinden(this.shadowRoot)" in js and "scrollIntoView" not in ohne_klappen
    assert "class PebsKlappen" in js and "class PebsLeiste" in js
    assert "window.pebsLaborwerte" in js and "customElements.define(TAG" in js
    assert 'data-pebs-ak=' in js  # animierter Aktualisieren-Knopf
    assert js.count("_hilfe(") >= 4  # Erklärungen zugeklappt in der Karte


def test_sensor_ohne_werte():
    """Der Sensor zeigt nur Anzahlen – keine Laborwerte und keine Angaben je Person (Zustände sieht jeder Benutzer)."""
    quelle = (PAKET / "sensor.py").read_text()
    for wort in ("werte\"]", "personen", "markierung", "ausserhalb"):
        assert wort not in quelle, wort


class _Benutzer:
    def __init__(self, admin):
        self.is_admin = admin


def test_dienste_nur_fuer_administratoren():
    async def ablauf():
        hass = ha_attrappe.FakeHass()
        benutzer = {"admin": _Benutzer(True), "kind": _Benutzer(False)}

        async def holen(uid):
            return benutzer.get(uid)

        hass.auth = types.SimpleNamespace(async_get_user=holen)
        assert await paket.async_setup(hass, {})
        assert all(hass.services.has_service("pebs_laborwerte", d) for d in DIENSTE)
        funktion, antwort = hass.services.liste[("pebs_laborwerte", "daten")]
        assert str(antwort) == "only"
        entry = ha_attrappe.ConfigEntry(hass)
        hass.config_entries.eintraege["pebs_laborwerte"] = [entry]
        assert await paket.async_setup_entry(hass, entry)
        aufruf = ha_attrappe.ServiceCall("pebs_laborwerte", "daten", {}, ha_attrappe.Kontext("kind"))
        with pytest.raises(ha_attrappe.Unauthorized):
            await funktion(aufruf)
        erg = await funktion(ha_attrappe.ServiceCall("pebs_laborwerte", "daten", {}, ha_attrappe.Kontext("admin")))
        assert erg["version"]
        erg = await funktion(ha_attrappe.ServiceCall("pebs_laborwerte", "daten", {}))  # andere Integration
        assert "personen" in erg
        assert any("pebs-laborwerte-karte.js" in u for u in hass.extra_js)
        for weg in entry.entfernen:
            weg()

    asyncio.run(ablauf())
