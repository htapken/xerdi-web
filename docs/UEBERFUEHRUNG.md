# Überführung: Regeln, Nachweise, Abweichungen

## Ablauf

1. **EER → ER** (`src/transform/eer2er.ts`): Generalisierungen werden nach der gewählten Option 1 bis 4 aufgelöst. „Automatisch“ bedeutet Option 3 für disjunkte und Option 4 für überlappende Generalisierungen.
2. **ER → Relationen** (`er2rel.ts`): Schritte 1 bis 5 nach Elmasri/Navathe, dann 7 (n-stellige Beziehungen) und 6 (mehrwertige Attribute). Mehrwertige Attribute können auch an n-stelligen Beziehungen hängen, deshalb steht Schritt 6 wie im Original am Ende.
3. **Relationen → SQL** (`sql.ts`) für PostgreSQL, MySQL ab 8.0.13, MariaDB, Oracle ab 12c, SQL Server ab 2017 und SQLite.

## Rollen, (min,max), Prädikate und Kategorien

Diese Elemente kannte das ursprüngliche XERDi nicht.

- **Rollennamen** stehen vor den Spalten des Fremdschlüssels, zum Beispiel `Mentor_AusweisNr`.
- **(min,max)** verfeinert Kardinalität und Totalität. Bei Widerspruch gelten Kardinalität und Totalität. Ein Maximum von 1 an einer n-stelligen Beziehung ergibt im strikten Modus UNIQUE. Andere Grenzen, etwa (4,7), erzwingt das SQL nicht.
- **Prädikate** werden bei der Umwandlung zu Business-Rules. Ist ein einfaches definierendes Attribut angegeben, ersetzt es bei Option 3 das Attribut `type`. Das SQL prüft Prädikate nicht.
- **Kategorien** werden vor den Generalisierungen aufgelöst (Schritt 9 nach Elmasri/Navathe):
  - Regelfall: Die Kategorie erhält den Surrogatschlüssel `<Name>_ID`, sofern sie keinen eigenen Schlüssel hat. Jede Superentität nimmt ihn als Fremdschlüssel auf, bei totaler Kategorie mit NOT NULL, im strikten Modus mit UNIQUE.
  - „Gemeinsamer Schlüssel“: Die Kategorie übernimmt den gleich aufgebauten Schlüssel der Superentitäten. Ein Fremdschlüssel auf mehrere Relationen ist nicht möglich, deshalb bleibt die Abhängigkeit eine Business-Rule.
  - Dass ein Element der Kategorie zu genau einer Superentität gehört, erzwingt das SQL nicht.

SQL Server lässt in UNIQUE-Bedingungen nur einen NULL-Wert zu. Für optionale Spalten entsteht dort deshalb ein gefilterter eindeutiger Index.

## Standardverhalten und strikte Integrität

Ohne weitere Optionen folgt die Überführung dem ursprünglichen XERDi:

- Bei 1:1- und 1:N-Beziehungen wird der Fremdschlüssel NOT NULL, sobald **eine** der beiden Seiten total teilnimmt.
- 1:1-Beziehungen erhalten keine UNIQUE-Bedingung.

Die Option „Strikte Integrität“ setzt NOT NULL nur dann, wenn die Seite mit dem Fremdschlüssel total teilnimmt, und ergänzt UNIQUE für 1:1-Beziehungen und Schlüsselkandidaten.

## Nachweise

| Test | Was geprüft wird |
| --- | --- |
| `tests/parity.test.ts` | 41 Diagramme, mit den Java-Klassen und Stylesheets des Originals überführt. ER-Modell und SQL müssen übereinstimmen. Die veralteten Dialekte des Originals stehen nur noch dafür in `tests/legacySql.ts`. |
| `tests/sql.test.ts` | Skripte für Zufallsdiagramme laufen auf PostgreSQL (PGlite) und SQLite. |
| `tests/constructs.test.ts` | Rollen, (min,max), Prädikate und Kategorien: Modell, Darstellung und Überführung. |
| `tests/io-export.test.ts` | Speichern und Öffnen ist verlustfrei, Exporte sind wohlgeformt. |
| `tests/server.test.ts` | SQL-Zerlegung und Zugriffsschutz des lokalen Dienstes. |

Die Skripte für MySQL/MariaDB, Oracle und SQL Server werden erzeugt, aber **nicht** auf laufenden Systemen dieser Art getestet.

## Bewusste Abweichungen vom Original

- **Doppelte Schlüsselspalten:** Nimmt eine Entität mehrfach an einer n-stelligen Beziehung teil, nennt das Original Spalten im Primärschlüssel doppelt. Das lehnt jede Datenbank ab. Hier steht jede Spalte einmal.
- **Rauten in Generalisierungen:** Führen mehrere Wege zur selben Superentität, kann im Original eine Generalisierung auf sich selbst entstehen und die Entität verschwinden. Solche Selbstbezüge werden hier entfernt. Die Vergleichsdaten enthalten deshalb keine Rauten.
- **Schwache Entität als Eigentümerin:** Die Strukturprüfung erlaubt, dass eine schwache Entität ihrerseits eine andere identifiziert, sofern sie selbst an anderer Stelle identifiziert wird.

## Notationen im Dateiformat

Das ursprüngliche XERDi kennt Elmasri/Navathe, Kleuker und Krähenfuß. Kleuker wurde hier durch Chen ersetzt:

- Alte Kleuker-Dateien öffnen als Chen. Aus den Kürzeln 1, C, N und NC werden Kardinalität und Totalität ohne Bedeutungsverlust übernommen.
- Chen-Diagramme werden mit einem Zusatz gespeichert, den das alte Programm überliest. Dort erscheinen sie in Elmasri/Navathe.
- Rollennamen, (min,max), Prädikate und Kategorien erweitern das Format. Solche Dateien sind nicht mehr abwärtskompatibel.

## Vergleichsdaten erweitern

`GEN_OUT=<Ordner> GEN_N=<Anzahl> npm test` schreibt Zufallsdiagramme als XML. Um neue Vergleichswerte zu gewinnen, müssen sie mit dem ursprünglichen Java-Programm überführt werden.
