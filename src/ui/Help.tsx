import type { ReactNode } from 'react';
import { tr } from '../i18n';
import type { Transform } from '../model/types';
import { keys } from './commands';
import { transformHelp, transformName } from './texts';

const S = ({ t, children }: { t: string; children: ReactNode }) => <section><h3>{t}</h3>{children}</section>;
export function Help() {
  return <div className="prose manual">
    <S t={tr('Diagramm zeichnen', 'Drawing a diagram')}>
      <p>{tr('Wählen Sie links ein Werkzeug und klicken Sie auf die Zeichenfläche. Der Name ist sofort änderbar. Mit gedrückter Strg-Taste bleibt das Werkzeug aktiv.', 'Pick a tool on the left and click the canvas. You can type the name right away. Hold Ctrl to keep the tool active.')}</p>
      <ul>
        <li>{tr('Attribut: Besitzer anklicken, dann sucht XERDi einen freien Platz. Oder vom Besitzer zur gewünschten Stelle ziehen.', 'Attribute: click its owner and XERDi finds a free spot, or drag from the owner to the position you want.')}</li>
        <li>{tr('Beim Benennen legt die Tab-Taste gleich das nächste Attribut an.', 'While naming, press Tab to add the next attribute straight away.')}</li>
        <li>{tr('Beziehungskante: von der Entität zur Beziehung ziehen. Zwischen zwei Entitäten entsteht die Beziehung automatisch, bei zweimal derselben Entität eine rekursive.', 'Relationship edge: drag from an entity to a relationship. Between two entities the relationship is created for you; using the same entity twice makes it recursive.')}</li>
        <li>{tr('Generalisierung: Superentität anklicken, dann Subentitäten mit der Spezialisierungskante verbinden. Eine Spezialisierungskante direkt zwischen zwei Entitäten kommt ohne Kreis aus.', 'Generalization: click the super entity, then connect sub entities with the specialization edge. A specialization edge directly between two entities needs no circle.')}</li>
        <li>{tr('Komponenten zusammengesetzter Attribute sind Attribute an einem Attribut.', 'Components of composite attributes are attributes attached to an attribute.')}</li>
        <li>{tr('Es lassen sich nur Verbindungen ziehen, die das (E)ER-Modell erlaubt. Ungültige Ziele werden ausgegraut.', 'Only connections allowed by the (E)ER model are possible. Invalid targets are greyed out.')}</li>
      </ul></S>
    <S t={tr('Auswählen und bearbeiten', 'Selecting and editing')}><ul>
      <li>{tr('Rahmen aufziehen wählt aus. Strg oder die rechte Maustaste erweitert die Auswahl, Umschalt nimmt Elemente heraus.', 'Drag a frame to select. Ctrl or the right mouse button extends the selection, Shift removes elements.')}</li>
      <li>{tr('Attribute wandern mit ihrer Entität. Mit Alt bewegen Sie nur die ausgewählten Elemente und ohne Ausrichtung.', 'Attributes move along with their entity. Hold Alt to move only the selected elements, without snapping.')}</li>
      <li>{tr('Doppelklick benennt um, schaltet Kardinalitäten weiter und wechselt zwischen disjunkt und überlappend.', 'Double-click renames, cycles cardinalities and switches between disjoint and overlapping.')}</li>
      <li>{tr('Kantenenden lassen sich nach dem Auswählen auf ein anderes Element ziehen.', 'Once an edge is selected, its ends can be dragged onto another element.')}</li>
      <li>{tr('Ansicht verschieben: Mausrad, mittlere Maustaste oder Leertaste. Zoom: Strg und Mausrad.', 'Pan with the wheel, the middle mouse button or the space bar. Zoom with Ctrl and the wheel.')}</li></ul></S>
    <S t={tr('Notationen', 'Notations')}><p>{tr('Das Modell bleibt beim Wechsel der Notation unverändert. Kleuker verbindet Minimum und Maximum: 1 genau eins, C höchstens eins, N mindestens eins, NC beliebig viele. Diese Notation kennt nur binäre Beziehungen. In der Krähenfuß-Notation stehen Attribute im Kasten der Entität. Strich und Kreis am Fuß zeigen, ob diese Entität total oder partiell teilnimmt.', 'Changing the notation never changes the model. Kleuker combines minimum and maximum: 1 exactly one, C at most one, N at least one, NC any number. It only supports binary relationships. In crow’s foot notation attributes are listed inside the entity. The bar or circle next to the foot shows whether this entity participates totally or partially.')}</p></S>
    <S t={tr('Generalisierungen umwandeln', 'Converting generalizations')}><dl>{(['1', '2', '3', '4', 'auto'] as Transform[]).map((t) => <div key={t}><dt>{transformName(t)}</dt><dd>{transformHelp(t)}</dd></div>)}</dl>
      <p>{tr('„Alle umwandeln“ öffnet das Ergebnis als neues Diagramm, das ursprüngliche bleibt erhalten. Für SQL werden Generalisierungen automatisch umgewandelt.', '“Convert all” opens the result as a new diagram and keeps the original. For SQL, generalizations are converted automatically.')}</p></S>
    <S t={tr('Überführung in SQL', 'Mapping to SQL')}><p>{tr('Die sieben Schritte folgen Elmasri und Navathe. n-stellige Beziehungen werden vor den mehrwertigen Attributen behandelt, weil diese auch an Beziehungen hängen können. Wählen Sie einen früheren Schritt, um das Zwischenergebnis zu sehen.', 'The seven steps follow Elmasri and Navathe. n-ary relationships come before multivalued attributes because those may also belong to relationships. Select an earlier step to see the intermediate result.')}</p>
      <p>{tr('Standardmäßig arbeitet die Überführung wie das ursprüngliche XERDi: Bei 1:1- und 1:N-Beziehungen wird der Fremdschlüssel NOT NULL, sobald eine der beiden Seiten total teilnimmt. „Strikte Integrität“ prüft nur die Seite mit dem Fremdschlüssel und ergänzt UNIQUE-Bedingungen.', 'By default the mapping behaves like the original XERDi: for 1:1 and 1:N relationships the foreign key is NOT NULL as soon as either side participates totally. “Strict integrity” only considers the side holding the foreign key and adds UNIQUE constraints.')}</p></S>
    <S t={tr('Dateien', 'Files')}><p>{tr('XERDi Web liest und schreibt die .eer-Dateien des ursprünglichen Programms, komprimiert oder als reines XML. Offene Diagramme merkt sich der Browser bis zum nächsten Besuch. Es werden keine Daten an einen Server übertragen.', 'XERDi Web reads and writes the .eer files of the original program, compressed or as plain XML. The browser remembers open diagrams until your next visit. No data is sent to a server.')}</p></S>
  </div>;
}
export function Shortcuts() {
  const K = (k: string, t: string) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{t}</dd></div>;
  return <div className="shortcuts">
    <section><h3>{tr('Werkzeuge', 'Tools')}</h3><dl>{K('V', tr('Auswählen', 'Select'))}{K('H', tr('Ansicht verschieben', 'Pan'))}{K('E', tr('Entität', 'Entity'))}{K('R', tr('Beziehung', 'Relationship'))}{K('K', tr('Beziehungskante', 'Relationship edge'))}{K('A', tr('Attribut', 'Attribute'))}{K('G', tr('Generalisierung', 'Generalization'))}{K('S', tr('Spezialisierungskante', 'Specialization edge'))}</dl></section>
    <section><h3>{tr('Bearbeiten', 'Editing')}</h3><dl>{K(keys('Mod+Z'), tr('Rückgängig', 'Undo'))}{K(keys('Mod+Y'), tr('Wiederherstellen', 'Redo'))}{K(keys('Mod+C'), tr('Kopieren', 'Copy'))}{K(keys('Mod+V'), tr('Einfügen', 'Paste'))}{K(keys('Mod+Shift+C'), tr('Als Bild kopieren', 'Copy as image'))}{K(keys('Del'), tr('Entfernen', 'Delete'))}{K('F2', tr('Umbenennen', 'Rename'))}{K(keys('Mod+A'), tr('Alles auswählen', 'Select all'))}{K(keys('Mod+I'), tr('Auswahl umkehren', 'Invert selection'))}{K('← ↑ → ↓', tr('Auswahl bewegen', 'Move selection'))}</dl></section>
    <section><h3>{tr('Datei', 'File')}</h3><dl>{K(keys('Alt+N'), tr('Neues Diagramm', 'New diagram'))}{K(keys('Mod+O'), tr('Öffnen', 'Open'))}{K(keys('Mod+S'), tr('Speichern', 'Save'))}{K(keys('Mod+Shift+S'), tr('Speichern unter', 'Save as'))}{K(keys('Alt+W'), tr('Schließen', 'Close'))}</dl></section>
    <section><h3>{tr('Diagramm und Ansicht', 'Diagram and view')}</h3><dl>{K('F4', tr('Diagramm prüfen', 'Validate diagram'))}{K('F8', tr('Generalisierung umwandeln', 'Convert generalization'))}{K('F7', tr('Alle Generalisierungen umwandeln', 'Convert all generalizations'))}{K('F9', tr('SQL-Skript erzeugen', 'Generate SQL script'))}{K(keys('Mod+B'), 'Business-Rules')}{K(keys('Mod+0'), tr('Einpassen', 'Fit'))}{K(`${keys('Alt+1')} … 3`, tr('Klein, normal, groß', 'Small, normal, large'))}{K(tr('Umschalt+Pfeile', 'Shift+arrows'), tr('Ansicht verschieben', 'Pan'))}</dl></section>
  </div>;
}
