# Überführung: Regeln, Nachweise, Abweichungen

## Ablauf

1. **EER → ER** (`src/transform/eer2er.ts`): Generalisierungen werden nach der gewählten Option 1 bis 4 aufgelöst. „Automatisch“ bedeutet Option 3 für disjunkte und Option 4 für überlappende Generalisierungen.
2. **ER → Relationen** (`er2rel.ts`): Schritte 1 bis 5 nach Elmasri/Navathe, dann 7 (n-stellige Beziehungen) und 6 (mehrwertige Attribute). Mehrwertige Attribute können auch an n-stelligen Beziehungen hängen, deshalb steht Schritt 6 wie im Original am Ende.
3. **Relationen → SQL** (`sql.ts` für die ursprünglichen Dialekte, `sqlModern.ts` für aktuelle Systeme).

## Standardverhalten und strikte Integrität

Ohne weitere Optionen folgt die Überführung dem ursprünglichen XERDi:

- Bei 1:1- und 1:N-Beziehungen wird der Fremdschlüssel NOT NULL, sobald **eine** der beiden Seiten total teilnimmt.
- 1:1-Beziehungen erhalten keine UNIQUE-Bedingung.

Die Option „Strikte Integrität“ setzt NOT NULL nur dann, wenn die Seite mit dem Fremdschlüssel total teilnimmt, und ergänzt UNIQUE für 1:1-Beziehungen und Schlüsselkandidaten.

## Nachweise

| Test | Was geprüft wird |
| --- | --- |
| `tests/parity.test.ts` | 41 Diagramme, mit den Java-Klassen und Stylesheets des Originals überführt. ER-Modell und SQL müssen übereinstimmen. |
| `tests/sql-modern.test.ts` | Skripte für Zufallsdiagramme laufen auf PostgreSQL (PGlite) und SQLite. |
| `tests/io-export.test.ts` | Speichern und Öffnen ist verlustfrei, Exporte sind wohlgeformt. |
| `tests/server.test.ts` | SQL-Zerlegung und Zugriffsschutz des lokalen Dienstes. |

Die Skripte für MySQL/MariaDB, Oracle und SQL Server werden erzeugt, aber **nicht** auf laufenden Systemen dieser Art getestet.

## Bewusste Abweichungen vom Original

- **Doppelte Schlüsselspalten:** Nimmt eine Entität mehrfach an einer n-stelligen Beziehung teil, nennt das Original Spalten im Primärschlüssel doppelt. Das lehnt jede Datenbank ab. Hier steht jede Spalte einmal.
- **Rauten in Generalisierungen:** Führen mehrere Wege zur selben Superentität, kann im Original eine Generalisierung auf sich selbst entstehen und die Entität verschwinden. Solche Selbstbezüge werden hier entfernt. Die Vergleichsdaten enthalten deshalb keine Rauten.
- **Schwache Entität als Eigentümerin:** Die Strukturprüfung erlaubt, dass eine schwache Entität ihrerseits eine andere identifiziert, sofern sie selbst an anderer Stelle identifiziert wird.

## Vergleichsdaten erweitern

`GEN_OUT=<Ordner> GEN_N=<Anzahl> npm test` schreibt Zufallsdiagramme als XML. Um neue Vergleichswerte zu gewinnen, müssen sie mit dem ursprünglichen Java-Programm überführt werden.
