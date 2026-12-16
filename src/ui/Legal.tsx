import { tr } from '../i18n';

/** Verantwortliche Person für Impressum und Datenschutzerklärung. Leere Angaben werden nicht angezeigt. */
const OWNER = {
  name: 'Prof. Dr.-Ing. Heiko Tapken',
  organisation: 'Hochschule Osnabrück',
  street: 'Albrechtstr. 30',
  city: '49076 Osnabrück',
  email: 'h.tapken@hs-osnabrueck.de',
};

const Address = () => <p>{OWNER.name}<br />{OWNER.organisation}<br />{OWNER.street}<br />{OWNER.city}{OWNER.email && <><br />{tr('E-Mail', 'Email')}: <a href={`mailto:${OWNER.email}`}>{OWNER.email}</a></>}</p>;
const Out = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

export const Imprint = () => <div className="prose">
  <h3>{tr('Angaben gemäß § 5 DDG', 'Information according to § 5 DDG (German law)')}</h3>
  <Address />
  <h3>{tr('Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV', 'Responsible for the content according to § 18 (2) MStV')}</h3>
  <p>{OWNER.name}, {tr('Anschrift wie oben', 'address as above')}</p>
</div>;

export const Privacy = () => <div className="prose">
  <p>{tr('XERDi arbeitet vollständig in Ihrem Browser. Ihre Diagramme werden nicht an einen Server übertragen. Es gibt keine Anmeldung, keine Cookies, keine Nutzungsstatistik und keine Werbung. Schriften und Programmteile werden von derselben Adresse geladen wie die Seite selbst.', 'XERDi works entirely in your browser. Your diagrams are not transferred to a server. There is no login, no cookies, no usage statistics and no advertising. Fonts and program files are loaded from the same address as the page itself.')}</p>
  <h3>{tr('Verantwortlicher', 'Controller')}</h3>
  <Address />
  <h3>{tr('Aufruf der Webseite', 'Visiting the website')}</h3>
  <p>{tr('Die Webseite wird über GitHub Pages bereitgestellt, einen Dienst der GitHub, Inc. (USA). GitHub protokolliert und speichert beim Aufruf die IP-Adresse zu Sicherheitszwecken, unabhängig davon, ob Sie bei GitHub angemeldet sind. Dabei können Daten in die USA übermittelt werden. Wir erhalten diese Protokolle nicht. Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. f DSGVO; das berechtigte Interesse liegt in der sicheren und zuverlässigen Bereitstellung des Programms.', 'The website is hosted on GitHub Pages, a service of GitHub, Inc. (USA). When you visit, GitHub logs and stores your IP address for security purposes, whether or not you are signed in to GitHub. Data may be transferred to the USA. We do not receive these logs. The legal basis is Art. 6 (1) (f) GDPR; the legitimate interest is providing the program securely and reliably.')} <Out href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">{tr('Datenschutzhinweise von GitHub (englisch)', 'GitHub privacy statement')}</Out></p>
  <h3>{tr('Speicherung in Ihrem Browser', 'Storage in your browser')}</h3>
  <p>{tr('Damit nach dem Schließen nichts verloren geht, legt XERDi geöffnete Diagramme und Ihre Einstellungen im lokalen Speicher (localStorage) Ihres Browsers ab. Das ist für die gewünschte Funktion erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG). Die Daten bleiben auf Ihrem Gerät, bis Sie die Diagramme schließen oder die Websitedaten im Browser löschen. Auf gemeinsam genutzten Rechnern können andere Personen mit demselben Benutzerkonto sie sehen.', 'So that nothing is lost when you close the page, XERDi keeps open diagrams and your settings in the local storage of your browser. This is necessary for the function you requested (§ 25 (2) no. 2 TDDDG). The data stays on your device until you close the diagrams or delete the website data in your browser. On shared computers, others using the same user account can see it.')}</p>
  <h3>{tr('Teilen per Link', 'Sharing by link')}</h3>
  <p>{tr('Ein geteilter Link enthält das ganze Diagramm. Beim Öffnen sendet der Browser diesen Teil der Adresse nicht an den Server. Wer den Link erhält, kann das Diagramm aber lesen, und der Dienst, über den Sie ihn verschicken, verarbeitet ihn. Nehmen Sie deshalb keine personenbezogenen Daten in geteilte Diagramme auf.', 'A shared link contains the whole diagram. When it is opened, the browser does not send this part of the address to the server. However, anyone who receives the link can read the diagram, and the service you send it with processes it. Please do not include personal data in shared diagrams.')}</p>
  <h3>{tr('Ihre Rechte', 'Your rights')}</h3>
  <p>{tr('Sie haben nach der DSGVO das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit. Einer Verarbeitung auf Grundlage von Art. 6 Abs. 1 Buchst. f DSGVO können Sie aus Gründen, die sich aus Ihrer besonderen Situation ergeben, widersprechen. Außerdem können Sie sich bei einer Datenschutz-Aufsichtsbehörde beschweren, zum Beispiel beim Landesbeauftragten für den Datenschutz Niedersachsen.', 'Under the GDPR you have the right of access, rectification, erasure, restriction of processing and data portability. You may object to processing based on Art. 6 (1) (f) GDPR on grounds relating to your particular situation. You may also lodge a complaint with a data protection authority, for example the data protection commissioner of Lower Saxony.')} <Out href="https://www.lfd.niedersachsen.de">lfd.niedersachsen.de</Out></p>
  <p className="muted">{tr('Stand: Dezember 2026', 'As of December 2026')}</p>
</div>;
