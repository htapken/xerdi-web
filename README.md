# XERDi Web

(E)ER-Diagramme nach Elmasri/Navathe im Browser zeichnen und in SQL für gängige Datenbanken überführen. XERDi Web ist eine Neuentwicklung des Java-Programms XERDi als reine Webanwendung: Es läuft ohne Server und überträgt keine Daten.

![Beispieldiagramm in Elmasri/Navathe-Notation](docs/beispiel-elmasri.svg)

Kategorie, Rollennamen, (min,max) und Prädikate:

![Beispieldiagramm mit Kategorie](docs/beispiel-kategorie.svg)

## Funktionen

**Modellieren**
- Starke und schwache Entitäten, binäre, rekursive und n-stellige Beziehungen, identifizierende Beziehungen
- Einfache, zusammengesetzte, mehrwertige und abgeleitete Attribute, Primärschlüssel, partielle Schlüssel und Schlüsselkandidaten
- Generalisierung und Spezialisierung, disjunkt oder überlappend, total oder partiell, mit Prädikaten und definierendem Attribut
- Kategorien (Union-Typen), total oder partiell
- Rollennamen und wahlweise (min,max) statt Kardinalität
- Domänen mit 12 Datentypen, Wertebereich, Muster, Aufzählung, Default-Wert und NOT NULL
- Notationen Elmasri/Navathe (beim Start immer aktiv), Chen und Krähenfuß, jederzeit umschaltbar
- Fortlaufende Strukturprüfung, Business-Rules, Farben, Übersichtskarte, Rückgängig und Wiederherstellen

**Überführen**
- EER → ER mit den vier Optionen nach Elmasri/Navathe, einzeln oder für alle Generalisierungen
- ER → relationales Schema in sieben Schritten, jeder Zwischenstand ist einsehbar; Kategorien nach Schritt 9 des Lehrbuchs
- SQL für PostgreSQL, MySQL/MariaDB, Oracle, SQL Server und SQLite
- Skript kopieren, speichern oder direkt in eine Datenbank schreiben (siehe unten)

**Austauschen**
- Öffnet die `.eer`-Dateien des ursprünglichen XERDi und speichert komprimiert oder als XML. Dateien mit den neuen Elementen kann das ursprüngliche Programm nicht verwenden.
- Diagramm per Link teilen: Es steckt vollständig im Link und wird an keinen Server gesendet. Empfänger erhalten eine eigene Kopie.
- Warnung vor dem Überschreiben, wenn eine geöffnete Datei inzwischen anderswo geändert wurde (nur Chrome und Edge, denn andere Browser speichern als Download)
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

## Impressum und Datenschutz

Beide Texte stehen in `src/ui/Legal.tsx`, die Angaben zur verantwortlichen Person dort ganz oben. Die Datenschutzerklärung beschreibt den Betrieb über GitHub Pages. Wer XERDi an anderer Stelle bereitstellt, muss beides anpassen.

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

Ursprüngliches XERDi:

- Projektleitung: Prof. Dr.-Ing. Heiko Tapken (Hochschule Osnabrück), Dr. Marco Grawunder (Uni Oldenburg)
- Christian Burmeister, Fabian Schipp (Uni Oldenburg)
- Kiril Schroeder, Maik Fruhner (Hochschule Osnabrück)
- Timo Schröder (Hochschule Osnabrück), Überarbeitungen

## Lizenz

Es ist noch keine Lizenz festgelegt. Bis dahin sind alle Rechte vorbehalten.
