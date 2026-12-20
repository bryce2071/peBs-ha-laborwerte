"""Dienste des peBs Assistenten – Befunde lesen und Claude beauftragen.

- ``labor_belege``: ausgewertete Laborbefunde mit dem Feld „labor“ (Werte, die Claude bei der Auswertung gelesen hat).
- ``werte_lesen``: aktion stand – Antworten auf „Werte lesen“ mit ``labor``; aktion neu mit art labor – einen Befund
  (neu) lesen lassen, mit den Seitenbildern aus Paperless.
- ``labor_nachholen``: Laborbefunde, die schon da sind (im Assistenten ohne Werte oder nur in Paperless), an Claude geben.
- ``person``: Für wen ein Dokument ist – so steht die Person überall gleich (Assistent, Kostenaufstellung, hier).
"""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant

from .const import (
    ASSISTENT_BELEGE,
    ASSISTENT_DOMAIN,
    ASSISTENT_LESEN,
    ASSISTENT_NACHHOLEN,
    ASSISTENT_PERSON,
    DOMAIN,
)


class QuelleFehler(Exception):
    """Der peBs Assistent antwortet nicht wie erwartet."""


async def _dienst(hass: HomeAssistant, dienst: str, daten: dict[str, Any]) -> dict[str, Any] | None:
    if not hass.services.has_service(ASSISTENT_DOMAIN, dienst):
        return None
    try:
        r = await hass.services.async_call(ASSISTENT_DOMAIN, dienst, daten, blocking=True, return_response=True)
    except Exception as err:  # noqa: BLE001 – die Meldung kommt in den Stand der Karte
        raise QuelleFehler(f"{ASSISTENT_DOMAIN}.{dienst}: {err}") from err
    return r if isinstance(r, dict) else {}


def assistent_da(hass: HomeAssistant) -> bool:
    return hass.services.has_service(ASSISTENT_DOMAIN, "offene_dokumente")


async def belege_holen(hass: HomeAssistant) -> dict[str, Any]:
    """Laborbefunde aus dem peBs Assistenten. alt = der Assistent ist zu alt (kennt den Dienst noch nicht)."""
    if not assistent_da(hass):
        return {"da": False, "dokumente": []}
    r = await _dienst(hass, ASSISTENT_BELEGE, {})
    if r is None:
        return {"da": True, "alt": True, "dokumente": []}
    if not r.get("ok"):
        raise QuelleFehler(f"peBs Assistent: {r.get('fehler') or 'Laborbefunde nicht lesbar'}")
    return {"da": True, "dokumente": [d for d in r.get("dokumente") or [] if isinstance(d, dict)]}


async def lesen_holen(hass: HomeAssistant) -> dict[str, Any]:
    """Stand der Aufträge „Werte lesen“ dieser Integration (mit den gelesenen Befunden)."""
    r = await _dienst(hass, ASSISTENT_LESEN, {"aktion": "stand", "herkunft": DOMAIN})
    if r is None:
        return {"da": False, "eintraege": []}
    if not r.get("ok"):
        raise QuelleFehler(f"peBs Assistent (Werte lesen): {r.get('fehler') or 'nicht lesbar'}")
    return {"da": True, "eintraege": [e for e in r.get("eintraege") or [] if isinstance(e, dict)],
            "naechster_lauf": r.get("naechster_lauf")}


async def lesen_beauftragen(hass: HomeAssistant, schluessel: str, paperless_id: int, titel: str, hinweis: str,
                            sofort: bool) -> dict[str, Any]:
    """Einen Laborbefund von Claude (neu) lesen lassen – mit den Seitenbildern aus Paperless."""
    try:
        r = await _dienst(hass, ASSISTENT_LESEN, {
            "aktion": "neu", "art": "labor", "herkunft": DOMAIN, "schluessel": schluessel,
            "paperless_id": paperless_id, "titel": titel[:120], "hinweis": hinweis,
            "wann": "sofort" if sofort else "lauf", "text": f"Laborbefund lesen: {titel}"[:300]})
    except QuelleFehler as err:
        return {"ok": False, "fehler": str(err)}
    if r is None:
        return {"ok": False, "fehler": "Der peBs Assistent kann keine Laborbefunde lesen – bitte auf 1.74.0 "
                                       "aktualisieren."}
    return r


async def nachholen(hass: HomeAssistant, bekannte: list[int], bekannte_dok: list[str], maximal: int,
                    sofort: bool) -> dict[str, Any]:
    """Laborbefunde, die schon da sind, an Claude geben (der Assistent sucht sie)."""
    try:
        r = await _dienst(hass, ASSISTENT_NACHHOLEN, {
            "herkunft": DOMAIN, "bekannte": bekannte, "bekannte_dokumente": bekannte_dok, "max": maximal,
            "wann": "sofort" if sofort else "lauf"})
    except QuelleFehler as err:
        return {"ok": False, "fehler": str(err)}
    if r is None:
        return {"ok": False, "fehler": "Der peBs Assistent kann noch keine Laborbefunde nachholen – bitte auf "
                                       "1.74.0 aktualisieren."}
    return r


async def person_setzen(hass: HomeAssistant, dok: str, person: str | None) -> dict[str, Any] | None:
    """Für wen ein Dokument im Assistenten ist – person None = wieder automatisch (None: Assistent ohne den Dienst)."""
    daten: dict[str, Any] = {"id": dok, "automatisch": True} if person is None else {"id": dok, "person": person}
    try:
        return await _dienst(hass, ASSISTENT_PERSON, daten)
    except QuelleFehler as err:
        return {"ok": False, "fehler": str(err)}
