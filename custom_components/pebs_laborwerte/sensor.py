"""Sensor: Anzahl der Laborwerte (neuester Stand aller Personen). Bewusst ohne Werte und ohne Angaben je Person –
Zustände sieht jeder Benutzer von Home Assistant, und der Verlauf bleibt in der Datenbank."""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN, NAME, SIGNAL_NEU, VERSION


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    async_add_entities([LaborwerteSensor(entry)])


class LaborwerteSensor(SensorEntity):
    _attr_has_entity_name = True
    _attr_name = None
    _attr_icon = "mdi:test-tube"
    _attr_native_unit_of_measurement = "Werte"
    _unrecorded_attributes = frozenset({"befunde", "letzter_befund", "offen", "stand", "version"})

    def __init__(self, entry: ConfigEntry) -> None:
        self._entry = entry
        self._attr_unique_id = f"{DOMAIN}_werte"
        self.entity_id = f"sensor.{DOMAIN}"
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry.entry_id)}, name=NAME,
                                            entry_type=DeviceEntryType.SERVICE, sw_version=VERSION,
                                            manufacturer="peBs")

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_NEU, self._neu))

    @callback
    def _neu(self) -> None:
        self.async_write_ha_state()

    @property
    def native_value(self) -> int | None:
        kern = getattr(self._entry, "runtime_data", None)
        return None if kern is None else int(kern.berechnet.get("anzahl") or 0)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        kern = getattr(self._entry, "runtime_data", None)
        if kern is None:
            return {}
        return {"befunde": sum(1 for b in kern.berechnet.get("befunde") or [] if not b.get("aus")),
                "letzter_befund": kern.berechnet.get("letzter") or None, "offen": kern.offen_anzahl(),
                "stand": kern.stand.get("zeit"), "version": VERSION}
