"""Ablauf in Home Assistant: Laborbefunde vom peBs Assistenten holen, je Person den neuesten Stand rechnen, Dienste."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import timedelta
import logging
import time
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import logik, quellen, wissen
from .const import (
    ASSISTENT_BELEGE,
    ASSISTENT_DOMAIN,
    ASSISTENT_EREIGNIS_WERTE,
    ASSISTENT_LESEN,
    ASSISTENT_NACHHOLEN,
    ASSISTENT_PERSON,
    ASSISTENT_SIGNAL,
    DOMAIN,
    EREIGNIS_NEU,
    GRUPPEN,
    INTERVALL_MIN,
    KARTE_TYP,
    NACHHOLEN_JE_LAUF,
    NACHLAUF_S,
    NAME,
    ORTE_S,
    SIGNAL_NEU,
    SPEICHER_SCHLUESSEL,
    SPEICHER_VERSION,
    START_VERZOEGERUNG_S,
    VERSION,
)

_LOGGER = logging.getLogger(__name__)
OFFEN = ("geplant", "faellig", "laeuft")


def _jetzt() -> str:
    return dt_util.now().isoformat(timespec="seconds")


def _karten(knoten: Any, tiefe: int = 0) -> Any:
    """Alle Karten unter einer Ansicht (auch in Abschnitten, Stapeln und bedingten Karten)."""
    if tiefe > 10:
        return
    if isinstance(knoten, list):
        for x in knoten:
            yield from _karten(x, tiefe + 1)
    elif isinstance(knoten, dict):
        if tiefe and isinstance(knoten.get("type"), str):
            yield knoten
        for wert in knoten.values():
            if isinstance(wert, (dict, list)):
                yield from _karten(wert, tiefe + 1)


class Kern:
    """Hält Speicher, Befunde und den berechneten Stand."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self.store: Store = Store(hass, SPEICHER_VERSION, SPEICHER_SCHLUESSEL)
        self.sp: dict[str, Any] = logik.speicher_leer()
        self.berechnet: dict[str, Any] = {"personen": [], "werte": {}, "befunde": [], "anzahl": 0, "letzter": ""}
        self.stand: dict[str, Any] = {"zeit": None, "laeuft": False, "fehler": [], "quellen": {}}
        self._abmelden: list[Callable[[], None]] = []
        self._sperre = asyncio.Lock()
        self._nachlauf: dict[str, Callable[[], None]] = {}
        self._orte: dict[str, Any] = {}
        self._orte_zeit = 0.0
        self._abdruck = ""  # Zahlen für das Ereignis (nur bei Änderung)

    # ------------------------------------------------------------ Start und Speicher

    async def async_laden(self) -> None:
        self.sp = logik.speicher_sauber(await self.store.async_load())
        self._rechnen()

    async def async_start(self) -> None:
        self._abmelden.append(async_call_later(self.hass, START_VERZOEGERUNG_S, self._zeitplan))
        self._abmelden.append(async_track_time_interval(self.hass, self._zeitplan, timedelta(minutes=INTERVALL_MIN)))
        self._abmelden.append(async_dispatcher_connect(
            self.hass, ASSISTENT_SIGNAL, callback(lambda *_a: self._anstossen("dok"))))
        self._abmelden.append(self.hass.bus.async_listen(ASSISTENT_EREIGNIS_WERTE, self._werte_gelesen))

    @callback
    def async_stop(self) -> None:
        for weg in self._abmelden:
            weg()
        self._abmelden.clear()
        for weg in self._nachlauf.values():
            weg()
        self._nachlauf.clear()

    def _speichern(self) -> None:
        self.store.async_delay_save(lambda: self.sp, 2)

    @callback
    def _werte_gelesen(self, event: Any) -> None:
        if (event.data or {}).get("herkunft") == DOMAIN:
            self._anstossen("lesen")

    @callback
    def _anstossen(self, teil: str) -> None:
        """Der Assistent hat Neues – kurz sammeln, dann nur diesen Teil neu lesen (er meldet sich oft)."""
        if teil in self._nachlauf:
            return

        async def los(_jetzt: Any = None) -> None:
            self._nachlauf.pop(teil, None)
            await self.aktualisieren(f"neu:{teil}", teile={teil})

        self._nachlauf[teil] = async_call_later(self.hass, NACHLAUF_S, los)

    async def _zeitplan(self, *_: Any) -> None:
        await self.aktualisieren("zeitplan")

    def haushalt(self) -> list[str]:
        """Personen im Haushalt: die Personen in Home Assistant (Anzeigename), wie im peBs Assistenten."""
        namen: list[str] = []
        for zustand in self.hass.states.async_all("person"):
            name = str(zustand.attributes.get("friendly_name") or zustand.entity_id.split(".", 1)[-1]).strip()
            if name and name not in namen:
                namen.append(name)
        return sorted(namen)

    def _hat(self, dienst: str) -> bool:
        return self.hass.services.has_service(ASSISTENT_DOMAIN, dienst)

    # ------------------------------------------------------------ Lesen und Rechnen

    async def aktualisieren(self, grund: str = "hand", teile: set[str] | None = None) -> dict[str, Any]:
        """Befunde lesen (teile: dok, lesen – ohne: beide) und neu rechnen."""
        async with self._sperre:
            teile = teile or {"dok", "lesen"}
            self.stand["laeuft"] = True
            async_dispatcher_send(self.hass, SIGNAL_NEU)
            fehler: list[str] = []
            stand: dict[str, Any] = dict(self.stand.get("quellen") or {})
            zahlen = {"neu": 0, "geaendert": 0, "weg": 0}
            if "dok" in teile:
                try:
                    dok = await quellen.belege_holen(self.hass)
                    if dok.get("da") and not dok.get("alt"):
                        self._belege_uebernehmen(dok["dokumente"], zahlen)
                    stand["assistent"] = {"da": bool(dok.get("da")), "alt": bool(dok.get("alt")),
                                          "befunde": len(dok.get("dokumente") or [])}
                except quellen.QuelleFehler as err:
                    fehler.append(str(err))
            if "lesen" in teile:
                try:
                    lesen = await quellen.lesen_holen(self.hass)
                    if lesen.get("da"):
                        self._lesen_uebernehmen(lesen["eintraege"], zahlen)
                    stand["lesen"] = {"da": bool(lesen.get("da")),
                                      "auftraege": sum(1 for x in self.sp["lesen"].values()
                                                       if x.get("status") in OFFEN),
                                      "naechster_lauf": lesen.get("naechster_lauf") or ""}
                except quellen.QuelleFehler as err:
                    fehler.append(str(err))
            zahlen["weg"] += logik.doppelte_entfernen(self.sp)
            self._rechnen()
            if logik.dubletten_aussortieren(self.sp, self.berechnet["befunde"], _jetzt()):  # ab 1.3.0
                self._rechnen()
            self._speichern()
            self.stand.update(zeit=_jetzt(), laeuft=False, fehler=fehler, quellen=stand, grund=grund)
            if fehler:
                _LOGGER.warning("%s: %s", NAME, "; ".join(fehler))
        self._melden()
        if "lesen" in teile and not fehler and self._weiter_nachholen():
            await self._nachholen()
        return {"ok": not fehler, "fehler": "; ".join(fehler), **zahlen, "befunde": len(self.sp["befunde"])}

    def _weiter_nachholen(self) -> bool:
        """Nachholen geht von selbst weiter (ab 1.0.1): Es sind noch Befunde übrig, der letzte Schub hat welche an
        Claude gegeben, und alle davon sind beantwortet. Gibt ein Schub nichts mehr ab, ist Schluss."""
        n = self.sp["nachholen"]
        return bool(n.get("rest") and n.get("neu") and not n.get("fehler") and self._hat(ASSISTENT_NACHHOLEN)
                    and not any(x.get("status") in OFFEN for x in self.sp["lesen"].values()))

    def _belege_uebernehmen(self, dokumente: list[dict[str, Any]], zahlen: dict[str, int]) -> None:
        """Laborbefunde aus dem Assistenten: neue übernehmen, geänderte erneuern, verschwundene entfernen. Hat Claude
        einen Befund nach der Auswertung über „Werte lesen“ neu gelesen, bleiben diese Werte, bis der Assistent ihn neu
        auswertet – Person und Titel kommen trotzdem aus dem Assistenten."""
        da: set[str] = set()
        heute = dt_util.now().date()
        for d in dokumente:
            bid = logik.kennung_sauber(d.get("id"))
            if not bid or not isinstance(d.get("labor"), dict):
                continue
            da.add(bid)
            gelesen = self.sp["lesen"].get(bid) or {}
            alt = self.sp["befunde"].get(bid)
            if alt is not None and gelesen.get("uebernommen") and \
                    str(gelesen["uebernommen"]) >= str(d.get("stand") or ""):
                # die Werte aus „Werte lesen“ bleiben; der Befund gehört ab jetzt dem Assistenten (ab 1.74.1 stehen
                # sie dort am Dokument) – verschwindet das Dokument dort, verschwindet er hier mit
                alt.update(person=logik.txt(d.get("person"), 60), titel=logik.txt(d.get("titel"), 120), dok=bid,
                           quelle="assistent", abgeschlossen=bool(d.get("abgeschlossen")))
                continue
            zustand, _h = logik.befund_uebernehmen(self.sp, bid, d["labor"], {
                "quelle": "assistent", "dok": bid, "paperless_id": d.get("paperless_id"), "titel": d.get("titel"),
                "person": d.get("person"), "stand": d.get("stand"), "datum": d.get("datum"),
                "abgeschlossen": d.get("abgeschlossen")}, heute)
            if zustand in ("neu", "geaendert"):
                zahlen[zustand] += 1
        for bid, b in list(self.sp["befunde"].items()):
            if b.get("quelle") == "assistent" and bid not in da:
                self.sp["befunde"].pop(bid, None)
                zahlen["weg"] += 1

    def _lesen_uebernehmen(self, eintraege: list[dict[str, Any]], zahlen: dict[str, int]) -> None:
        """Antworten auf „Werte lesen“: ältere Befunde (d… ohne Werte im Assistenten, p<Paperless> nur in Paperless)
        und neu gelesene Befunde."""
        heute = dt_util.now().date()
        gemeldet = {logik.kennung_sauber(e.get("schluessel")) for e in eintraege}
        for bid, merk in self.sp["lesen"].items():
            if merk.get("status") in OFFEN and bid not in gemeldet:
                merk["status"] = "unbekannt"  # der Assistent kennt den Auftrag nicht (mehr)
        for e in eintraege:
            bid = logik.kennung_sauber(e.get("schluessel"))
            if not bid:
                continue
            merk = self.sp["lesen"].setdefault(bid, {})
            merk.update(auftrag=e.get("auftrag"), status=e.get("status"), antwort=logik.txt(e.get("antwort"), 400),
                        fehler=logik.txt(e.get("fehler"), 300), paperless_id=e.get("paperless_id"))
            if e.get("status") != "beantwortet":
                continue
            if merk.get("uebernommen") == (e.get("beantwortet") or "x"):
                continue
            beantwortet = e.get("beantwortet") or _jetzt()
            if not isinstance(e.get("labor"), dict):
                merk["uebernommen"] = beantwortet
                merk["fehler"] = merk.get("fehler") or "Claude hat keine Laborwerte gelesen."
                continue
            alt = self.sp["befunde"].get(bid) or {}
            dok = logik.kennung_sauber(e.get("dok")) or alt.get("dok") or (bid if bid.startswith("d") else "")
            zustand, hinweise = logik.befund_uebernehmen(self.sp, bid, e["labor"], {
                "quelle": "lesen" if alt.get("quelle") != "assistent" else "assistent", "dok": dok,
                "paperless_id": e.get("paperless_id"), "titel": alt.get("titel") or e.get("titel") or "",
                "person": logik.txt(e.get("person"), 60) or alt.get("person") or "", "stand": beantwortet,
                "datum": e.get("datum") or alt.get("datum") or ""}, heute)
            merk["uebernommen"] = beantwortet
            if zustand == "fehler":
                merk["fehler"] = "; ".join(hinweise) or "Claude hat keine Laborwerte gelesen."
            elif zustand in ("neu", "geaendert"):
                zahlen[zustand] += 1

    def _rechnen(self) -> None:
        self.berechnet = logik.stand_rechnen(self.sp, self.haushalt())

    def _melden(self) -> None:
        """Karte und Sensor neu zeichnen; andere Integrationen bekommen nur Zahlen (keine Werte)."""
        async_dispatcher_send(self.hass, SIGNAL_NEU)
        abdruck = f"{len(self.sp['befunde'])}:{self.berechnet['anzahl']}:{self.berechnet['letzter']}"
        if abdruck != self._abdruck:
            erst = not self._abdruck
            self._abdruck = abdruck
            if not erst:
                self.hass.bus.async_fire(EREIGNIS_NEU, {"befunde": len(self.sp["befunde"]),
                                                        "werte": self.berechnet["anzahl"]})

    async def _nach_aenderung(self) -> None:
        self._speichern()
        self._rechnen()
        self._melden()

    # ------------------------------------------------------------ Ausgaben

    def offen_anzahl(self) -> int:
        return len(logik.entscheidungen(self.berechnet, self.haushalt(), self.sp))

    def daten(self, _d: dict[str, Any] | None = None) -> dict[str, Any]:
        """Alles für die Karte (nur für Administratoren, siehe __init__)."""
        b = self.berechnet
        return {
            "version": VERSION, "heute": dt_util.now().date().isoformat(), "stand": self.stand,
            "personen": b["personen"], "werte": b["werte"], "befunde": b["befunde"], "anzahl": b["anzahl"],
            "gruppen": [{"key": g["key"], "name": g["name"], "icon": g["icon"]} for g in GRUPPEN],
            "namen": [{"key": k, "zu": v.get("zu") or "", "name": v.get("name") or ""}
                      for k, v in sorted(self.sp["namen"].items())],
            "offen": self.offen_anzahl(),
            "doppelt": [e["id"].partition(":")[2].split(",")
                        for e in logik.dubletten_fragen(self.sp, self.berechnet["befunde"])], "haushalt": self.haushalt(),
            "lesen": {bid: {k: v for k, v in x.items() if k in ("status", "antwort", "fehler", "auftrag")}
                      for bid, x in self.sp["lesen"].items()},
            "nachholen": self.sp["nachholen"],
            "assistent": self._hat(ASSISTENT_BELEGE), "lesen_moeglich": self._hat(ASSISTENT_LESEN),
            "nachholen_moeglich": self._hat(ASSISTENT_NACHHOLEN),
            **wissen.daten_ergaenzen(b, dt_util.now().date()),
        }

    # ------------------------------------------------------------ Dienste

    async def async_dienst(self, name: str, d: dict[str, Any]) -> dict[str, Any]:
        if name == "daten":
            return self.daten(d)
        if name == "aktualisieren":
            return await self.aktualisieren("hand")
        if name == "namen":  # für den peBs Assistenten: bekannte Werte, damit Claude sie gleich schreibt
            return {"ok": True, "version": VERSION, "namen": logik.namen_fuer_claude(self.berechnet)}
        if name == "verbund_suchen":
            return {"ok": True, "name": NAME, "karte": KARTE_TYP,
                    "treffer": logik.verbund_suchen(self.berechnet, d.get("bezuege"), KARTE_TYP)}
        if name == "verbund_korrektur":  # ab 1.2.0: im peBs Assistenten zurücknehmen bzw. wieder zählen
            stand = logik.korrektur_stand(self.berechnet, d, KARTE_TYP)
            aktion = str(d.get("aktion") or "stand")
            if aktion == "stand":
                return {"name": NAME, **stand}
            if aktion not in ("weg", "zurueck") or d.get("id") not in {p["id"] for p in stand["posten"]}:
                return {"ok": False, "fehler": "Diesen Befund gibt es nicht mehr."}
            return await self._befund_aendern({"id": d["id"], "aus": aktion == "weg"})
        if name == "befund":
            return await self._befund_aendern(d)
        if name == "wert":
            return await self._wert_aendern(d)
        if name == "zusammenfuehren":
            return await self._namen_aendern(d)
        if name == "ziel":  # ab 1.5.0
            erg = logik.ziel_setzen(self.sp, d.get("person"), d.get("key"), d.get("einheit"), d.get("von"),
                                    d.get("bis"), d.get("notiz"), _jetzt())
            if erg["ok"]:
                await self._nach_aenderung()
            return erg
        if name == "nachholen":
            return await self._nachholen(sofort=bool(d.get("sofort")))
        if name == "nachlesen":
            return await self._nachlesen(logik.kennung_sauber(d.get("id")), logik.txt(d.get("grund"), 500),
                                         sofort=bool(d.get("sofort")))
        if name == "assistent_offen":
            return self._assistent_offen()
        if name == "assistent_entscheiden":
            return await self._assistent_entscheiden(d)
        return {"ok": False, "fehler": f"Unbekannter Dienst {name}."}

    async def _person_setzen(self, bid: str, person: str | None) -> dict[str, Any]:
        """Für wen ein Befund ist. Liegt er als Dokument im Assistenten, wird die Person dort gesetzt (so steht sie
        überall gleich); sonst hier. person None = wieder automatisch."""
        b = self.sp["befunde"].get(bid)
        if b is None:
            return {"ok": False, "fehler": "Diesen Befund gibt es nicht (mehr)."}
        haushalt = self.haushalt()
        if person is not None:
            person = logik.txt(person, 60)
            if haushalt and person and person not in haushalt:
                return {"ok": False, "fehler": "Bitte eine Person aus dem Haushalt wählen."}
        h = self.sp["hand"].setdefault(bid, {})
        dok = b.get("dok") or ""
        if dok and self._hat(ASSISTENT_PERSON):
            r = await quellen.person_setzen(self.hass, dok, person)
            if isinstance(r, dict) and r.get("ok"):
                h.pop("person", None)
                b["person"] = logik.txt(((r.get("person") or {}).get("name")), 60) if person is None else person
                await self._nach_aenderung()
                return {"ok": True, "text": f"Für {person} – auch im peBs Assistenten." if person else
                        "Wieder automatisch – auch im peBs Assistenten."}
            _LOGGER.debug("%s: Person im Assistenten nicht gesetzt: %s", NAME, r)
        if person is None:
            h.pop("person", None)
        else:
            h["person"] = person
        await self._nach_aenderung()
        return {"ok": True, "text": f"Für {person}." if person else "Wieder automatisch."}

    async def _befund_aendern(self, d: dict[str, Any]) -> dict[str, Any]:
        bid = logik.kennung_sauber(d.get("id"))
        if bid not in self.sp["befunde"]:
            return {"ok": False, "fehler": "Diesen Befund gibt es nicht (mehr)."}
        if d.get("automatisch"):
            return await self._person_setzen(bid, None)
        if "person" in d:
            return await self._person_setzen(bid, logik.txt(d.get("person"), 60))
        if "aus" in d:
            h = self.sp["hand"].setdefault(bid, {})
            if d.get("aus"):
                h["aus"] = True
                text = "Der Befund zählt nicht mehr mit."
            else:
                if von := logik.dublette_weg(h):  # ab 1.3.0: sonst wäre er gleich wieder doppelt
                    self.sp["verschieden"][logik.paar_schluessel(bid, von)] = {"zeit": _jetzt()}
                text = "Der Befund zählt wieder mit."
            await self._nach_aenderung()
            return {"ok": True, "text": text}
        return {"ok": False, "fehler": "Was soll sich ändern? (person, automatisch oder aus)"}

    async def _wert_aendern(self, d: dict[str, Any]) -> dict[str, Any]:
        """Einen einzelnen Wert eines Befunds ausblenden (z. B. falsch gelesen) bzw. wieder zeigen."""
        bid = logik.kennung_sauber(d.get("befund"))
        wid = logik.txt(d.get("wert_id"), 120)
        b = self.sp["befunde"].get(bid)
        if b is None or not wid or not any(logik.wert_id(w) == wid for w in b.get("werte") or []):
            return {"ok": False, "fehler": "Diesen Wert gibt es nicht (mehr)."}
        h = self.sp["hand"].setdefault(bid, {})
        aus = [x for x in h.get("aus_werte") or [] if x != wid]
        if d.get("aus", True):
            aus.append(wid)
        h["aus_werte"] = aus
        if not aus:
            h.pop("aus_werte", None)
        await self._nach_aenderung()
        return {"ok": True, "text": "Ausgeblendet – der Wert davor gilt wieder." if d.get("aus", True) else
                "Wird wieder gezeigt."}

    async def _namen_aendern(self, d: dict[str, Any]) -> dict[str, Any]:
        aktion = logik.txt(d.get("aktion"), 20) or "zusammen"
        if aktion == "zusammen":
            erg = logik.zusammenfuehren(self.sp, logik.txt(d.get("von"), 80), logik.txt(d.get("nach"), 80))
        elif aktion == "trennen":
            erg = logik.trennen(self.sp, logik.txt(d.get("key"), 80))
        elif aktion == "umbenennen":
            erg = logik.umbenennen(self.sp, logik.txt(d.get("key"), 80), d.get("name"))
        else:
            return {"ok": False, "fehler": "aktion: zusammen, trennen oder umbenennen."}
        if erg.get("ok"):
            await self._nach_aenderung()
        return erg

    async def _nachholen(self, sofort: bool = False) -> dict[str, Any]:
        """Laborbefunde, die schon da sind, von Claude lesen lassen (über den peBs Assistenten)."""
        bekannte = sorted({int(b["paperless_id"]) for b in self.sp["befunde"].values() if b.get("paperless_id")}
                          | {int(x["paperless_id"]) for x in self.sp["lesen"].values()
                             if isinstance(x.get("paperless_id"), int) and not isinstance(x.get("paperless_id"), bool)})
        bekannte_dok = sorted({b["dok"] for b in self.sp["befunde"].values() if b.get("dok")}
                              | {k for k in self.sp["lesen"] if k.startswith("d")})
        erg = await quellen.nachholen(self.hass, bekannte, bekannte_dok, NACHHOLEN_JE_LAUF, sofort)
        self.sp["nachholen"] = {"zeit": _jetzt(), "gefunden": erg.get("gefunden"), "neu": len(erg.get("neu") or []),
                                "rest": erg.get("rest") or 0, "fehler": "" if erg.get("ok") else
                                (erg.get("fehler") or "Nicht nachgeholt."), "hinweis": erg.get("hinweis") or ""}
        for e in erg.get("neu_auftraege") or []:
            if isinstance(e, dict) and (bid := logik.kennung_sauber(e.get("schluessel"))):
                self.sp["lesen"][bid] = {**(self.sp["lesen"].get(bid) or {}), "auftrag": e.get("auftrag"),
                                         "status": "geplant", "paperless_id": e.get("paperless_id")}
        await self._nach_aenderung()
        if not erg.get("ok"):
            return {"ok": False, "fehler": self.sp["nachholen"]["fehler"]}
        neu = len(erg.get("neu") or [])
        return {"ok": True, "text": (f"{neu} Laborbefund{'e' if neu != 1 else ''} an Claude gegeben – "
                                     f"{'gleich' if sofort else 'beim nächsten Lauf'}." if neu else
                                     erg.get("hinweis") or "Keine weiteren Laborbefunde gefunden.")}

    async def _nachlesen(self, bid: str, grund: str, sofort: bool = False) -> dict[str, Any]:
        """Claude liest einen Befund noch einmal – mit den Seitenbildern aus Paperless (Werte lesen im Assistenten)."""
        b = self.sp["befunde"].get(bid)
        if not b:
            return {"ok": False, "fehler": "Diesen Befund gibt es nicht (mehr)."}
        if not b.get("paperless_id"):
            return {"ok": False, "fehler": "Der Befund liegt nicht in Paperless – Claude kann ihn nicht neu lesen."}
        titel = b.get("titel") or f"Laborbefund {b.get('labor') or ''} {logik.datum_de(b.get('datum') or '')}".strip()
        hinweis = grund or ("Lies jeden Wert mit den Bildern genau nach – Name, Wert, Einheit, Referenzbereich und das "
                            "Datum der Abnahme.")
        erg = await quellen.lesen_beauftragen(self.hass, bid, int(b["paperless_id"]), titel, hinweis, sofort)
        if erg.get("ok"):
            self.sp["lesen"][bid] = {**(self.sp["lesen"].get(bid) or {}), "auftrag": erg.get("auftrag"),
                                     "status": "geplant", "antwort": "", "fehler": "",
                                     "paperless_id": b["paperless_id"]}
            await self._nach_aenderung()
            return {"ok": True, "text": "Claude liest den Befund gleich neu." if sofort else
                    "Claude liest den Befund beim nächsten Lauf neu."}
        return {"ok": False, "fehler": erg.get("fehler") or "Nicht beauftragt."}

    def _assistent_offen(self) -> dict[str, Any]:
        befunde = self.berechnet["befunde"]
        return {"ok": True, "name": NAME, "meldungen": logik.dubletten_meldungen(self.sp, befunde), "gruppen": [
            {"key": "person", "titel": "Laborwerte: Für wen ist der Befund?", "icon": "mdi:test-tube",
             "text": "Laborbefunde, bei denen Claude nicht erkennen konnte, für wen sie sind. „Person wählen …“ "
                     "öffnet die Auswahl – die Werte kommen dann in die Tabelle dieser Person in peBs Laborwerte; die "
                     "Person gilt auch für das Dokument hier im Assistenten.\n"
                     "„Nicht mitzählen“ nimmt den Befund aus peBs Laborwerte (z. B. wenn es gar kein Befund ist).",
             "leer": "Bei allen Laborbefunden ist klar, für wen sie sind.",
             "eintraege": logik.entscheidungen(self.berechnet, self.haushalt(), self.sp), "verworfen": []},
            {"key": "doppelt", "titel": "Laborwerte: Befund doppelt?", "icon": "mdi:content-duplicate",
             "text": "Zwei Laborbefunde vom selben Tag mit fast denselben Werten. Beide stehen direkt unter der Frage, "
                     "abweichende Werte sind hervorgehoben.\n"
                     "Sind alle Werte gleich, sortiert peBs Laborwerte den neueren selbst aus und meldet es nur.",
             "leer": "Kein Laborbefund doppelt.", "eintraege": logik.dubletten_fragen(self.sp, befunde),
             "verworfen": []},
        ]}

    async def _assistent_entscheiden(self, d: dict[str, Any]) -> dict[str, Any]:
        eid = logik.txt(d.get("id"), 120)
        aktion = logik.txt(d.get("aktion"), 40)
        werte = d.get("werte") if isinstance(d.get("werte"), dict) else {}
        if logik.txt(d.get("gruppe"), 40) == "meldung":  # ab 1.3.0: „OK“ bzw. „Zurückholen“ an „war eine Dublette“
            h = self.sp["hand"].get(eid) or {}
            if eid not in self.sp["befunde"] or not h.get("doppelt_auto"):
                return {"ok": False, "fehler": "Diese Meldung gibt es nicht mehr."}
            if aktion == "zurueck":
                return await self._befund_aendern({"id": eid, "aus": False})
            if aktion != "ok":
                return {"ok": False, "fehler": "Unbekannte Aktion."}
            h["doppelt_gesehen"] = True
            await self._nach_aenderung()
            return {"ok": True, "text": "Gesehen."}
        art, _, bid = eid.partition(":")
        if art == "doppelt":
            return await self._doppelt(bid.split(","), aktion)
        if art != "befund" or bid not in self.sp["befunde"]:
            return {"ok": False, "fehler": "Unbekannter Eintrag."}
        if aktion == "person":
            person = logik.txt(werte.get("person"), 60)
            if not person:
                return {"ok": False, "fehler": "Bitte eine Person wählen."}
            erg = await self._person_setzen(bid, person)
        elif aktion == "aus":
            erg = await self._befund_aendern({"id": bid, "aus": True})
        else:
            return {"ok": False, "fehler": "Unbekannte Aktion."}
        return {"ok": bool(erg.get("ok")), "text": erg.get("text") or "", "fehler": erg.get("fehler") or ""}

    async def _doppelt(self, ids: list[str], aktion: str) -> dict[str, Any]:
        """Antwort auf „Ist das doppelt?“: ids = [bleibt, doppelt]."""
        if len(ids) != 2 or any(x not in self.sp["befunde"] for x in ids):
            return {"ok": False, "fehler": "Diese Befunde gibt es nicht mehr."}
        if aktion == "ja":
            self.sp["hand"].setdefault(ids[1], {}).update(aus=True, doppelt_von=ids[0])
            text = "Der doppelte Befund zählt nicht mehr mit."
        elif aktion == "nein":
            self.sp["verschieden"][logik.paar_schluessel(*ids)] = {"zeit": _jetzt()}
            text = "Gemerkt: zwei verschiedene Befunde."
        else:
            return {"ok": False, "fehler": "Unbekannte Aktion."}
        await self._nach_aenderung()
        return {"ok": True, "text": text}

    # ------------------------------------------------------------ Wo stehen die Karten?

    async def ort(self) -> dict[str, Any]:
        """Wo stehen die Karten (eigene, peBs Assistent)? Erste Fundstelle je Karte, 10 Minuten gemerkt."""
        if self._orte and time.monotonic() - self._orte_zeit < ORTE_S:
            return self._orte
        typen = {KARTE_TYP: "eigen", "custom:pebs-assistent-karte": "assistent"}
        gefunden: dict[str, Any] = {}
        try:
            lovelace = self.hass.data.get("lovelace")
            dashboards = getattr(lovelace, "dashboards", None)
            if dashboards is None and isinstance(lovelace, dict):
                dashboards = lovelace.get("dashboards")
            panels = self.hass.data.get("frontend_panels") or {}
            for url_path, dash in list((dashboards or {}).items()):
                try:
                    cfg = await dash.async_load(False)
                except Exception:  # noqa: BLE001 – leeres oder fehlerhaftes Dashboard
                    continue
                if not isinstance(cfg, dict):
                    continue
                basis = url_path or "lovelace"
                panel = panels.get(basis) if isinstance(panels, dict) else None
                dash_titel = str(getattr(panel, "sidebar_title", None) or "").strip() or (
                    "Übersicht" if basis == "lovelace" else basis)
                for nr, ansicht in enumerate(cfg.get("views") or []):
                    if not isinstance(ansicht, dict):
                        continue
                    for karte in _karten(ansicht):
                        schluessel = typen.get(karte["type"])
                        eng = bool(karte.get("nur_tab"))
                        if schluessel and (schluessel not in gefunden or (gefunden[schluessel]["eng"] and not eng)):
                            name = str(ansicht.get("title") or "").strip()
                            gefunden[schluessel] = {"titel": " › ".join(x for x in (dash_titel, name) if x),
                                                    "pfad": f"/{basis}/{ansicht.get('path') or nr}", "eng": eng}
        except Exception:  # noqa: BLE001 – ohne Fundstelle bleibt der Sprung aus
            _LOGGER.debug("%s: Karten in den Dashboards nicht gefunden", NAME, exc_info=True)
        for ort in gefunden.values():
            ort.pop("eng", None)
        self._orte = gefunden
        self._orte_zeit = time.monotonic()
        return gefunden
