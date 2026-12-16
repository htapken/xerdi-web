# XERDi Web

(E)ER-Diagramme nach Elmasri/Navathe im Browser zeichnen und in SQL für gängige Datenbanken überführen. XERDi Web ist eine Neuentwicklung des Java-Programms XERDi als reine Webanwendung: Es läuft ohne Server und überträgt keine Daten.

![Beispieldiagramm in Elmasri/Navathe-Notation](docs/beispiel-elmasri.svg)

## Funktionen

**Modellieren**
- Starke und schwache Entitäten, binäre, rekursive und n-stellige Beziehungen, identifizierende Beziehungen
- Einfache, zusammengesetzte, mehrwertige und abgeleitete Attribute, Primärschlüssel, partielle Schlüssel und Schlüsselkandidaten
- Generalisierung und Spezialisierung, disjunkt oder überlappend, total oder partiell
- Domänen mit 12 Datentypen, Wertebereich, Muster, Aufzählung, Default-Wert und NOT NULL
- Notationen Elmasri/Navathe, Kleuker und Krähenfuß, jederzeit umschaltbar
- Fortlaufende Strukturprüfung, Business-Rules, Farben, Übersichtskarte, Rückgängig und Wiederherstellen

**Überführen**
- EER → ER mit den vier Optionen nach Elmasri/Navathe, einzeln oder für alle Generalisierungen
- ER → relationales Schema in sieben Schritten, jeder Zwischenstand ist einsehbar
- SQL für PostgreSQL, MySQL/MariaDB, SQLite, Oracle und SQL Server, dazu die neun Dialekte des ursprünglichen XERDi
- Skript kopieren, speichern oder direkt in eine Datenbank schreiben (siehe unten)

**Austauschen**
- Liest und schreibt die `.eer`-Dateien des ursprünglichen XERDi, komprimiert oder als XML
- Bilder als PNG, JPG, SVG, EPS und PDF, Dokumentation als HTML und PDF
- Oberfläche auf Deutsch und Englisch, hell und dunkel

## Starten

Voraussetzung ist Node.js ab Version 22.13.

```bash
npm ci
npm run dev
```

| Befehl | Zweck |
| --- | --- |
| `npm test` | alle Tests |
| `npm run build` | Typprüfung und Produktionsversion in `dist/` |
| `npm run local` | baut die Anwendung und startet sie mit Datenbankzugriff |

## In eine Datenbank schreiben

Webseiten können keine Datenbankverbindungen öffnen. Für diese Funktion läuft XERDi auf dem eigenen Rechner:

```bash
npm ci
npm install --no-save pg        # oder mysql2, mssql, oracledb
npm run local
```

Danach steht unter <http://localhost:4173> im SQL-Dialog „In Datenbank schreiben“ zur Verfügung. Der Dienst ist nur von diesem Rechner aus erreichbar und speichert keine Zugangsdaten. Unter PostgreSQL wird das Skript ganz oder gar nicht ausgeführt. Bei den übrigen Systemen bleiben bereits ausgeführte Anweisungen nach einem Fehler bestehen. Verbindungen zu SQL Server akzeptieren auch selbst signierte Zertifikate.

## Auf GitHub Pages veröffentlichen

1. Das Repository unter *Settings → General* öffentlich schalten.
2. Unter *Settings → Pages* als Quelle *GitHub Actions* wählen.
3. Unter *Actions* den Workflow „Prüfen und veröffentlichen“ starten.

Danach wird jeder Push auf `main` geprüft und veröffentlicht. Solange das Repository privat ist, laufen nur die Prüfungen.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `src/model` | Modell, erlaubte Verbindungen, Strukturprüfung |
| `src/transform` | EER → ER → Relationen → SQL |
| `src/render` | Geometrie der drei Notationen, Bild- und PDF-Export |
| `src/io` | Dateiformat `.eer` |
| `src/state`, `src/ui` | Zustand und Oberfläche |
| `server` | lokaler Dienst für Datenbankverbindungen |
| `tests` | Tests und Vergleichsdaten |

Die Überführung wird gegen Ausgaben des ursprünglichen Java-Programms getestet. Einzelheiten und bewusste Abweichungen stehen in [docs/UEBERFUEHRUNG.md](docs/UEBERFUEHRUNG.md).

## Mitwirkende

Ursprüngliches XERDi: Prof. Dr.-Ing. Heiko Tapken (Projektleitung), Christian Burmeister, Kiril Schroeder, Maik Fruhner, Fabian Schipp.

## Lizenz

Es ist noch keine Lizenz festgelegt. Bis dahin sind alle Rechte vorbehalten.
