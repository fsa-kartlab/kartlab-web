/* Setup-Schema + Streckendatenbank
   Kart: Rotax Max EVO Junior / Chassis OTK Kosmic / Reifen Mojo D2
   Alle Werte sind frei editierbar. Vorbelegt sind NUR Bezeichnungen,
   keine erfundenen Abstimmungswerte.
*/

const SETUP_GROUPS = [
  {
    id: 'reifen', title: 'Reifen', icon: '◎',
    fields: [
      { k: 'tyre_make', label: 'Fabrikat / Typ', type: 'text', def: 'Mojo D2' },
      { k: 'tyre_set', label: 'Satz-Nr. / Kennung', type: 'text' },
      { k: 'tyre_new', label: 'Zustand', type: 'select', opts: ['neu', 'angefahren', 'eingefahren', 'gebraucht', 'abgefahren'] },
      // Rundenzahl nur sinnvoll, sobald der Satz gelaufen ist -> bei "neu" ausgeblendet
      { k: 'tyre_laps', label: 'Runden auf dem Satz', type: 'num', unit: 'Rd',
        dep: { k: 'tyre_new', not: ['', 'neu'] } },
      { k: 'p_cold', label: 'Luftdruck KALT', type: 'quad', unit: 'bar', step: '0.01' },
      { k: 'p_hot', label: 'Luftdruck WARM', type: 'quad', unit: 'bar', step: '0.01' },
      { k: 't_tyre', label: 'Reifentemperatur (Boxeneinfahrt)', type: 'quad', unit: '°C', step: '1' },
      { k: 'tyre_note', label: 'Notiz Reifen', type: 'area' }
    ]
  },
  {
    id: 'fahrwerk', title: 'Fahrwerk / Geometrie', icon: '⌖',
    fields: [
      // Klassen und Hersteller als Auswahl. Bewusst KEINE Modell-/Maßangaben vorbelegt,
      // die unterscheiden sich je Baujahr - Modell und Rohrstärke bitte selbst eintragen.
      { k: 'frame_class', label: 'Klasse / Kart-Art', type: 'select',
        opts: ['Minikart Bambini / Micro 60', 'Minikart Mini 60', 'Junior (OK-J / Rotax Junior)',
               'Senior (OK / Rotax Senior / Max)', 'DD2', 'Schaltkart (KZ)', 'Leihkart / sonstiges'] },
      { k: 'frame_make', label: 'Chassis-Hersteller', type: 'select',
        opts: ['OTK (Tony Kart / Kosmic / Exprit / EOS)', 'Birel ART', 'CRG', 'Kart Republic (KR)',
               'Parolin', 'IPK (OK1 / Formula K)', 'Praga', 'Sodikart', 'Energy', 'Maranello',
               'Intrepid', 'Topkart', 'DR / Righetti Ridolfi', 'Mach1', 'KGB / Bambini-Sonderbau',
               'anderer (unten eintragen)'], def: 'OTK (Tony Kart / Kosmic / Exprit / EOS)' },
      { k: 'frame_model', label: 'Chassis-Modell / Baujahr', type: 'text', def: 'OTK Kosmic', ph: 'z.B. Kosmic Mercury R, 2023' },
      { k: 'frame_tube', label: 'Rohrstärke', type: 'select', opts: ['28 mm', '30 mm', '32 mm', 'gemischt', 'unbekannt'] },
      { k: 'track_front', label: 'Spurweite vorne (außen/außen)', type: 'num', unit: 'mm', step: '1' },
      { k: 'spacer_f_in', label: 'Distanzscheiben vorne INNEN (je Seite)', type: 'text', ph: 'z.B. 5 mm' },
      { k: 'spacer_f_out', label: 'Distanzscheiben vorne AUSSEN (je Seite)', type: 'text', ph: 'z.B. 10 mm' },
      { k: 'track_rear', label: 'Spurweite hinten (außen/außen)', type: 'num', unit: 'mm', step: '1' },
      { k: 'hub_rear', label: 'Radnaben hinten (Länge)', type: 'text', ph: 'z.B. 90 / 95 / 100 mm' },
      { k: 'hub_front', label: 'Radnaben vorne', type: 'text' },
      { k: 'pill_l', label: 'Excenter-Pille links (Farbe/Stellung)', type: 'text' },
      { k: 'pill_r', label: 'Excenter-Pille rechts (Farbe/Stellung)', type: 'text' },
      { k: 'axle_type', label: 'Achse (Typ / Härte)', type: 'text', ph: 'z.B. N / Q / H / HH / U' },
      { k: 'axle_len', label: 'Achslänge', type: 'text', ph: 'z.B. 1040 / 1030 mm' },
      { k: 'axle_pos', label: 'Achshöhe / Lagerposition', type: 'text' },
      { k: 'bearing3', label: '3. Lager (mittleres)', type: 'select', opts: ['fest', 'gelöst', 'demontiert', '-'] },
      { k: 'tor_front', label: 'Torsionsstab vorne', type: 'select', opts: ['rein / hart', 'mittel', 'raus / weich', 'demontiert', '-'] },
      { k: 'tor_rear', label: 'Torsionsstab hinten', type: 'select', opts: ['rein / hart', 'mittel', 'raus / weich', 'demontiert', '-'] },
      { k: 'tor_side', label: 'Seitenstabilisator', type: 'select', opts: ['rein / hart', 'mittel', 'raus / weich', 'demontiert', '-'] },
      { k: 'ride_f', label: 'Höhe vorne (Achsschenkel)', type: 'select', opts: ['tief', 'mittel', 'hoch', '-'] },
      { k: 'ride_r', label: 'Höhe hinten', type: 'select', opts: ['tief', 'mittel', 'hoch', '-'] },
      { k: 'steer_col', label: 'Lenksäule / Lenkradposition', type: 'text' },
      { k: 'ackermann', label: 'Ackermann / Spurstangen-Bohrung', type: 'text' },
      { k: 'rims', label: 'Felgen (Typ)', type: 'text', ph: 'z.B. MXC / MXJ / AXP' },
      { k: 'seat_x', label: 'Sitz: Abstand Achse', type: 'text', unit: 'mm' },
      { k: 'seat_h', label: 'Sitz: Höhe / Bodenabstand', type: 'text', unit: 'mm' },
      { k: 'seat_stays', label: 'Sitzstreben', type: 'text', ph: 'Anzahl / Position' },
      { k: 'nassau', label: 'Frontverkleidung / Nassau-Panel', type: 'select', opts: ['montiert (Norm)', 'lose', 'demontiert', '-'] },
      { k: 'ballast', label: 'Zusatzgewicht', type: 'num', unit: 'kg', step: '0.5' },
      { k: 'ballast_pos', label: 'Position Zusatzgewicht', type: 'text' },
      { k: 'weight_total', label: 'Gesamtgewicht mit Fahrer', type: 'num', unit: 'kg', step: '0.5' },
      { k: 'brake_pads', label: 'Bremsbeläge', type: 'text' },
      { k: 'brake_pedal', label: 'Bremspedal / Druckpunkt', type: 'text' },
      { k: 'chassis_note', label: 'Notiz Fahrwerk', type: 'area' }
    ]
  },
  {
    id: 'sniper', title: 'Sniper V2 Inox (Vermessung)', icon: '⌾', sniper: true,
    fields: [
      { k: 'sn_tool', label: 'Messgerät', type: 'text', def: 'Sniper V2 Inox' },
      { k: 'sn_camber_l', label: 'Sturz links', type: 'text', ph: 'Ablesewert / Grad' },
      { k: 'sn_camber_r', label: 'Sturz rechts', type: 'text', ph: 'Ablesewert / Grad' },
      { k: 'sn_caster_l', label: 'Nachlauf links', type: 'text' },
      { k: 'sn_caster_r', label: 'Nachlauf rechts', type: 'text' },
      { k: 'sn_toe_l', label: 'Spur links', type: 'text', ph: 'mm oder Rasterwert' },
      { k: 'sn_toe_r', label: 'Spur rechts', type: 'text' },
      { k: 'sn_toe_sum', label: 'Spur gesamt', type: 'text' },
      { k: 'sn_dist', label: 'Messabstand / Aufbau', type: 'text', ph: 'Abstand Raster–Laser' },
      { k: 'sn_note', label: 'Notiz Vermessung', type: 'area' }
    ]
  },
  {
    id: 'motor', title: 'Motor / Vergaser', icon: '⚙',
    fields: [
      // Vorschläge (eigene Eingabe bleibt möglich): Bezeichnungen, die pooldata.js (engineOf) erkennt
      { k: 'engine', label: 'Motor', type: 'text', def: 'Rotax Max EVO Junior',
        list: ['Rotax Micro Max', 'Rotax Mini Max', 'Rotax Max EVO Junior', 'Rotax Max Junior', 'Rotax Max Senior', 'Rotax DD2',
               'IAME X30', 'OK-J', 'OK-N', 'OK', 'KZ', 'Mini 60'] },
      // Reglement: blendet Grenzwerte im Formular ein (Tabelle RULE_LIMITS in reglement.js, gleiche Bezeichnungen).
      // Der Text steht so in gespeicherten Sessions: vorhandene Einträge nie umbenennen, nur neue ergänzen
      { k: 'rules', label: 'Reglement', type: 'select',
        opts: ['RMC Clubsport 2026 · Micro', 'RMC Clubsport 2026 · Mini', 'RMC Clubsport 2026 · Junior',
               'RMC Clubsport 2026 · Senior', 'RMC Clubsport 2026 · DD2', 'RMC Clubsport 2026 · DD2 Masters'] },
      { k: 'engine_no', label: 'Motor-Nr.', type: 'text' },
      { k: 'carb', label: 'Vergaser', type: 'text', def: "Dell'Orto VHSB 34 XS" },
      { k: 'main_jet', label: 'Hauptdüse', type: 'num', step: '1' },
      { k: 'needle', label: 'Nadel (Typ)', type: 'text', ph: 'z.B. K57 / K27 – wie verbaut' },
      { k: 'needle_clip', label: 'Nadelposition (Clip von oben)', type: 'select', opts: ['1', '2', '3', '4', '5'] },
      { k: 'idle_jet', label: 'Leerlaufdüse', type: 'text' },
      { k: 'air_screw', label: 'Gemischschraube (Umdrehungen auf)', type: 'num', step: '0.25' },
      { k: 'float', label: 'Schwimmerhöhe', type: 'num', unit: 'mm', step: '0.1' },
      { k: 'needle_jet', label: 'Nadeldüse / Zerstäuber', type: 'text' },
      { k: 'slide', label: 'Gasschieber', type: 'text' },
      { k: 'plug', label: 'Zündkerze', type: 'text' },
      { k: 'plug_gap', label: 'Elektrodenabstand', type: 'num', unit: 'mm', step: '0.05' },
      { k: 'ignition', label: 'Zündung / Steuergerät-Einstellung', type: 'text' },
      { k: 'exhaust_y', label: 'Auspuff Y-Maß / Krümmerlänge', type: 'num', unit: 'mm', step: '1' },
      { k: 'exhaust_gasket', label: 'Auspuffdichtungen / Distanzen', type: 'text' },
      { k: 'airbox', label: 'Airbox / Ansaugkonfiguration', type: 'text' },
      { k: 'rad_tape', label: 'Kühlerabklebung', type: 'num', unit: '%', step: '5' },
      { k: 'water_temp', label: 'Wassertemperatur', type: 'num', unit: '°C', step: '1' },
      { k: 'egt', label: 'Abgastemperatur (EGT)', type: 'num', unit: '°C', step: '5' },
      { k: 'rpm_max', label: 'Max. Drehzahl', type: 'num', unit: '1/min', step: '100' },
      { k: 'sprocket_f', label: 'Ritzel (Motor)', type: 'num', unit: 'Z', step: '1' },
      { k: 'sprocket_r', label: 'Kettenrad (Achse)', type: 'num', unit: 'Z', step: '1' },
      { k: 'chain', label: 'Kette', type: 'select', opts: ['219', '428', '-'] },
      { k: 'chain_len', label: 'Kettenlänge', type: 'num', unit: 'Glieder', step: '1' },
      { k: 'clutch', label: 'Kupplung', type: 'text' },
      { k: 'fuel', label: 'Kraftstoff / Mischung', type: 'text' },
      { k: 'engine_note', label: 'Notiz Motor', type: 'area' }
    ]
  }
];

// Wetterfelder (teils automatisch befüllt)
const WEATHER_FIELDS = [
  { k: 'air_temp', label: 'Lufttemperatur', type: 'num', unit: '°C', step: '0.1' },
  { k: 'track_temp', label: 'Bahntemperatur', type: 'num', unit: '°C', step: '0.5' },
  { k: 'humidity', label: 'Luftfeuchte', type: 'num', unit: '%', step: '1' },
  { k: 'pressure', label: 'Luftdruck', type: 'num', unit: 'hPa', step: '0.1' },
  { k: 'wind_speed', label: 'Wind', type: 'num', unit: 'km/h', step: '1' },
  { k: 'wind_dir', label: 'Windrichtung', type: 'num', unit: '°', step: '1' },
  { k: 'clouds', label: 'Bewölkung', type: 'num', unit: '%', step: '5' },
  { k: 'rain', label: 'Niederschlag', type: 'num', unit: 'mm', step: '0.1' },
  { k: 'condition', label: 'Streckenzustand', type: 'select', opts: ['trocken', 'abtrocknend', 'feucht', 'nass', 'stehendes Wasser'] }
];

/* Strecken – Koordinaten aus den eigenen .otrack-Dateien (Zeitnahme-Geräte).
   lat/lon = Startlinie, pts = alle im Gerät gespeicherten Messpunkte
   (Start/Ziel und Zwischenzeiten). Exakt, kein Schätzwert.
   country = Land als ISO-Code (DE/IT/BE) für den Länderfilter (seit v2.16, Migration
   tracks_v6); Land der ersten 20 Strecken laut einer Laptimer-Streckendatenbank, Koordinaten
   dieser 20 unverändert aus den .otrack-Dateien. */
const DEFAULT_TRACKS = [
  { name: 'Ampfing', country: 'DE', lat: 48.245936, lon: 12.442860, pts: [[48.245936, 12.442860], [48.246232, 12.443093], [48.246409, 12.443847], [48.245413, 12.443453]] },
  { name: 'Belleben', country: 'DE', lat: 51.683639, lon: 11.639186, pts: [[51.683639, 11.639186], [51.684697, 11.639155], [51.683858, 11.639692]] },
  { name: 'Bopfingen', country: 'DE', lat: 48.851606, lon: 10.331924, pts: [[48.851606, 10.331924]] },
  { name: 'Büren', country: 'DE', lat: 51.559228, lon: 8.534125, pts: [[51.559228, 8.534125], [51.559487, 8.534310], [51.559815, 8.534439]] },
  { name: 'Harsewinkel', country: 'DE', lat: 51.946669, lon: 8.222314, pts: [[51.946669, 8.222314], [51.947261, 8.221145], [51.946621, 8.220318]] },
  { name: 'Kerpen', country: 'DE', lat: 50.888696, lon: 6.614667, pts: [[50.888696, 6.614667], [50.888284, 6.613661], [50.887295, 6.612840], [50.887793, 6.614439]] },
  { name: 'Liedolsheim', country: 'DE', lat: 49.143042, lon: 8.429869, pts: [[49.143042, 8.429869], [49.144190, 8.429978], [49.143748, 8.430470], [49.142827, 8.430873], [49.142577, 8.431742]] },
  { name: 'Lonato', country: 'IT', lat: 45.425260, lon: 10.505911, pts: [[45.425260, 10.505911], [45.424247, 10.505216], [45.426277, 10.506161], [45.424268, 10.506124]] },
  { name: 'Memmingen', country: 'DE', lat: 47.983734, lon: 10.237593, pts: [[47.983734, 10.237593]] },
  { name: 'Mülsen', country: 'DE', lat: 50.780848, lon: 12.545807, pts: [[50.780848, 12.545807], [50.781574, 12.545850], [50.781141, 12.544814]] },
  { name: 'Oppenrod', country: 'DE', lat: 50.586031, lon: 8.812829, pts: [[50.586031, 8.812829], [50.586592, 8.811950], [50.585420, 8.812744]] },
  // Notiz = Angabe des Betreibers (Kartbahn Motorsport Arena), nicht gemessen.
  { name: 'Oschersleben', country: 'DE', lat: 52.025334, lon: 11.282435, note: 'Kartbahn Motorsport Arena \u00b7 1018 m, 11 Kurven (Betreiberangabe)', pts: [[52.025334, 11.282435], [52.024979, 11.283105], [52.024984, 11.281376]] },
  // Notiz = Angabe des Betreibers (Fahr Werk Karting, Odenwaldring), nicht gemessen.
  { name: 'Schaafheim', country: 'DE', lat: 49.929872, lon: 9.016993, note: 'Fahr Werk Karting (Odenwaldring) · 1008 m, 3 Sektoren (Betreiberangabe)', pts: [[49.929872, 9.016993], [49.929839, 9.017722], [49.930277, 9.017463], [49.929976, 9.017321]] },
  { name: 'Spreewaldring', country: 'DE', lat: 51.998527, lon: 13.689969, pts: [[51.998527, 13.689969]] },
  { name: 'Straubing', country: 'DE', lat: 48.902678, lon: 12.626923, pts: [[48.902678, 12.626923]] },
  { name: 'Uchtelfangen', country: 'DE', lat: 49.380671, lon: 7.002570, pts: [[49.380671, 7.002570], [49.380686, 7.002058], [49.380509, 7.002275]] },
  { name: 'Urloffen', country: 'DE', lat: 48.569017, lon: 7.961829, pts: [[48.569017, 7.961829]] },
  { name: 'Wackersdorf', country: 'DE', lat: 49.326390, lon: 12.214997, pts: [[49.326390, 12.214997], [49.326343, 12.216597], [49.325872, 12.216168], [49.326132, 12.214776], [49.325636, 12.214481]] },
  { name: 'Walldorf', country: 'DE', lat: 49.297049, lon: 8.602670, pts: [[49.297049, 8.602670]] },
  { name: 'Wittgenborn', country: 'DE', lat: 50.289300, lon: 9.279416, pts: [[50.289300, 9.279416], [50.290173, 9.280613], [50.289619, 9.280513], [50.289867, 9.278407], [50.289841, 9.278658]] },
  // ---- Ab v2.16: Strecken aus einer Laptimer-Streckendatenbank (lokale Installation,
  // ausgelesen 12.12.2026, Auszug nur lokal, nicht im Repo). lat/lon = Start/Ziel, pts[0] = Start/Ziel,
  // weitere pts = Sektor-/Zwischenzeitpunkte der Datenbank. Keine Layoutlinien.
  // src: 'ltdb' markiert diese Einträge (Migration tracks_v3 lässt sie aus).
  // Gleiche Bahn, anderer Name (nicht doppelt angelegt, siehe TRACK_ALIAS in app.js):
  // Stefan Bellof = Oppenrod, Saarlandring = Uchtelfangen.
  // Deutschland
  { name: 'Alfsee', country: 'DE', src: 'ltdb', lat: 52.491702, lon: 7.989859, pts: [[52.491702, 7.989859]] },
  { name: 'Altes Lager', country: 'DE', src: 'ltdb', lat: 51.997227, lon: 12.994133, pts: [[51.997227, 12.994133], [51.998211, 12.993961], [51.997031, 12.996891], [51.997650, 12.994846]] },
  { name: 'Dahlemer Binz', country: 'DE', src: 'ltdb', lat: 50.401070, lon: 6.530789, pts: [[50.401070, 6.530789]] },
  { name: 'Dargelin', country: 'DE', src: 'ltdb', lat: 54.015884, lon: 13.357228, pts: [[54.015884, 13.357228]] },
  { name: 'Ehingen', country: 'DE', src: 'ltdb', lat: 48.301639, lon: 9.696918, pts: [[48.301639, 9.696918]] },
  { name: 'Emsbüren Kartworld', country: 'DE', src: 'ltdb', lat: 52.375374, lon: 7.309722, pts: [[52.375374, 7.309722], [52.374898, 7.309175], [52.375092, 7.308440]] },
  { name: 'Görlitz Ring', country: 'DE', src: 'ltdb', lat: 51.057673, lon: 14.954986, pts: [[51.057673, 14.954986]] },
  { name: 'Hagen', country: 'DE', src: 'ltdb', lat: 51.319538, lon: 7.453255, pts: [[51.319538, 7.453255], [51.320623, 7.455184], [51.319522, 7.454026], [51.319631, 7.453682]] },
  { name: 'Hahn', country: 'DE', src: 'ltdb', lat: 49.959390, lon: 7.289889, pts: [[49.959390, 7.289889], [49.960512, 7.290039], [49.959620, 7.291486]] },
  { name: 'Harz-Ring', country: 'DE', src: 'ltdb', lat: 51.762069, lon: 11.364282, pts: [[51.762069, 11.364282]] },
  { name: 'Heidbergring', country: 'DE', src: 'ltdb', lat: 53.452525, lon: 10.364124, pts: [[53.452525, 10.364124]] },
  { name: 'Lichtenberg', country: 'DE', src: 'ltdb', lat: 50.840074, lon: 13.446683, pts: [[50.840074, 13.446683], [50.839848, 13.447642]] },
  { name: 'Loschen', country: 'DE', src: 'ltdb', lat: 51.663077, lon: 14.258455, pts: [[51.663077, 14.258455]] },
  { name: 'Lüneburg', country: 'DE', src: 'ltdb', lat: 53.191462, lon: 10.369859, pts: [[53.191462, 10.369859], [53.191945, 10.366744]] },
  { name: 'Neubrandenburg', country: 'DE', src: 'ltdb', lat: 53.544780, lon: 13.321104, pts: [[53.544780, 13.321104]] },
  { name: 'Niederkrüchten', country: 'DE', src: 'ltdb', lat: 51.207543, lon: 6.235431, pts: [[51.207543, 6.235431], [51.207560, 6.235230]] },
  { name: 'Nordseering Büsum', country: 'DE', src: 'ltdb', lat: 54.127665, lon: 8.872026, pts: [[54.127665, 8.872026]] },
  { name: 'Oberberg', country: 'DE', src: 'ltdb', lat: 50.970217, lon: 7.762492, pts: [[50.970217, 7.762492]] },
  { name: 'Oberlandring', country: 'DE', src: 'ltdb', lat: 50.588246, lon: 12.050429, pts: [[50.588246, 12.050429]] },
  { name: 'RS Kartcenter', country: 'DE', src: 'ltdb', lat: 53.101646, lon: 9.979299, pts: [[53.101646, 9.979299]] },
  { name: 'Ramsloh', country: 'DE', src: 'ltdb', lat: 53.107635, lon: 7.669403, pts: [[53.107635, 7.669403]] },
  { name: 'Rathenow', country: 'DE', src: 'ltdb', lat: 52.600043, lon: 12.376286, pts: [[52.600043, 12.376286]] },
  { name: 'Rottal', country: 'DE', src: 'ltdb', lat: 48.378325, lon: 13.228724, pts: [[48.378325, 13.228724], [48.377564, 13.229104], [48.378015, 13.228427]] },
  { name: 'Saxoniaring', country: 'DE', src: 'ltdb', lat: 50.904551, lon: 13.383489, pts: [[50.904551, 13.383489]] },
  { name: 'Schleswig', country: 'DE', src: 'ltdb', lat: 54.535827, lon: 9.583166, pts: [[54.535827, 9.583166], [54.535320, 9.583796]] },
  { name: 'Schwarzbach', country: 'DE', src: 'ltdb', lat: 50.489752, lon: 10.833956, pts: [[50.489752, 10.833956]] },
  { name: 'Schönerlinde', country: 'DE', src: 'ltdb', lat: 52.656645, lon: 13.419077, pts: [[52.656645, 13.419077]] },
  { name: 'Templiner', country: 'DE', src: 'ltdb', lat: 53.103469, lon: 13.490446, pts: [[53.103469, 13.490446], [53.102254, 13.491476], [53.102717, 13.490132]] },
  { name: 'Teningen', country: 'DE', src: 'ltdb', lat: 48.120410, lon: 7.787097, pts: [[48.120410, 7.787097]] },
  { name: 'Voglsam', country: 'DE', src: 'ltdb', lat: 48.501215, lon: 12.838305, pts: [[48.501215, 12.838305]] },
  { name: 'Westerwaldring', country: 'DE', src: 'ltdb', lat: 50.715208, lon: 7.717764, pts: [[50.715208, 7.717764]] },
  // Belgien
  { name: 'Genk', country: 'BE', src: 'ltdb', lat: 50.988294, lon: 5.564724, pts: [[50.988294, 5.564724], [50.987256, 5.566215], [50.987404, 5.564130]] },
  { name: 'Spa', country: 'BE', src: 'ltdb', lat: 50.432715, lon: 5.962703, pts: [[50.432715, 5.962703], [50.432731, 5.963342], [50.431866, 5.963053], [50.432294, 5.963791]] },
  // Italien
  { name: 'Abbasanta', country: 'IT', src: 'ltdb', lat: 40.134185, lon: 8.803999, pts: [[40.134185, 8.803999]] },
  { name: 'Acquaparco', country: 'IT', src: 'ltdb', lat: 44.772666, lon: 11.987732, pts: [[44.772666, 11.987732]] },
  { name: 'Adria', country: 'IT', src: 'ltdb', lat: 45.045942, lon: 12.149737, pts: [[45.045942, 12.149737], [45.046181, 12.151336], [45.045707, 12.150414], [45.044789, 12.150979]] },
  { name: 'Alberone', country: 'IT', src: 'ltdb', lat: 46.135132, lon: 13.505644, pts: [[46.135132, 13.505644], [46.134721, 13.505543], [46.135909, 13.505711]] },
  { name: 'Alghero', country: 'IT', src: 'ltdb', lat: 40.658643, lon: 8.299100, pts: [[40.658643, 8.299100], [40.658229, 8.299758], [40.658445, 8.301338], [40.657821, 8.299506]] },
  { name: 'Bozen Safety Park', country: 'IT', src: 'ltdb', lat: 46.436799, lon: 11.314622, pts: [[46.436799, 11.314622], [46.436471, 11.314282], [46.436887, 11.312220]] },
  { name: 'Del Lago', country: 'IT', src: 'ltdb', lat: 38.008693, lon: 13.094616, pts: [[38.008693, 13.094616]] },
  { name: 'Euro Kart', country: 'IT', src: 'ltdb', lat: 40.301973, lon: 17.802978, pts: [[40.301973, 17.802978]] },
  { name: 'Lignano', country: 'IT', src: 'ltdb', lat: 45.732780, lon: 13.073118, pts: [[45.732780, 13.073118], [45.732301, 13.073939], [45.731738, 13.073185], [45.732144, 13.072819]] },
  { name: 'Mugello Kart', country: 'IT', src: 'ltdb', lat: 43.999343, lon: 11.374030, pts: [[43.999343, 11.374030]] },
  { name: 'Trentino', country: 'IT', src: 'ltdb', lat: 45.786307, lon: 11.011902, pts: [[45.786307, 11.011902], [45.786514, 11.012352], [45.786044, 11.012525], [45.785718, 11.012321]] }
];

/* Länder für den Streckenfilter: ISO-Code -> Name und Flagge. Neue Länder hier ergänzen. */
const COUNTRIES = {
  DE: { name: 'Deutschland', flag: '\u{1F1E9}\u{1F1EA}' },
  IT: { name: 'Italien', flag: '\u{1F1EE}\u{1F1F9}' },
  BE: { name: 'Belgien', flag: '\u{1F1E7}\u{1F1EA}' }
};

const SESSION_TYPES = ['Training', 'Freies Fahren', 'Zeittraining', 'Vorlauf', 'Finale', 'Test'];

/* ------------------------------------------------------------------
   Abstimmungs-Assistent
   Grundlage: allgemein gelehrte Kart-Abstimmungslogik (Wirkrichtung),
   KEINE konkreten Zahlenwerte – die sind chassis-, reifen- und
   streckenabhängig und stehen nur in deinen eigenen Aufzeichnungen.
   Regel: immer nur EINE Änderung, dann 3 saubere Runden, dann eintragen.
   ------------------------------------------------------------------ */
const TUNE_RULES = {
  intro: 'Nur eine Änderung pro Turn. Erst Reifendruck und Fahrweise ausschließen, dann Geometrie, zuletzt Steifigkeit. Jede Änderung sofort mit Rundenzeit und Wetter in die Session eintragen – nach ein paar Turns liefert dir die Auswertung eigene, belastbare Werte.',
  groups: [
    {
      title: 'Untersteuern (Kart schiebt über die Vorderachse)',
      items: [
        {
          s: 'Beim Einlenken / Kurveneingang', m: [
            ['Fahrwerk', 'Spurweite vorne verbreitern (Distanzscheiben nach außen)', 'Mehr Hebel an der Vorderachse → direkteres Einlenken. Meist die erste und wirksamste Maßnahme.'],
            ['Fahrwerk', 'Mehr Nachlauf (Caster) einstellen', 'Beim Einschlag wird das kurvenäußere Rad stärker belastet und das Kart hebt das Innenhinterrad früher an → mehr Einlenkgriff. Nachteil: schwerere Lenkung.'],
            ['Fahrwerk', 'Mehr negativen Sturz vorne', 'Größere Aufstandsfläche des kurvenäußeren Vorderrads in Schräglage. Wirkung an der Reifenabnutzung/-temperatur kontrollieren.'],
            ['Fahrwerk', 'Mehr Nachspur (Toe-out)', 'Schnelleres Ansprechen beim Einlenken, dafür unruhiger auf der Geraden und mehr Reifenverschleiß.'],
            ['Reifen', 'Luftdruck vorne anpassen', 'Bei kalter Bahn eher etwas mehr Druck vorne (Reifen kommt schneller auf Temperatur), bei heißer Bahn eher weniger. Immer kalt messen und in die App eintragen.'],
            ['Fahrwerk', 'Spurweite hinten verbreitern', 'Reduziert nach gängiger Lehre den Heckgrip → das Kart dreht leichter ein. Wirkt indirekt, deshalb erst nach den Vorderachs-Maßnahmen.']
          ]
        },
        {
          s: 'Kurvenmitte', m: [
            ['Fahrwerk', 'Sitzposition prüfen (weiter vorne/tiefer)', 'Verlagert Last auf die Vorderachse. Große Wirkung, aber aufwendig – nur wenn Geometrie ausgereizt ist.'],
            ['Fahrwerk', 'Steifigkeit hinten reduzieren (3. Lager lösen/ausbauen, Sitzstreben lösen, Seitenstabilisator raus)', 'Mehr Rahmenverwindung hinten → das Innenhinterrad hebt sauberer ab, das Kart bleibt in der Mitte nicht stehen. Wirkung ist chassisabhängig, beide Richtungen testen.'],
            ['Fahrwerk', 'Weichere/dünnere Achse testen', 'Mehr Flex hinten, das Kart rollt leichter durch die Kurvenmitte.'],
            ['Reifen', 'Luftdruck hinten leicht erhöhen', 'Reduziert die Aufstandsfläche hinten → weniger Heckgrip relativ zur Front.']
          ]
        },
        {
          s: 'Kurvenausgang / Traktion fehlt vorne', m: [
            ['Fahrwerk', 'Weniger Nachlauf', 'Zu viel Nachlauf lässt das Kart am Ausgang zu lange auf drei Rädern stehen und bremst den Vortrieb.'],
            ['Fahrwerk', 'Nassau-Panel / Frontverkleidung fest montieren', 'Versteift die Front, schnelleres Ansprechen.'],
            ['Motor', 'Kürzer übersetzen (kleineres Ritzel oder größeres Kettenrad)', 'Bessere Beschleunigung aus der Kurve, wenn die Drehzahl am Kurvenausgang einbricht. Endgeschwindigkeit prüfen.']
          ]
        }
      ]
    },
    {
      title: 'Übersteuern (Heck bricht aus)',
      items: [
        {
          s: 'Beim Einlenken / Anbremsen', m: [
            ['Fahrwerk', 'Spurweite vorne schmaler', 'Weniger aggressives Einlenken, das Heck folgt ruhiger.'],
            ['Fahrwerk', 'Weniger Nachlauf', 'Weniger Gewichtsverlagerung beim Einschlag → stabileres Heck.'],
            ['Fahrwerk', 'Vorspur (Toe-in) statt Nachspur (Toe-out)', 'Deutlich mehr Geradeauslauf- und Bremsstabilität.'],
            ['Fahrwerk', 'Sitzstreben ergänzen / 3. Lager festziehen', 'Versteift das Heck, weniger Ausbrechen. Achtung: kann bei viel Grip Hoppeln auslösen.']
          ]
        },
        {
          s: 'Am Kurvenausgang beim Gasgeben', m: [
            ['Fahrwerk', 'Spurweite hinten schmaler', 'Nach gängiger Lehre mehr Heckgrip und Traktion.'],
            ['Reifen', 'Luftdruck hinten senken', 'Größere Aufstandsfläche, mehr Traktion – bis der Reifen zu heiß wird.'],
            ['Fahrwerk', 'Steifere/dickere Achse', 'Weniger Flex, das Heck steht ruhiger.'],
            ['Motor', 'Länger übersetzen', 'Weniger Drehmomentschlag am Kurvenausgang, wenn das Heck beim Gasgeben durchdreht.']
          ]
        }
      ]
    },
    {
      title: 'Kart hoppelt / springt (Hopping)',
      items: [
        {
          s: 'Das Innenhinterrad hebt nicht ab oder setzt hart auf', m: [
            ['Fahrwerk', 'Spurweite hinten verbreitern', 'Klassische erste Maßnahme gegen Hoppeln.'],
            ['Fahrwerk', 'Steifigkeit hinten reduzieren (3. Lager lösen, Sitzstreben lösen, Seitenstabilisator raus)', 'Der Rahmen kann sich verwinden, das Innenrad hebt kontrolliert ab.'],
            ['Fahrwerk', 'Weichere Achse', 'Gleiche Richtung, oft feiner dosierbar.'],
            ['Reifen', 'Luftdruck hinten erhöhen', 'Weniger Grip, das Kart „beißt" sich nicht fest.'],
            ['Reifen', 'Reifenzustand prüfen', 'Übermäßig heiße oder alte Reifen erzeugen Hoppeln unabhängig vom Setup.']
          ]
        }
      ]
    },
    {
      title: 'Griplevel gesamt',
      items: [
        {
          s: 'Wenig Grip (kalte oder rutschige Bahn)', m: [
            ['Reifen', 'Luftdruck erhöhen', 'Reifen kommt schneller auf Temperatur. Bei kalten Bedingungen der wichtigste Hebel.'],
            ['Fahrwerk', 'Spurweiten schmaler', 'Kart wird insgesamt „griffiger" und ruhiger.'],
            ['Fahrwerk', 'Chassis weicher machen (Streben/Stabilisatoren raus)', 'Mehr Verwindung erzeugt mehr mechanischen Grip.']
          ]
        },
        {
          s: 'Zu viel Grip (heiße, eingefahrene Bahn) – Kart wird bockig, Zeiten fallen ab', m: [
            ['Reifen', 'Luftdruck senken (kalt)', 'Verhindert das Überhitzen des Reifens im Verlauf der Session.'],
            ['Fahrwerk', 'Spurweiten breiter', 'Weniger Grip, das Kart rollt freier.'],
            ['Fahrwerk', 'Chassis versteifen', 'Weniger Verwindung, weniger Aufschaukeln.'],
            ['Fahrwerk', 'Sitzposition höher/weiter hinten', 'Reduziert die Griplast, wirkt aber stark – zuletzt ändern.']
          ]
        }
      ]
    },
    {
      // Nach v2.18.1: Regen. Richtungen aus mehreren Setup-Anleitungen (Quellen in wikiEnd),
      // Reglementwerte aus den dort genannten Dokumenten. Wo sich Quellen widersprechen, steht es dabei.
      title: 'Regen / Nass (Was tun?)',
      wikiIntro: 'Im Regen fehlt den Reifen der Grip, das Kart schiebt geradeaus. Das Setup soll deshalb vorne mehr Biss geben und hinten Traktion. Hier darfst du mehrere Dinge auf einmal umbauen, danach wieder eine Änderung je Turn. Ein Startpunkt, kein Rezept: Chassis, Reifen und Wassermenge entscheiden mit.',
      items: [
        {
          s: 'Zuerst umbauen', m: [
            ['Reifen', 'Regenreifen montieren', 'Hintere Regenreifen sind oft schmaler als Slicks. Danach die Spurweite neu messen.'],
            ['Fahrwerk', 'Spurweite hinten schmaler', 'Mehr Traktion am Heck. Vorher das erlaubte Mindestmaß nachschlagen, siehe unten. Einzelne Quellen fahren hinten auch im Regen breit. Bricht das Heck aus, beides testen.'],
            ['Fahrwerk', 'Spurweite vorne breiter', 'Mehr Hebel an der Vorderachse, das Kart lenkt trotz wenig Grip ein.'],
            ['Fahrwerk', 'Mehr Nachlauf (Caster)', 'Beim Einlenken hebt das kurveninnere Hinterrad leichter an, das Kart schiebt weniger. Die Lenkung wird schwerer.'],
            ['Fahrwerk', 'Mehr Nachspur (Toe-out): Vorderräder vorne etwas nach außen', 'Die Vorderräder beißen beim Einlenken früher. Zu viel bremst auf der Geraden.']
          ]
        },
        {
          s: 'Wenn noch Zeit ist: Chassis weicher', m: [
            ['Fahrwerk', 'Torsionsstab vorne ausbauen, Sitzstreben lösen', 'Der Rahmen verwindet sich leichter und erzeugt mehr mechanischen Grip. Nicht jedes Chassis mag das: Manche Fahrer fahren vorne gerade im Regen steif.'],
            ['Fahrwerk', 'Weichere Hinterachse', 'Mehr Traktion auf rutschiger Bahn. Lohnt sich, wenn es den ganzen Tag nass bleibt.'],
            ['Fahrwerk', 'Fahrzeughöhe und Sitz höher', 'Ein höherer Schwerpunkt verlagert in der Kurve mehr Gewicht auf die äußeren Räder und drückt sie auf die Bahn.']
          ]
        },
        {
          s: 'Reifendruck, Übersetzung und Motor', m: [
            ['Reifen', 'Luftdruck eher höher als im Trockenen', 'Der Reifen wird schneller warm. Trocknet die Bahn ab, Druck wieder senken. Die Quellen sind hier uneinig, verlass dich auf deine Aufzeichnungen.'],
            ['Motor', 'Kürzer übersetzen: Motorritzel einen Zahn kleiner, z. B. von 12 auf 11', 'Du fährst langsamer durch die Kurven und brauchst Drehzahl am Ausgang. Ein Zahn vorne wirkt etwa wie 6 bis 7 Zähne mehr am Kettenrad. Danach die Kettenspannung prüfen. Drehen die Räder durch, wieder zurück. Bei Rotax Micro (14/72) und Mini (13/80) schreibt das RMC-Reglement 2026 die Übersetzung fest vor.'],
            ['Motor', 'Bei Rotax nichts am Ansauggeräuschdämpfer anbringen', 'Abkleben oder Abdecken gegen Spritzwasser verbietet das RMC-Reglement 2026 ausdrücklich (Art. 6.9).']
          ]
        },
        {
          s: 'Vorher im Reglement nachschlagen: Wie schmal darf die Hinterachse sein?', m: [
            ['Reglement', 'Rotax Junior, Senior, DD2 und DD2 Masters: Spurbreite hinten mindestens 1340 mm', 'So steht es in RMC Germany 2026 und RMC Clubsport ADAC 2026. Nach oben sind 1400 mm die Grenze. Eine Ausnahme für Regen steht dort nicht. Von 1400 mm aus sind das höchstens 30 mm je Seite nach innen.'],
            ['Reglement', 'Rotax Micro und Mini: Spurbreite hinten 1120 bis 1180 mm', 'Laut RMC Clubsport ADAC 2026, Art. 2.1. In anderen Serien können andere Maße gelten.'],
            ['Reglement', 'Heckauffahrschutz passend zur schmalen Spur', 'Er darf nicht breiter sein als die Hinterachse samt Rädern und muss die Laufflächen abdecken. Nach dem Umbau nachmessen.'],
            ['Reglement', 'Seitenkästen dürfen im Nassen nicht über die Hinterräder hinausstehen', 'CIK-Reglement 2026, Art. 9.5.4. Mit schmaler Spur hinten ist das schnell passiert.'],
            ['Reglement', 'Ausschreibung deiner Serie für das aktuelle Jahr prüfen', 'Die Werte ändern sich je Klasse, Serie und Saison. Mehr dazu in den Wiki-Einträgen, die mit „Reglement“ beginnen. Verbindlich ist immer das Originaldokument.']
          ]
        }
      ],
      wikiEnd: [
        '## Danach',
        'Trag in der Session den Streckenzustand „nass“ ein. Dann sammelt KartLab deine Nass-Setups getrennt im „Best of“ der Strecke.',
        '',
        '## Quellen zum Setup',
        '- ANGRi Racing Academy, Kart setup',
        '  https://copper-pike-6n4z.squarespace.com/kart-setup',
        '- SSC Racing, Chassis-Handbuch (2005), Kapitel Rain Set Up',
        '  https://assets.kartpulse.com/original/1X/9b7c2e0ca91fc49233ae65ac3a9b4c9472d3bea1.pdf',
        '- Superkarts! USA, Regentipps für die ProKart Challenge',
        '  https://www.superkartsusa.com/admin-pkc-articles/156-series-california-pkc/2328-tough-driver-rain-bonus.html',
        '- KartClass, 3 go kart setup changes for the rain (Übersetzung)',
        '  https://kartclass.com/blogs/news/mastering-wet-conditions-3-go-kart-setup-changes-for-the-rain',
        '- TKART, How to adjust karts set-up (Gegenmeinung: Spur hinten breit)',
        '  https://tkart.it/en/toolbox/how-to-adjust-karts-set-up/',
        '- KartPulse-Forum, Rain setup with stiff chassis (steif oder weich)',
        '  https://forums.kartpulse.com/t/rain-setup-with-stiff-chassis-too-much-grip/6134',
        '',
        '## Quellen zum Reglement',
        '- RMC Germany 2026 (vorläufige Fassung, Stand 09.01.2026)',
        '  https://cms.karthandel.com/wp-content/uploads/2026/01/reglement_adac_rmc_2026dmsb.pdf',
        '- RMC Clubsport ADAC 2026 (Ausschreibung, Stand 13.01.2026)',
        '- RMC Global Technical Regulation 2026 (Art. 6.9 und 6.22)',
        '  https://www.rotax-racing.com/assets/uploads/Regulations/RMC-Global-Technical-Regulation-2026_Final_Clean.pdf',
        '- CIK-Reglement 2026, DMSB-Fassung (Art. 9.5.4)',
        '  https://www.dmsb.de/de/automobilsport/kartsport/file/283111',
        'Stand 2026, abgerufen am 24.12.2026.'
      ].join('\n')
    },
    {
      title: 'Reifen',
      items: [
        {
          s: 'Temperaturen ungleich vorne/hinten oder links/rechts', m: [
            ['Reifen', 'Nach jeder Session alle vier Warmdrücke und Temperaturen eintragen', 'Nur so erkennst du, welcher Reifen arbeitet. Ungleiche Werte links/rechts zeigen Streckenlayout oder Geometriefehler.'],
            ['Fahrwerk', 'Bei zu heißen Vorderreifen: Sturz und Spur prüfen', 'Zu viel Vor- oder Nachspur oder falscher Sturz heizt die Front auf.'],
            ['Reifen', 'Ziel: alle vier Reifen erreichen einen ähnlichen Warmdruck-Anstieg', 'Der Anstieg kalt→warm ist aussagekräftiger als der Absolutwert.']
          ]
        }
      ]
    },
    {
      title: 'Motor / Bedüsung (Rotax Max EVO)',
      items: [
        {
          s: 'Grundsatz', m: [
            ['Motor', 'Bedüsung immer gegen die Luftdichte protokollieren, nicht gegen die Temperatur allein', 'Die App rechnet die Luftdichte aus Temperatur, Luftfeuchte und Luftdruck. Höhere Dichte = mehr Sauerstoff = tendenziell fetter, niedrigere Dichte = magerer.'],
            ['Motor', 'Konkrete Düsen- und Nadelwerte nur aus eigenen Aufzeichnungen oder dem Rotax-Handbuch übernehmen', 'Hier steht bewusst keine Tabelle: falsche Werte kosten im schlimmsten Fall den Kolben. Nach ein paar protokollierten Sessions zeigt dir die Auswertung deine eigene Linie Düse↔Luftdichte.'],
            ['Motor', 'Kerzenbild, Wassertemperatur und EGT bei jeder Änderung mitschreiben', 'Ohne diese drei Werte ist die Bedüsungsentscheidung geraten.']
          ]
        },
        {
          s: 'Symptome grob einordnen', m: [
            ['Motor', 'Motor „vierhaktet", nimmt oben kein Gas an, Kerze nass/rußig', 'Klassisches Bild für zu fett. Änderung nur in kleinen Schritten und gegen die eigene Aufzeichnung prüfen.'],
            ['Motor', 'Motor läuft heiß, EGT hoch, Leistung bricht ein, Kerze hell/weiß', 'Klassisches Bild für zu mager – sofort abstellen und prüfen, nicht weiterfahren.'],
            ['Motor', 'Drehzahl am Ende der Geraden zu hoch/zu niedrig', 'Über die Übersetzung korrigieren, nicht über die Bedüsung. Ritzel/Kettenrad und Enddrehzahl in die App eintragen.']
          ]
        }
      ]
    }
  ]
};

/* Sniper-Raster – schematisch nachgebaut nach der Ablesetafel.
   Beschriftung wie auf der Platte: oben FORWARD (Pfeil nach links),
   rechts CAMBER mit POS oben / NEG unten, unten TOE mit OUT links / IN rechts.
   Spalten, Zeilen und Nullpunkt sind einstellbar, weil die Teilung je nach
   Tafel abweichen kann – in den Einstellungen anpassen. */
/* cols/rows = Anzahl Kästchen, zx/zy = Nullpunkt als LINIENindex
   (0 = linke bzw. obere Außenlinie). Der rote Ausgangspunkt liegt auf
   einem Linienkreuz, nicht in einer Kästchenmitte. */
const SNIPER_GRID_DEFAULT = { cols: 6, rows: 13, zx: 3, zy: 4 };
