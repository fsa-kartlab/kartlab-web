/* Reglement-Auszüge für das Wiki.

   WICHTIG / Umgang mit diesen Werten:
   - Alle Zahlen sind aus den offiziellen PDF-Dokumenten übernommen, die unten
     als Quelle mit Datum verlinkt sind. Es ist NICHTS geschätzt oder gerundet.
   - Es ist trotzdem nur eine Kurzfassung der für das Setup wichtigen Punkte.
     Verbindlich ist immer das Originaldokument; die Artikelnummern stehen dabei,
     damit man dort direkt nachschlagen kann.
   - Reglemente werden während der Saison per Bulletin geändert. Stand: 2026,
     abgerufen am 08.09.2026.
   - v2.7: Texte sprachlich und optisch überarbeitet (Aufzählungen, Zwischen-
     überschriften, eine Aussage je Zeile). Werte, Artikelnummern und Quellen
     sind unverändert aus der Fassung v2.6.4 übernommen.

   Format des Textes (wird in der Wiki-Leseansicht dargestellt):
     ## Überschrift      Zwischenüberschrift
     - Punkt             Aufzählung
       Erklärung         eingerückte Zeile = Erklärung zum Punkt davor
     sonst               normaler Absatz, Zeilenumbrüche bleiben erhalten
*/

const REG_STAND = 'Stand 2026, abgerufen am 08.09.2026.';
const REG_HINWEIS = 'Kurzfassung der für das Setup wichtigen Punkte. Verbindlich ist immer das Originaldokument (Quellen unten).';

const REG_ARTICLES = [
  {
    title: 'Reglement: Fahrgestell, Maße, Spurweite (CIK-FIA / DMSB)',
    tags: ['Reglement', 'Fahrwerk', 'CIK-FIA', 'DMSB'],
    body: [
      REG_HINWEIS,
      '',
      '## Fahrgestell (CIK-Reglement Art. 9.1.1)',
      '- Radstand: 1010,0 – 1070,0 mm',
      '- Spurweite: mindestens 2/3 des verwendeten Radstands',
      '- Gesamtbreite: maximal 1400,0 mm',
      '- Gesamtlänge: gemäß Technischer Zeichnung 2.1',
      '- Höhe: maximal 650 mm über dem Boden, ohne Sitz',
      '',
      '## Was das für die Spurweite hinten heißt',
      'Bei 1040 mm Radstand sind mindestens rund 693 mm Spurweite gefordert. Nach oben begrenzt die Gesamtbreite von 1400 mm über alles (Räder eingeschlossen).',
      'Deine Werte stehen in der Session unter Fahrwerk → Spurweite vorne / hinten (außen/außen gemessen).',
      '',
      '## Frontverkleidung / Nassau-Panel (Art. 9.5.2)',
      '- Mindestbreite: 1.000 mm',
      '- Vorderer Überhang: maximal 680 mm',
      '- Abstand Vorderrad / Rückseite: maximal 180 mm',
      '',
      '## Heckauffahrschutz (Art. 9.5.5)',
      '- Bodenfreiheit: mindestens 25 mm und höchstens 60 mm an mindestens drei Flächen',
      '',
      '## Räder und Felgen (Art. 4.13 – 4.14, 5 Zoll)',
      '- Gruppen 1 und 2, vorne: Außendurchmesser 280,0 mm, Breite 135,0 mm',
      '- Gruppen 1 und 2, hinten: Außendurchmesser 300,0 mm, Breite 215,0 mm',
      '- Gruppe 3, vorne: 260,0 mm / 120,0 mm',
      '- Gruppe 3, hinten: 290,0 mm / 150,0 mm',
      '- Felgendurchmesser an der Reifenaufnahme: 126,2 mm, Toleranz +0 / −1 mm',
      '',
      '## Quellen',
      '- CIK-Reglement 2026 (DMSB-Fassung, PDF, 07.02.2026)',
      '  https://www.dmsb.de/de/automobilsport/kartsport/file/283111',
      '- Übersicht aller DMSB-Kartdokumente',
      '  https://www.dmsb.de/de/automobilsport/kartsport',
      REG_STAND
    ].join('\n')
  },
  {
    title: 'Reglement: Mindestgewichte und Jahrgänge (CIK-FIA / DMSB)',
    tags: ['Reglement', 'Gewicht', 'CIK-FIA', 'DMSB'],
    body: [
      REG_HINWEIS,
      '',
      '## Mindestgewichte (CIK-Reglement Art. 9.9)',
      'Erster Wert: gesamt einschließlich Fahrer. Zweiter Wert: Kart ohne Kraftstoff.',
      '- OK: 150,0 kg · Kart 70,0 kg',
      '- OK-N: 155,0 kg · Kart 70,0 kg',
      '- OK-Junior: 140,0 kg · Kart 70,0 kg',
      '- OK-N Junior: 145,0 kg · Kart 70,0 kg',
      '- KZ2: 175,0 kg',
      '- KZ2 Masters: 180,0 kg',
      '- E-Kart Junior: 165,0 kg',
      '- E-Kart Senior: 175,0 kg',
      '',
      'In der Session erfasst du unter Fahrwerk das Gesamtgewicht mit Fahrer sowie Zusatzgewicht und dessen Position.',
      '',
      '## Fahrer-Mindestgewicht Altersklasse 8–13 (DMSB-Kart-Reglement Art. E.2.1)',
      'Wortlaut: „Das Fahrer-Mindestgewicht für Fahrer der „Altersklasse 8 - 13" (PRE-JUNIORS) ist wie folgt festgelegt: 8 – 9 Jahre: 30 kg (- 2 kg); 10 – 13 Jahre: 35 kg (- 2 kg)"',
      '',
      '## Jahrgänge (DMSB-Kart-Reglement Art. B.1.b)',
      '- Mini: 2013 – 2017',
      '- OK-Junior: 2010 – 2014',
      '- OK: ab 2012',
      '- KZ2: ab 2011',
      '',
      '## Rotax-Klassen',
      'Micro, Mini, Junior, Senior MAX und DD2 sind Markenklassen und stehen nicht in dieser DMSB-Tabelle. Ihre Gewichte legt die jeweilige Serienausschreibung fest, siehe die Einträge „RMC Clubsport ADAC 2026" (Junior 145 kg, MAX 162 kg, DD2 175 kg) und „Westdeutscher ADAC Kart Cup (WAKC) 2026".',
      'Das RMC-Reglement selbst nennt kein Klassengewicht, deshalb ist von dort keines übernommen.',
      '',
      '## Quellen',
      '- CIK-Reglement 2026 (PDF)',
      '  https://www.dmsb.de/de/automobilsport/kartsport/file/283111',
      '- DMSB-Kart-Reglement 2026 (PDF, 08.12.2025)',
      '  https://www.dmsb.de/de/automobilsport/kartsport/file/283112',
      '- Bulletin Nr. 1 zum DMSB-Kart-Reglement 2026',
      '  https://www.dmsb.de/de/automobilsport/kartsport/file/299261',
      REG_STAND
    ].join('\n')
  },
  {
    title: 'Reglement: Rotax Max Challenge (RMC) – was am Setup erlaubt ist',
    tags: ['Reglement', 'Motor', 'Reifen', 'Rotax'],
    body: [
      REG_HINWEIS,
      '',
      '## Fahrgestell (RMC Technical Regulation Art. 2.1 / 2.2)',
      '- 125 Micro MAX und 125 Mini MAX: Radstand 950 mm',
      '- Hinterachse: Durchmesser maximal 50 mm, Mindestwandstärke nach CIK-FIA',
      '- Vorderradbremsen sind nicht erlaubt',
      'Für alle übrigen Fahrgestellmaße verweist das RMC-Reglement auf CIK-FIA und die nationale Föderation, siehe Eintrag „Fahrgestell, Maße, Spurweite".',
      '',
      '## Reifen (Art. 2.7)',
      '- 125 Junior MAX, trocken: Mojo D2XX CIK Option',
      '  vorne 4,5 / 10.0 - 5, hinten 7.1 / 11.0 - 5',
      '- 125 Junior MAX, Regen: Mojo W5 CIK',
      '  vorne 10 x 4,50 - 5, hinten 11 x 6,00 - 5',
      '- 125 Senior MAX / Masters: Mojo D5 CIK Prime',
      '- Keine Bearbeitung und keine Reifenbehandlung erlaubt',
      '',
      '## Kraftstoff und Öl (Art. 2.11)',
      '- Bleifreies Benzin, 95 – 98 Oktan',
      '- Vorgeschrieben: XPS CASTOR RACING OIL 2T im Verhältnis 2 %',
      '',
      '## Vergaser und Auspuff (Art. 6.10 / 6.16)',
      '- Vergaserschrauben (Leerlauf und Leerlaufluft): Einstellung frei',
      '- Position der Düsennadel: frei',
      '- Größe der Hauptdüse: kann per Veranstaltungs-Bulletin begrenzt werden',
      '- Auspuff: nur das Original-Rotax-System im Lieferzustand, keine verstellbaren Parameter',
      '',
      '## Was das für die Abstimmung heißt',
      'Hauptdüse, Nadelposition und Luftdruck sind die freien Hebel. Genau diese Felder protokolliert die App.',
      'Konkrete Düsen- oder Druckwerte gibt das Reglement nicht vor. Sie kommen aus dem Rotax-Handbuch und deinen eigenen Aufzeichnungen (Abstimmung → Auswertung).',
      '',
      '## Quellen',
      '- RMC Global Technical Regulation 2026 (PDF)',
      '  https://www.rotax-racing.com/assets/uploads/Regulations/RMC-Global-Technical-Regulation-2026_Final_Clean.pdf',
      '- RMC Global Sporting Regulation 2026 (PDF)',
      '  https://www.rotax-racing.com/assets/uploads/Regulations/RMC-Global-Sporting-Regulation-2026_Final_V1_Clean.pdf',
      '- Alle RMC-Reglements inklusive Bulletins',
      '  https://www.rotax-racing.com/rmc-regulations',
      REG_STAND
    ].join('\n')
  }
];

/* ---------------------------------------------------------------------------
   Serienausschreibungen (PDFs aus Steffens Reglement-Sammlung).
   Alle Werte sind aus der jeweils genannten PDF-Datei übernommen, nichts
   geschätzt oder ergänzt. Sie gelten NUR für die jeweilige Serie und können
   per Bulletin geändert werden.
--------------------------------------------------------------------------- */
const REG_SERIE_HINWEIS = 'Gilt nur für diese Serie und kann per Bulletin geändert werden. Verbindlich ist das Originaldokument.';

const REG_SERIES = [
  {
    title: 'Reglement: RMC Clubsport ADAC 2026 (Rotax-Klassen)',
    tags: ['Reglement', 'Rotax', 'Serie', 'Gewicht', 'Fahrwerk', 'Reifen'],
    body: [
      'Quelle: Ausschreibung RMCCS, Stand 13.01.2026 (CLUBSPORT_ROTAX_2026.pdf).',
      REG_SERIE_HINWEIS,
      '',
      '## Auf einen Blick: JUNIOR',
      '- Gesamtgewicht inkl. Fahrer: mindestens 145 kg (12–15 Jahre)',
      '- Spurbreite hinten: mindestens 1340 mm, maximal 1400 mm',
      '- Radstand: mindestens 1010 mm',
      '- Rahmen-Ø maximal 34 mm, Achswellen-Ø maximal 50 mm',
      '- Trockenfelge hinten: Typ 210',
      '- Achslager hinten: 2–3',
      '- Reifen: Slick Mojo D2, Regen Mojo W5',
      '- Vorderradbremsen sind in JUNIOR und SENIOR nicht erlaubt',
      '',
      '## Fahrgestell (Art. 2.1)',
      '- MICRO und MINI: Rahmen-Ø max. 28 mm, Achswellen-Ø max. 30 mm, Radstand max. 980 mm',
      '  Trockenfelge hinten Typ 140-150, Spurbreite hinten 1120 – 1180 mm, Achslager hinten 2',
      '- MICRO und MINI, Gesamtbreite an der Hinterachse inkl. Räder: 1120 – 1180 mm',
      '  Der Heckauffahrschutz darf von oben gesehen nicht über die Breite der Hinterräder hinausstehen (Toleranz 20 mm).',
      '- JUNIOR / MAX: Rahmen-Ø max. 34 mm, Achswellen-Ø max. 50 mm, Radstand min. 1010 mm',
      '  Trockenfelge hinten Typ 210, Spurbreite hinten max. 1400 mm, Achslager hinten 2–3',
      '- DD2: Achswellen-Ø 40 mm, Achslager hinten 1',
      '- Junior, Senior, DD2 und DD2 Masters: Spurbreite hinten mindestens 1340 mm',
      'Es gelten die Fertigungstoleranzen des jeweiligen Herstellers. Das Fahrgestell muss von einem CIK-anerkannten Hersteller in Serie gefertigt sein.',
      '',
      '## Reifen (Art. 2.3)',
      '- MICRO / MINI: Slick C2, Regen CW',
      '- Junior: Slick D2, Regen W5',
      '- Senior: Slick D5, Regen W5',
      '- DD2: Slick D5, Regen W5',
      '- Verboten: jede chemische, thermische oder mechanische Reifenbehandlung',
      '- Verboten: jede Maßnahme zur Temperaturerhöhung vor der Startaufstellung',
      '- VOC-Messung (MiniRAE Lite): Grenzwert 15 ppm',
      '  Achtung: Kettenspray kann den Grenzwert überschreiten lassen.',
      '',
      '## Gewichte (Art. 2.7), gesamt inkl. Fahrer',
      '- Micro (8–11 Jahre): min. 105 kg',
      '- Mini (9–13 Jahre): min. 115 kg',
      '- JUNIOR (12–15 Jahre): min. 145 kg',
      '- MAX (ab 14 Jahre): min. 162 kg',
      '- DD2 (ab 15 Jahre): min. 175 kg',
      '- DD2-Masters (ab 32 Jahre): min. 180 kg',
      '- DD2 Masters Handicap (ab 18 Jahre): min. 180 kg',
      '',
      '## Kraftstoff (Art. 4.3)',
      '- Nur handelsübliches bleifreies Superbenzin nach DIN EN 228 (ROZ 95 und 98)',
      '- Beigemengt werden dürfen nur Luft und 2-Takt-Öl',
      '- E10 ist verboten',
      '- Das Öl ist im Clubsport frei',
      '',
      '## Weitere Vorschriften',
      '- Motor (Art. 4.2): außer den üblichen Einstellarbeiten keine Änderungen; alles nicht ausdrücklich Erlaubte ist verboten',
      '  Plombierung (Zylinder, Zylinderkopf, Membrangehäuse) und Motorenpass sind vorgeschrieben.',
      '- Ansauggeräuschdämpfer (Art. 5.1): komplett montiert, Gehäuse nicht verdrehen',
      '- Kühler (Art. 5.2): komplett; abkleben nur rundum umwickelt, keine Luftleitsysteme, keine Werbung auf dem Klebeband',
      '- Verbundteile (Art. 2.4): verboten außer Sitz, Boden und Kettenschutz',
      '- Daten (Art. 2.5): Datenerfassung erlaubt; Datenübertragung, Funk und Video verboten',
      '  Ausnahme: MyLaps X2 Link.',
      '- Transponder (Art. 2.6): eigener MyLaps-Transponder am Sitz, ca. 250 mm über dem Boden, Splintbolzen nach oben'
    ].join('\n')
  },
  {
    title: 'Reglement: Westdeutscher ADAC Kart Cup (WAKC) 2026',
    tags: ['Reglement', 'Serie', 'Gewicht', 'Reifen'],
    body: [
      'Quelle: WAKC-Reglement, Stand 06.12.2025 (1_ADAC_Reglement_WAKC_2026.pdf).',
      REG_SERIE_HINWEIS,
      'Für alle Rotax-Klassen verweist der WAKC auf das Rotax-Reglement.',
      '',
      '## Mindestgewichte (Art. 6.2)',
      '- Mini: 110* kg',
      '- Rotax Micro: 105 kg',
      '- Rotax Mini: 115 kg',
      '- X30 Junioren: 145 kg / 143* kg',
      '- X30 Senior: 158 kg',
      '- X30 Senioren Masters: 167 kg',
      '- Rotax Junioren: 145 kg',
      '- Rotax Max: 162 kg',
      '- DD2 / Masters: 175 kg / 180* kg',
      '- KZ2 und KZ2 Gentlemen: 175 kg / 180* kg',
      '* Wer als Fahrer bis 13 Jahre freiwillig einen Kart-Sicherheitssitz verwendet, bekommt einen Gewichtsbonus von 2 kg.',
      '',
      '## Zugelassene Reifen (Art. 6.5)',
      '- Rotax Micro und Mini: Slick Mojo C2, Regen Mojo CW',
      '  vorne 10.0-5 x 4.00, hinten 11 x 5.00-5',
      '- Mini: Slick Vega M1 CIK Mini, Regen Vega WM1 CIK Mini',
      '  10 x 4.00-5 / 11 x 5.00-5',
      '- X30 Junioren: Slick Komet K3H, Regen Komet K3W',
      '  Slick 10 x 4.60-5 / 11 x 7.10-5',
      '- X30 Senioren / Masters: Slick Komet K3M, Regen Komet K3W',
      '- Rotax Junioren: Slick Mojo D2, Regen Mojo W5',
      '  Slick vorne 10 x 4.50-5, hinten 11 x 7.10-5; Regen vorne 10 x 4.20-5, hinten 11 x 6.00-5',
      '- KZ2 / KZ2 Gentlemen: Slick VEGA XM4 CIK Prime, Regen VEGA W6 CIK',
      '- Rotax Senioren und DD2: Slick Mojo D5, Regen Mojo W5',
      '- 2026 gilt bei allen WAKC-Veranstaltungen ein Reifen-Parc-Fermé für alle Klassen',
      '- Die Sonntagsreifen werden vor Ort bezogen (Prespo/Komet, GN-Motorsport/Vega und Mojo)',
      '- Mitzubringen: eigener Reifenständer, mit der Startnummer gekennzeichnet',
      '',
      '## Kraftstoff (Art. 6.4)',
      '- Einheitskraftstoff Aral Ultimate in allen WAKC-Klassen, außer Rotax (dort gilt das Rotax-Reglement)',
      '- Beimengung nur eines Schmiermittels aus der gültigen Liste',
      '- Kontrolle jederzeit möglich, z. B. mit Digatron DT-47FTD',
      '- Verstoß: Ausschluss von der Wertung für die gesamte Veranstaltung',
      '',
      '## Material je Veranstaltung (Art. 6.2 / 6.3)',
      '- Alle Klassen: 1 Chassis, 2 Motoren, 1 Satz Slicks plus 1 Ersatzreifen für Vorder- oder Hinterachse',
      '- Regenreifen: frei',
      '- Im Zeittraining und in den Rennen ist nur gekennzeichnetes Material zugelassen'
    ].join('\n')
  },
  {
    title: 'Reglement: Süddeutscher ADAC Kart Cup (SAKC) 2026',
    tags: ['Reglement', 'Serie', 'Gewicht', 'Reifen'],
    body: [
      'Quelle: SAKC-Reglement 2026 (Reglement_SAKC_2026.pdf).',
      REG_SERIE_HINWEIS,
      '',
      '## Mindestgewicht (Art. 6.2)',
      '- Mini: 110 kg',
      '- X30 Junior: 145 kg',
      '- X30 Senior: 158 kg',
      '- KZ2: 175 kg',
      '- KZ2 Gentlemen: 180 kg',
      'Rotax-Klassen sind in diesem Dokument nicht aufgeführt.',
      '',
      '## Kraftstoff (Art. 6.3)',
      '- Einheitskraftstoff Aral Ultimate in allen Kartklassen, an allen öffentlichen Aral-Tankstellen in Deutschland erhältlich',
      '- Messgerät: Digatron DT 64',
      '- Abweichung von der Referenzprobe: sofortige Disqualifikation bzw. keine Zulassung zum Start',
      '',
      '## Reifen (Art. 6.4)',
      '- Mini: Slick VEGA M1 CIK MINI, Regen VEGA WM1 CIK MINI',
      '  vorne 10 x 4.00-5, hinten 11 x 5.00-5 (Slick und Regen gleich)',
      '- KZ2 / KZ2 Gentlemen: Slick VEGA XM4 PRIME, Regen VEGA W6 CIK',
      '  Slick vorne 10 x 4.60-5, hinten 11 x 7.10-5; Regen vorne 10 x 4.20-5, hinten 11 x 6.00-5',
      '- X30 Senior: Slick KOMET K3M, Regen KOMET K3W',
      '  Slick 10 x 4.60-5 / 11 x 7.10-5',
      '- X30 Junior: Slick KOMET K3H, Regen KOMET K3W',
      '  Slick 10 x 4.60-5 / 11 x 7.10-5',
      '- 2026 gilt bei allen Veranstaltungen ein Reifen-Parc-Fermé für die Slicks',
      '- Ersatzreifen nur bei einem vom Serientechniker bestätigten Defekt'
    ].join('\n')
  },
  {
    title: 'Reglement: Deutsche Kart-Meisterschaft (DKM) 2026',
    tags: ['Reglement', 'Serie', 'Gewicht', 'Reifen'],
    body: [
      'Quelle: DKM-Reglement, Stand 29.01.2026 (DKM-Reglement_2026_e6ykgi.pdf).',
      REG_SERIE_HINWEIS,
      'Technische Basis ist das CIK-FIA Technische Reglement 2026 der jeweiligen Klasse (KZ2 Art. 9 Group 2, OK-N / OK-N Junior Art. 9, Mini Art. 10 Group 3).',
      '',
      '## Mindestmasse (Art. 11.1.4)',
      '- KZ2 (DKM): 175 kg*',
      '- OK-N (DSKM): 155 kg*',
      '- OK-N Junior (DJKM): 145 kg*',
      '- Mini (DMKM): 110 kg*',
      '- KZ2 Cup (DSKC): 175 kg*',
      '* Gewichtsbonus (Art. 11.1.5): 2 kg für das Kart mit einem DMSB- oder FIA-homologierten Sicherheitssitz, zusätzlich 1 kg mit einer DMSB-homologierten Sicherheitslenkung nach Standard KSS-2008.',
      '',
      '## Reifen (Art. 11.1.1): Einheitsreifen VEGA für alle Klassen',
      '- KZ2: Slick XM4 CIK PRIME 10x4.60-5 / 11x7.10-5',
      '  Regen W6 CIK 10x4.20-5 / 11x6.00-5',
      '- OK-N und OK-N Junior: Slick XH4 CIK OPTION 10x4,60-5 / 11x7.10-5',
      '  Regen W6 CIK 10x4.20-5 / 11x6.00-5',
      '- Mini: Slick M1 CIK MINI 10x4.00-5 / 11x5.00-5',
      '  Regen WM1 CIK MINI 10x4.00-5 / 11x5.00-5',
      '- Ein Reifensatz = 2 Vorder- und 2 Hinterreifen',
      '- Erlaubt: Föhnen und Schaber zum Säubern',
      '- Verboten: jede weitere Temperaturerhöhung und jede chemische Behandlung',
      '- VOC-Grenzwert: 15 ppm (MiniRAE Lite)',
      '',
      '## Material je Wettbewerb (Art. 11.1.4)',
      '- KZ2: 2 Chassis, 2 Motoren, 3 Sätze Slick-Trainingsreifen, 2 Sätze Rennreifen',
      '- OK-N: 1 Chassis, 2 Motoren, 2 Sätze Training, 1,5 Sätze Rennreifen',
      '- OK-N Junior: 1 Chassis, 2 Motoren, 2 Sätze Training, 1,5 Sätze Rennreifen',
      '- Mini: 1 Chassis, 2 Motoren, 1 Satz Training, 1 Satz Rennreifen',
      '- KZ2 Cup: 1 Chassis, 2 Motoren, 2 Sätze Training, 2 Sätze Rennreifen',
      '- Regen-Trainingsreifen: frei',
      '',
      '## Vergaser (Art. 11.1.4 / 11.1.5)',
      '- KZ2 und KZ2 Cup: Dell’Orto VHSH 30 CS (CIK-FIA Drawing No. 2.5)',
      '- OK-N und OK-N Junior: Drosselklappenvergaser (CIK-FIA homologiert)',
      '- Mini: Dell’Orto PHDG 18-09854 / 18-09860 oder Tillotson FM18-2',
      '- Auspuff (inkl. Dämpfer), Vergaser und Zündung dürfen gewechselt werden',
      '',
      '## Kraftstoff (Art. 11.3)',
      '- Einheitskraftstoff ARAL ULTIMATE 102 für alle Teilnehmer',
      '- Ausnahme DKM-Veranstaltung Cheb (CZ): ausschließlich EVO 100 PLUS',
      '- Nach Training und Rennen müssen mindestens 1,5 Liter entnehmbar sein',
      '- Beimengung nur eines Schmiermittels aus der aktuellen CIK-FIA-Liste',
      '',
      '## Jahrgänge',
      '- Mini (DMKM): 2013–2017',
      '- OK-N Junior (DJKM): 2010–2014',
      '- OK-N (DSKM): 2012 und älter',
      '- KZ2 Cup (DSKC): 2011 und älter',
      '- KZ2 (DKM): 2011 und älter'
    ].join('\n')
  }
];

/* ---------------------------------------------------------------------------
   Grenzwerte für das Setup-Formular (Feld „Reglement“, schema.js k: 'rules').
   Nur belegte Werte, nichts geschätzt; Klassen ohne Vorgabe haben keinen Eintrag.
   Quellen:
   - track_rear:   RMC Clubsport ADAC 2026, Art. 2.1 (Ausschreibung, Stand 13.01.2026, siehe REG_SERIES)
   - weight_total: RMC Clubsport ADAC 2026, Art. 2.7, gesamt inkl. Fahrer
   - plug_gap:     RMC Global Technical Regulation 2026, 6.7.1: Prüflehre 1,20 bzw. 1,00 mm darf NICHT
                   zwischen die Elektroden passen, der Abstand muss also kleiner sein (2027 gleich)
   - sprocket_*:   RMC Global Technical Regulation 2026, 6.22: feste Übersetzung nur Micro und Mini (2027 gleich)
   https://www.rotax-racing.com/assets/uploads/Regulations/RMC-Global-Technical-Regulation-2026_Final_Clean.pdf
   (PDF-Text geprüft am 24.12.2026)
   Arten: min / max (Grenze selbst erlaubt), below (Grenze selbst nicht erlaubt), fix (vorgeschrieben).
   Neue Saison: neue Einträge mit neuem Jahr anlegen und in schema.js als Auswahl ergänzen, alte stehen lassen.
--------------------------------------------------------------------------- */
const RULE_LIMITS = (() => {
  const mini = { min: 1120, max: 1180 }, big = { min: 1340, max: 1400 };
  const rmc = (track_rear, kg, gap, gear) => ({ year: 2026, limits: Object.assign(
    { track_rear, weight_total: { min: kg }, plug_gap: { below: gap, dec: 2 } },
    gear ? { sprocket_f: { fix: gear[0] }, sprocket_r: { fix: gear[1] } } : {}) });
  return {
    'RMC Clubsport 2026 · Micro': rmc(mini, 105, 1.2, [14, 72]),
    'RMC Clubsport 2026 · Mini': rmc(mini, 115, 1.2, [13, 80]),
    'RMC Clubsport 2026 · Junior': rmc(big, 145, 1),
    'RMC Clubsport 2026 · Senior': rmc(big, 162, 1),
    'RMC Clubsport 2026 · DD2': rmc(big, 175, 1),
    'RMC Clubsport 2026 · DD2 Masters': rmc(big, 180, 1)
  };
})();
// Felder, die in mindestens einem Reglement eine Grenze haben
const LIMIT_KEYS = Array.from(new Set(Object.keys(RULE_LIMITS).flatMap(r => Object.keys(RULE_LIMITS[r].limits))));

/* Zeile unter der Auswahl: Klasse und Eckwerte. Auf schmalen Handys oder mit großer Schrift schneidet das Auswahlfeld
   die Klasse ab, „DD2“ und „DD2 Masters“ sähen sonst gleich aus. */
function rulesInfo(rules) {
  const R = Object.prototype.hasOwnProperty.call(RULE_LIMITS, rules) ? RULE_LIMITS[rules] : null;
  return R ? rules.split(' · ').pop() + ' ' + R.year + ': Spur hinten ' + R.limits.track_rear.min + ' – ' + R.limits.track_rear.max + ' mm, mind. ' + R.limits.weight_total.min + ' kg' : '';
}
/* Hinweis zu einem Feld: null = keine Grenze, sonst { text, out }. out = Verstoß (rot).
   Bewertet wird nur, wenn die Session im Jahr des Reglements liegt; sonst steht nur die Angabe mit Jahr da.
   Leere oder unklare Werte („ca. 145“) werden nicht bewertet. */
function limitInfo(rules, key, value, unit, date) {
  const R = Object.prototype.hasOwnProperty.call(RULE_LIMITS, rules) ? RULE_LIMITS[rules] : null, l = R && R.limits[key];
  if (!l) return null;
  const n = x => x.toFixed(l.dec || 0).replace('.', ','), u = unit === 'Z' ? '' : ' ' + unit;
  const text = l.fix !== undefined ? 'vorgeschrieben: ' + n(l.fix) + u
    : l.below !== undefined ? 'unter ' + n(l.below) + u
    : l.max !== undefined ? n(l.min) + ' – ' + n(l.max) + u : 'mind. ' + n(l.min) + u;
  const y = (/^(\d{4})-/.exec(date || '') || [])[1];
  if (y !== String(R.year)) return { text: R.year + (l.fix !== undefined ? ' ' : ': ') + text + (y ? '. Für ' + y + ' prüfen' : ''), out: false };
  const s = String(value === null || value === undefined ? '' : value).trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return { text, out: false };
  const v = Number(s), diff = d => String(Math.max(0.001, +d.toFixed(3))).replace('.', ',') + u;
  let bad = '';
  if (l.fix !== undefined) { if (v !== l.fix) bad = s.replace('.', ',') + ' statt vorgeschrieben ' + n(l.fix); }
  else if (l.below !== undefined) { if (v >= l.below) bad = 'Zu groß, muss unter ' + n(l.below) + u + ' sein'; }
  else if (v < l.min) bad = diff(l.min - v) + ' unter Minimum ' + n(l.min);
  else if (l.max !== undefined && v > l.max) bad = diff(v - l.max) + ' über Maximum ' + n(l.max);
  return { text: bad || text, out: !!bad };
}
