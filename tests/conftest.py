"""Gemeinsame Hilfen: Attrappen laden und erfundene Laborbefunde.

Alle Namen, Labore und Werte sind frei erfunden (Musterstadt) – das Repo ist öffentlich.
"""

from __future__ import annotations

import copy
from pathlib import Path
import sys
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import ha_attrappe  # noqa: E402

ha_attrappe.installieren()

PAKET = Path(__file__).resolve().parents[1] / "custom_components" / "pebs_laborwerte"
HAUSHALT = ["Anna", "Ben", "Mia"]


def w(name: str, wert: str, einheit: str = "", referenz: str = "", **mehr: Any) -> dict[str, Any]:
    return {"name": name, "wert": wert, "einheit": einheit, "referenz": referenz, **mehr}


# Juni: großer Befund für Anna (Labor Musterstadt)
BEFUND_JUNI = {
    "datum": "2026-06-10", "labor": "Labor Musterstadt", "sicherheit": "hoch",
    "werte": [
        w("HbA1c", "6,9", "%", "4,0–6,0", markierung="hoch"),
        w("Glukose nüchtern", "132", "mg/dl", "70-100"),
        w("LDL-Cholesterin", "118", "mg/dl", "<116"),
        w("TSH", "2,1", "mU/l", "0,27–4,2"),
        w("Kreatinin (Serum)", "0,8", "mg/dl", "0,5 - 0,9"),
    ],
}
# November: nur zwei Werte – die ersetzen die alten, der Rest bleibt vom Juni
BEFUND_NOVEMBER = {
    "datum": "2026-11-20", "labor": "Praxis Dr. Muster",
    "werte": [w("HbA1c", "6,6", "%", "4,0-6,0"), w("Glucose nüchtern", "118", "mg/dl", "70–100")],
}
# Ein alter Befund, der erst später hochgeladen wird: ersetzt nichts, steht unter „Frühere Werte“
BEFUND_ALT = {
    "datum": "2025-12-01", "labor": "Labor Musterstadt",
    "werte": [w("HbA1c", "7,4", "%", "4,0–6,0", markierung="hoch"), w("Ferritin", "45", "ng/ml", "15–150")],
}
# Für Mia (Claude schreibt den ganzen Namen); Vitamin D ohne Markierung, aber unter der Referenz
BEFUND_MIA = {
    "datum": "2026-10-02", "labor": "Kinderarztpraxis Muster", "fuer": "Mia Muster",
    "werte": [w("Hämoglobin", "13,1", "g/dl", "11,5–15,5"), w("25-OH-Vitamin D", "18", "ng/ml", "30–100"),
              w("TSH basal", "1,9", "mU/l", "0,5–4,5"), w("Glukose im Urin", "negativ", "", "negativ")],
}
# Ohne erkennbare Person
BEFUND_OHNE = {
    "datum": "2026-09-01", "labor": "Labor Nirgendwo",
    "werte": [w("CRP", "<0,5", "mg/l", "<5"), w("Leukozyten", "6,2", "/nl", "4,0–10,0")],
}


def befunde() -> dict[str, dict[str, Any]]:
    return copy.deepcopy({"d1": BEFUND_JUNI, "d2": BEFUND_NOVEMBER, "d3": BEFUND_MIA, "d4": BEFUND_OHNE})


def assistent_dokumente() -> list[dict[str, Any]]:
    """So liefert der peBs Assistent sie mit labor_belege."""
    personen = {"d1": "Anna", "d2": "Anna", "d3": "", "d4": ""}
    return [{"id": bid, "paperless_id": 500 + i, "titel": f"Laborbefund {bid}", "datum": b["datum"],
             "person": personen[bid], "stand": f"2026-12-1{i}T10:00:00+01:00", "labor": b}
            for i, (bid, b) in enumerate(befunde().items())]
