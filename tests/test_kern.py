"""Home-Assistant-Teil mit Attrappen: Befunde vom Assistenten holen, neu lesen, nachholen, Person, Entscheidungen."""

from __future__ import annotations

import asyncio
import copy

from conftest import BEFUND_ALT, BEFUND_NOVEMBER, HAUSHALT, assistent_dokumente
import ha_attrappe

from custom_components.pebs_laborwerte.kern import Kern


class Welt:
    """Erfundener peBs Assistent als Dienste."""

    def __init__(self, mit_person: bool = True) -> None:
        self.hass = ha_attrappe.FakeHass()
        for name in HAUSHALT:
            self.hass.states.setzen(f"person.{name.lower()}", "home", {"friendly_name": name})
        self.dokumente = assistent_dokumente()
        self.lesen: list[dict] = []
        self.auftraege: list[dict] = []
        self.personen: list[dict] = []
        self.nachholbar: list[int] = [701, 702]
        d = self.hass.services
        d.async_register("pebs_assistent", "offene_dokumente", lambda c: {})
        d.async_register("pebs_assistent", "labor_belege", lambda c: {"ok": True, "dokumente": self.dokumente})
        d.async_register("pebs_assistent", "werte_lesen", self._werte_lesen)
        d.async_register("pebs_assistent", "labor_nachholen", self._nachholen)
        if mit_person:
            d.async_register("pebs_assistent", "person", self._person)

    def _werte_lesen(self, call):
        if call.data.get("aktion") == "stand":
            return {"ok": True, "eintraege": copy.deepcopy(self.lesen)}
        self.auftraege.append(dict(call.data))
        return {"ok": True, "auftrag": f"q{len(self.auftraege)}"}

    def _nachholen(self, call):
        """Wie der Assistent: höchstens max auf einmal, der Rest bleibt übrig."""
        offen = [x for x in self.nachholbar if x not in call.data.get("bekannte", [])]
        neu = offen[:call.data.get("max") or 6]
        self.auftraege += [{"paperless_id": x} for x in neu]
        return {"ok": True, "gefunden": len(offen), "neu": neu, "rest": len(offen) - len(neu),
                "neu_auftraege": [{"schluessel": f"p{x}", "auftrag": f"n{x}", "paperless_id": x} for x in neu]}

    def _person(self, call):
        self.personen.append(dict(call.data))
        for d in self.dokumente:
            if d["id"] == call.data["id"]:
                d["person"] = "" if call.data.get("automatisch") else call.data["person"]
        return {"ok": True, "person": {"name": "", "von": ""}, "text": "ok"}


def _kern(welt: Welt) -> Kern:
    return Kern(welt.hass, ha_attrappe.ConfigEntry(welt.hass))


def test_befunde_holen_rechnen_und_weg():
    async def ablauf():
        welt = Welt()
        kern = _kern(welt)
        await kern.async_laden()
        erg = await kern.aktualisieren()
        assert erg["ok"] and erg["neu"] == 4
        d = kern.daten()
        assert [p["name"] for p in d["personen"]] == ["Anna", "Mia", ""]
        anna = {e["key"]: e for e in d["werte"]["Anna"]}
        assert anna["hba1c"]["wert"] == "6,6" and anna["hba1c"]["frueher"][0]["wert"] == "6,9"
        assert d["offen"] == 1 and kern.offen_anzahl() == 1
        # ein Dokument verschwindet im Assistenten (gelöscht): sein Befund auch
        welt.dokumente = [x for x in welt.dokumente if x["id"] != "d2"]
        erg = await kern.aktualisieren()
        assert erg["weg"] == 1
        assert {e["key"]: e for e in kern.daten()["werte"]["Anna"]}["hba1c"]["wert"] == "6,9"
        # gespeichert
        assert set(welt.hass.speicher["pebs_laborwerte"]["befunde"]) == {"d1", "d3", "d4"}

    asyncio.run(ablauf())


def test_assistent_fehlt_oder_zu_alt():
    async def ablauf():
        welt = Welt()
        welt.hass.services.liste.pop(("pebs_assistent", "labor_belege"))
        kern = _kern(welt)
        await kern.async_laden()
        await kern.aktualisieren()
        assert kern.stand["quellen"]["assistent"] == {"da": True, "alt": True, "befunde": 0}
        assert kern.daten()["assistent"] is False

    asyncio.run(ablauf())


def test_person_im_assistenten_und_hier():
    async def ablauf():
        welt = Welt()
        kern = _kern(welt)
        await kern.async_laden()
        await kern.aktualisieren()
        # Zu entscheiden → Person wählen: im Assistenten gesetzt (gilt dann überall)
        offen = kern._assistent_offen()["gruppen"][0]["eintraege"]
        assert [e["id"] for e in offen] == ["befund:d4"]
        erg = await kern.async_dienst("assistent_entscheiden", {"id": "befund:d4", "aktion": "person",
                                                                "werte": {"person": "Ben"}})
        assert erg["ok"] and welt.personen == [{"id": "d4", "person": "Ben"}]
        assert "Ben" in kern.daten()["werte"] and kern.offen_anzahl() == 0
        await kern.aktualisieren()  # der Assistent liefert die Person jetzt selbst
        assert "Ben" in kern.daten()["werte"]
        assert not (await kern.async_dienst("befund", {"id": "d4", "person": "Fremder"}))["ok"]
        # ohne den Dienst im Assistenten: die Wahl bleibt hier
        welt2 = Welt(mit_person=False)
        kern2 = _kern(welt2)
        await kern2.async_laden()
        await kern2.aktualisieren()
        assert (await kern2.async_dienst("befund", {"id": "d3", "person": "Ben"}))["ok"]
        assert kern2.sp["hand"]["d3"]["person"] == "Ben" and "Ben" in kern2.daten()["werte"]
        assert (await kern2.async_dienst("befund", {"id": "d3", "automatisch": True}))["ok"]
        assert "person" not in kern2.sp["hand"]["d3"] and "Mia" in kern2.daten()["werte"]

    asyncio.run(ablauf())


def test_wert_ausblenden_und_befund_nicht_mitzaehlen():
    async def ablauf():
        welt = Welt()
        kern = _kern(welt)
        await kern.async_laden()
        await kern.aktualisieren()
        erg = await kern.async_dienst("wert", {"befund": "d2", "wert_id": "hba1c@"})
        assert erg["ok"]
        assert {e["key"]: e for e in kern.daten()["werte"]["Anna"]}["hba1c"]["wert"] == "6,9"
        assert (await kern.async_dienst("wert", {"befund": "d2", "wert_id": "hba1c@", "aus": False}))["ok"]
        assert {e["key"]: e for e in kern.daten()["werte"]["Anna"]}["hba1c"]["wert"] == "6,6"
        assert not (await kern.async_dienst("wert", {"befund": "d2", "wert_id": "gibtsnicht@"}))["ok"]
        assert (await kern.async_dienst("befund", {"id": "d4", "aus": True}))["ok"]
        assert kern.offen_anzahl() == 0 and "" not in kern.daten()["werte"]

    asyncio.run(ablauf())


def test_nachlesen_nachholen_und_antworten():
    async def ablauf():
        welt = Welt()
        kern = _kern(welt)
        await kern.async_laden()
        await kern.aktualisieren()
        erg = await kern.async_dienst("nachlesen", {"id": "d1"})
        assert erg["ok"] and welt.auftraege[-1]["art"] == "labor" and welt.auftraege[-1]["schluessel"] == "d1"
        assert kern.sp["lesen"]["d1"]["status"] == "geplant"
        erg = await kern.async_dienst("nachholen", {})
        assert erg["ok"] and kern.sp["nachholen"]["neu"] == 2
        # Antworten: ein älterer Befund nur in Paperless (p701) und der neu gelesene d1
        welt.lesen = [
            {"schluessel": "p701", "auftrag": "q2", "status": "beantwortet", "beantwortet": "2026-12-19T07:00:00",
             "paperless_id": 701, "labor": dict(BEFUND_ALT, fuer="Anna")},
            {"schluessel": "d1", "auftrag": "q1", "status": "beantwortet", "beantwortet": "2026-12-19T07:01:00",
             "paperless_id": 500, "dok": "d1", "person": "Anna",
             "labor": {"datum": "2026-06-10", "werte": [{"name": "HbA1c", "wert": "6,8", "einheit": "%"}]}},
            {"schluessel": "p702", "auftrag": "q3", "status": "beantwortet", "beantwortet": "2026-12-19T07:02:00",
             "paperless_id": 702, "antwort": "Kein Laborbefund."},
        ]
        erg = await kern.aktualisieren("neu:lesen", teile={"lesen"})
        assert erg["ok"]
        d = kern.daten()
        anna = {e["key"]: e for e in d["werte"]["Anna"]}
        assert anna["ferritin"]["befund"] == "p701"
        assert [x["wert"] for x in anna["hba1c"]["frueher"]] == ["6,8", "7,4"]  # d1 neu gelesen: 6,8 statt 6,9
        assert d["lesen"]["p702"]["status"] == "beantwortet" and "p702" not in kern.sp["befunde"]
        # der Assistent liefert d1 unverändert (älterer Stand) – die neu gelesenen Werte bleiben
        await kern.aktualisieren("neu:dok", teile={"dok"})
        assert {e["key"]: e for e in kern.daten()["werte"]["Anna"]}["hba1c"]["frueher"][0]["wert"] == "6,8"
        # wertet der Assistent d1 neu aus, gilt wieder seine Auswertung
        for x in welt.dokumente:
            if x["id"] == "d1":
                x["stand"] = "2026-12-20T09:00:00+01:00"
        await kern.aktualisieren("neu:dok", teile={"dok"})
        assert {e["key"]: e for e in kern.daten()["werte"]["Anna"]}["hba1c"]["frueher"][0]["wert"] == "6,9"

    asyncio.run(ablauf())


def test_namen_zusammenfuehren_verbund_und_signal():
    async def ablauf():
        welt = Welt()
        kern = _kern(welt)
        await kern.async_laden()
        await kern.async_start()
        await kern.aktualisieren()
        namen = (await kern.async_dienst("namen", {}))["namen"]
        assert {"name": "HbA1c", "einheit": "%"} in namen
        erg = await kern.async_dienst("zusammenfuehren", {"aktion": "zusammen", "von": "ldlcholesterin",
                                                          "nach": "hba1c"})
        assert erg["ok"] and kern.daten()["namen"] == [{"key": "ldlcholesterin", "zu": "hba1c", "name": ""}]
        assert (await kern.async_dienst("zusammenfuehren", {"aktion": "trennen", "key": "ldlcholesterin"}))["ok"]
        treffer = (await kern.async_dienst("verbund_suchen", {"bezuege": ["paperless:502"]}))["treffer"]
        assert [t["id"] for t in treffer] == ["d3"]
        # ab 1.2.0: im peBs Assistenten zurücknehmen und wieder zählen
        stand = await kern.async_dienst("verbund_korrektur", {"paperless_id": 502})
        assert stand["posten"][0]["id"] == "d3" and not stand["posten"][0]["weg"] and stand["annehmen"] == "lesen"
        for aktion, weg in (("weg", True), ("zurueck", False)):
            assert (await kern.async_dienst("verbund_korrektur", {"paperless_id": 502, "id": "d3", "aktion": aktion}))["ok"]
            stand = await kern.async_dienst("verbund_korrektur", {"paperless_id": 502})
            assert stand["posten"][0]["weg"] is weg
        assert not (await kern.async_dienst("verbund_korrektur", {"paperless_id": 1, "id": "d3", "aktion": "weg"}))["ok"]
        # Signal des Assistenten: kurz gesammelt, dann nur die Befunde
        welt.dokumente.append({"id": "d8", "paperless_id": 508, "titel": "Neu", "person": "Anna",
                               "stand": "2026-12-20T10:00:00", "labor": dict(BEFUND_NOVEMBER, datum="2026-12-18")})
        ha_attrappe.async_dispatcher_send(welt.hass, "pebs_assistent_neu")
        geplant = [a for _v, a in welt.hass.geplant]
        await geplant[-1]()
        assert {e["key"]: e for e in kern.daten()["werte"]["Anna"]}["hba1c"]["datum"] == "2026-12-18"
        kern.async_stop()

    asyncio.run(ablauf())


def test_unbekannter_dienst_und_entscheidung():
    async def ablauf():
        kern = _kern(Welt())
        await kern.async_laden()
        assert not (await kern.async_dienst("gibtsnicht", {}))["ok"]
        assert not (await kern.async_dienst("assistent_entscheiden", {"id": "befund:x", "aktion": "aus"}))["ok"]

    asyncio.run(ablauf())



def test_nachgelesener_befund_gehoert_dem_assistenten():
    """Ab 1.0.1 (Assistent ab 1.74.1): Ein nachgeholter Befund, der als Dokument im Assistenten liegt, steht dort nach
    dem Lesen mit seinen Werten – der Befund gehört dann dem Assistenten und verschwindet mit dem Dokument."""
    async def ablauf():
        welt = Welt()
        welt.dokumente = []
        kern = _kern(welt)
        await kern.async_laden()
        welt.lesen = [{"schluessel": "d7", "auftrag": "q7", "status": "beantwortet", "paperless_id": 507,
                       "beantwortet": "2026-12-19T07:00:00+01:00", "dok": "d7", "person": "Anna",
                       "labor": dict(BEFUND_ALT)}]
        await kern.aktualisieren()
        assert kern.sp["befunde"]["d7"]["quelle"] == "lesen"
        assert {e["key"] for e in kern.daten()["werte"]["Anna"]} == {"hba1c", "ferritin"}
        # der Assistent liefert das Dokument jetzt selbst (Stand der alten Auswertung, also älter als das Lesen)
        welt.dokumente = [{"id": "d7", "paperless_id": 507, "titel": "Laborbefund alt", "person": "Anna",
                           "stand": "2026-12-01T08:00:00+01:00", "datum": "2025-12-01", "labor": dict(BEFUND_ALT)}]
        erg = await kern.aktualisieren()
        assert erg["neu"] == erg["geaendert"] == erg["weg"] == 0
        assert kern.sp["befunde"]["d7"]["quelle"] == "assistent" and kern.sp["befunde"]["d7"]["titel"] == "Laborbefund alt"
        # im Assistenten gelöscht: hier auch weg
        welt.dokumente = []
        erg = await kern.aktualisieren()
        assert erg["weg"] == 1 and kern.daten()["werte"] == {}

    asyncio.run(ablauf())


def test_nachholen_geht_von_selbst_weiter():
    async def ablauf():
        welt = Welt()
        welt.dokumente = []
        welt.nachholbar = list(range(801, 809))  # 8 ältere Befunde, 6 je Schub
        kern = _kern(welt)
        await kern.async_laden()
        erg = await kern.async_dienst("nachholen", {})
        assert erg["ok"] and kern.sp["nachholen"]["neu"] == 6 and kern.sp["nachholen"]["rest"] == 2
        assert sum(1 for x in kern.sp["lesen"].values() if x["status"] == "geplant") == 6

        def stand(status, nummern):
            return [{"schluessel": f"p{x}", "auftrag": f"n{x}", "status": status, "paperless_id": x,
                     **({"beantwortet": "2026-12-21T06:40:00+01:00", "antwort": "Kein Laborbefund."}
                        if status == "beantwortet" else {})} for x in nummern]

        # noch nicht alle gelesen: nichts Neues
        welt.lesen = stand("beantwortet", range(801, 804)) + stand("faellig", range(804, 807))
        await kern.aktualisieren("neu:lesen", teile={"lesen"})
        assert len(welt.auftraege) == 6
        # alle gelesen: der nächste Schub geht von selbst an Claude
        welt.lesen = stand("beantwortet", range(801, 807))
        await kern.aktualisieren("neu:lesen", teile={"lesen"})
        assert len(welt.auftraege) == 8 and kern.sp["nachholen"]["neu"] == 2 and kern.sp["nachholen"]["rest"] == 0
        # danach ist Schluss – auch wenn alles gelesen ist
        welt.lesen = stand("beantwortet", range(801, 809))
        await kern.aktualisieren("neu:lesen", teile={"lesen"})
        await kern.aktualisieren()
        assert len(welt.auftraege) == 8

    asyncio.run(ablauf())


def test_auftrag_den_der_assistent_nicht_mehr_kennt():
    async def ablauf():
        welt = Welt()
        kern = _kern(welt)
        await kern.async_laden()
        await kern.aktualisieren()
        assert (await kern.async_dienst("nachlesen", {"id": "d1"}))["ok"]
        assert kern.daten()["lesen"]["d1"]["status"] == "geplant"
        await kern.aktualisieren()  # der Assistent meldet keinen Auftrag dazu
        assert kern.daten()["lesen"]["d1"]["status"] == "unbekannt"

    asyncio.run(ablauf())



def test_dublette_melden_zurueckholen_und_fragen():
    async def ablauf():
        welt = Welt()
        erster = welt.dokumente[0]
        welt.dokumente.append({**copy.deepcopy(erster), "id": "d8", "paperless_id": 808, "stand": "2026-12-20T10:00:00"})
        kern = _kern(welt)
        await kern.async_laden()
        await kern.aktualisieren("test")
        r = await kern.async_dienst("assistent_offen", {})
        assert [m["id"] for m in r["meldungen"]] == ["d8"]
        assert not any(w["wert"] in str(r["meldungen"]) for w in erster["labor"]["werte"] if len(w["wert"]) > 2)
        assert (await kern.async_dienst("assistent_entscheiden",
                                        {"gruppe": "meldung", "id": "d8", "aktion": "zurueck"}))["ok"]
        await kern.aktualisieren("test")
        assert not next(b for b in kern.daten()["befunde"] if b["id"] == "d8")["aus"]
        # fast gleich: fragen, „Ja“ behält den älteren
        welt.dokumente[-1]["id"] = "d9"
        welt.dokumente[-1]["labor"]["werte"][0]["wert"] = "9,9"
        await kern.aktualisieren("test")
        g = next(x for x in (await kern.async_dienst("assistent_offen", {}))["gruppen"] if x["key"] == "doppelt")
        assert [e["id"] for e in g["eintraege"]] == [f"doppelt:{erster['id']},d9"]
        assert (await kern.async_dienst("assistent_entscheiden",
                                        {"gruppe": "doppelt", "id": g["eintraege"][0]["id"], "aktion": "ja"}))["ok"]
        assert next(b for b in kern.daten()["befunde"] if b["id"] == "d9")["aus"]

    asyncio.run(ablauf())
