"""Konstanten für peBs Laborwerte."""

from __future__ import annotations

from typing import Final

DOMAIN: Final = "pebs_laborwerte"
NAME: Final = "peBs Laborwerte"
VERSION: Final = "1.12.0"

SPEICHER_SCHLUESSEL: Final = DOMAIN
SPEICHER_VERSION: Final = 1
# Doppelte Befunde (ab 1.3.0): so viele gemeinsame Werte, Anteil am größeren Befund, Anteil gleicher Werte für die Frage
DOPPELT_WERTE: Final = 3
DOPPELT_ANTEIL: Final = 0.9
DOPPELT_GLEICH: Final = 0.7
SIGNAL_NEU: Final = f"{DOMAIN}_neu"  # Dispatcher: neue Daten (Karte, Sensor)
EREIGNIS_NEU: Final = f"{DOMAIN}_neu"  # Ereignis für andere Integrationen (nur Zahlen, keine Werte)

STATIC_URL: Final = "/pebs_laborwerte_static"
KARTE_TYP: Final = "custom:pebs-laborwerte-karte"
KARTE_URL: Final = f"{STATIC_URL}/pebs-laborwerte-karte.js?v={VERSION}"
WS_ORT: Final = f"{DOMAIN}/ort"
WS_ABO: Final = f"{DOMAIN}/abonnieren"

START_VERZOEGERUNG_S: Final = 90  # nach dem Start: erst lesen, wenn der peBs Assistent geladen ist
INTERVALL_MIN: Final = 60  # zur Sicherheit stündlich neu lesen (sonst auf Signal)
NACHLAUF_S: Final = 20  # Signale des Assistenten kurz sammeln (er meldet sich oft)
ORTE_S: Final = 10 * 60  # Fundstellen der Karten so lange merken

# peBs Assistent (ab 1.74.0): Laborbefunde mit Werten (Feld „labor“ der Auswertung), „Werte lesen“ mit art labor für
# ältere Befunde und zum Neu-Lesen, Person eines Dokuments (Dienst person)
ASSISTENT_DOMAIN: Final = "pebs_assistent"
ASSISTENT_BELEGE: Final = "labor_belege"
ASSISTENT_LESEN: Final = "werte_lesen"
ASSISTENT_NACHHOLEN: Final = "labor_nachholen"
ASSISTENT_PERSON: Final = "person"
ASSISTENT_SIGNAL: Final = "pebs_assistent_neu"
ASSISTENT_EREIGNIS_WERTE: Final = "pebs_assistent_werte_gelesen"
NACHHOLEN_JE_LAUF: Final = 6  # so viele ältere Befunde gibt „Nachholen“ auf einmal an Claude (ein Lauf schafft 15)

# Dienste
DIENST_DATEN: Final = "daten"
DIENST_AKTUALISIEREN: Final = "aktualisieren"
DIENST_NAMEN: Final = "namen"  # für den peBs Assistenten: bekannte Namen der Werte – Claude schreibt sie genau so
DIENST_BEFUND: Final = "befund"  # Person eines Befunds, nicht mitzählen
DIENST_WERT: Final = "wert"  # einen einzelnen Wert ausblenden bzw. wieder zeigen
DIENST_ZUSAMMENFUEHREN: Final = "zusammenfuehren"  # zwei Werte zu einem, umbenennen, wieder trennen
DIENST_ZIEL: Final = "ziel"  # ab 1.5.0: eigenes Ziel je Person und Wert
DIENST_NACHHOLEN: Final = "nachholen"
DIENST_NACHLESEN: Final = "nachlesen"
DIENST_ASSISTENT_OFFEN: Final = "assistent_offen"
DIENST_ASSISTENT_ENTSCHEIDEN: Final = "assistent_entscheiden"
# peBs-Verbund: Zentrale im peBs Assistenten (docs/verbund.md dort) – Befunde zu Bezügen anderer Integrationen
DIENST_VERBUND_SUCHEN: Final = "verbund_suchen"
DIENST_VERBUND_KORREKTUR: Final = "verbund_korrektur"  # ab 1.2.0
DIENSTE: Final = (DIENST_DATEN, DIENST_AKTUALISIEREN, DIENST_NAMEN, DIENST_BEFUND, DIENST_WERT,
                  DIENST_ZUSAMMENFUEHREN, DIENST_ZIEL, DIENST_NACHHOLEN, DIENST_NACHLESEN, DIENST_ASSISTENT_OFFEN,
                  DIENST_ASSISTENT_ENTSCHEIDEN, DIENST_VERBUND_SUCHEN, DIENST_VERBUND_KORREKTUR)
NUR_ANTWORT: Final = (DIENST_DATEN, DIENST_NAMEN, DIENST_ASSISTENT_OFFEN, DIENST_VERBUND_SUCHEN)

MAX_WERTE_JE_BEFUND: Final = 300
MAX_FRUEHER: Final = 40  # frühere Messungen je Wert in „daten“
MAX_NAMEN_FUER_CLAUDE: Final = 300
ZU_ENTSCHEIDEN_MAX: Final = 50

# Gruppen für die Tabelle. Reihenfolge zählt; ein Wert kommt in die erste Gruppe, deren Wortteil im Schlüssel steckt
# (Schlüssel = Name klein, ohne Umlaute, Leer- und Satzzeichen – siehe logik.schluessel). Nur zur Anzeige.
GRUPPEN: Final = (
    {"key": "urin", "name": "Urin", "icon": "mdi:cup-outline",
     "teile": ("imurin", "urin", "sediment", "albuminkreatinin", "uacr", "mikroalbumin", "spezgewicht", "uringewicht",
               "nitrit", "urobilinogen")},
    {"key": "diabetes", "name": "Blutzucker & Diabetes", "icon": "mdi:water-outline",
     "teile": ("hba1c", "glukose", "blutzucker", "insulin", "cpeptid", "fruktosamin", "gad", "ia2", "znt8", "iaa",
               "inselzell", "ica", "keton", "hydroxybutyrat")},
    {"key": "blutbild", "name": "Blutbild", "icon": "mdi:water",
     "teile": ("haemoglobin", "haematokrit", "erythrozyten", "leukozyten", "thrombozyten", "mcv", "mchc", "mch",
               "rdw", "mpv", "neutrophile", "lymphozyten", "monozyten", "eosinophile", "basophile", "granulozyten",
               "retikulozyten", "stabkernige", "segmentkernige")},
    {"key": "fette", "name": "Blutfette", "icon": "mdi:oil",
     "teile": ("cholesterin", "triglycerid", "lipoprotein", "lpa", "apolipo", "apob", "apoa", "ldl", "hdl",
               "nonhdl")},
    {"key": "leber", "name": "Leber & Galle", "icon": "mdi:stomach",
     "teile": ("gpt", "got", "ggt", "gammagt", "alkalischephosphatase", "bilirubin", "albumin", "cholinesterase",
               "che", "ldh", "gldh", "lipase", "amylase")},
    {"key": "niere", "name": "Niere", "icon": "mdi:kidney",
     "teile": ("kreatinin", "egfr", "harnstoff", "harnsaeure", "cystatin")},
    {"key": "schilddruese", "name": "Schilddrüse", "icon": "mdi:butterfly-outline",
     "teile": ("tsh", "ft3", "ft4", "trijod", "thyroxin", "tpo", "trak", "thyreoglobulin", "calcitonin")},
    {"key": "mineral", "name": "Mineralstoffe & Eisen", "icon": "mdi:atom",
     "teile": ("natrium", "kalium", "calcium", "magnesium", "phosphat", "chlorid", "eisen", "ferritin",
               "transferrin", "zink", "selen", "kupfer", "jod")},
    {"key": "vitamine", "name": "Vitamine", "icon": "mdi:pill",
     "teile": ("vitamin", "folsaeure", "holotc", "holotranscobalamin", "cobalamin", "b12", "homocystein")},
    {"key": "entzuendung", "name": "Entzündung & Immunsystem", "icon": "mdi:fire",
     "teile": ("crp", "bsg", "blutsenkung", "procalcitonin", "pct", "interleukin", "il6", "rheuma", "ana", "anticcp",
               "transglutaminase", "ttg", "gliadin", "endomysium", "iga", "igg", "igm", "ige", "komplement",
               "antikoerper")},
    {"key": "gerinnung", "name": "Gerinnung", "icon": "mdi:bandage",
     "teile": ("quick", "inr", "ptt", "fibrinogen", "ddimer", "thrombinzeit", "antithrombin")},
    {"key": "hormone", "name": "Hormone", "icon": "mdi:molecule",
     "teile": ("testosteron", "oestradiol", "estradiol", "progesteron", "prolaktin", "cortisol", "kortisol", "lh",
               "fsh", "shbg", "dhea", "amh", "parathormon", "pth", "wachstumshormon", "igf", "hcg")},
    {"key": "eiweiss", "name": "Eiweiß & Stoffwechsel", "icon": "mdi:flask-outline",
     "teile": ("eiweiss", "protein", "elektrophorese", "ck", "kreatinkinase", "troponin", "ntprobnp", "bnp",
               "laktat", "ammoniak")},
    {"key": "sonstiges", "name": "Weitere Werte", "icon": "mdi:test-tube", "teile": ()},
)
GRUPPE_IDS: Final = tuple(g["key"] for g in GRUPPEN)
