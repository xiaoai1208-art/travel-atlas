/**
 * Curated country / city → landmark mapping (human-reviewed).
 *
 * Entries here win over the automatic ranking. Every QID was checked against
 * Wikidata (label + description) before being added. The hero image is the
 * landmark's own Wikidata image (P18), so the photo's subject is the landmark
 * itself — unless `image` names a specific Wikimedia Commons file.
 *
 * To fix a wrong picture: add or edit an entry, then rebuild that country from
 * the Data page (or POST /api/landmarks/rebuild { "scope": "country", "code": "XX" }).
 */
export type LandmarkMapping = {
  /** Wikidata QID of the primary (most recognisable) landmark. */
  primary: string
  /** Further recognisable landmarks, most important first. */
  secondary?: string[]
  /** Optional Commons file name to use instead of the landmark's P18 image. */
  image?: string
  note?: string
}

export const countryLandmarks: Record<string, LandmarkMapping> = {
  MY: { primary: 'Q83063', secondary: ['Q15278743', 'Q1954873'], note: 'Petronas Towers; George Town & Melaka heritage; Stadthuys' },
  JP: { primary: 'Q39231', secondary: ['Q183536', 'Q714828', 'Q57965'], note: 'Mount Fuji; Tokyo Tower; Fushimi Inari; Tokyo Skytree' },
  FR: { primary: 'Q243', secondary: ['Q64436', 'Q19675'], note: 'Eiffel Tower; Arc de Triomphe; Louvre' },
  CN: { primary: 'Q12501', secondary: ['Q80290', 'Q125474'], note: 'Great Wall; Forbidden City; The Bund' },
  IT: { primary: 'Q10285', secondary: ['Q39054', 'Q309243'], note: 'Colosseum; Leaning Tower of Pisa; Grand Canal (Venice)' },
  GB: { primary: 'Q41225', secondary: ['Q83125', 'Q39671'], note: 'Big Ben; Tower Bridge; Stonehenge' },
  SG: { primary: 'Q548679', secondary: ['Q208760'], note: 'Marina Bay Sands; Merlion' },
  TH: { primary: 'Q873769', secondary: ['Q724970'], note: 'Grand Palace; Wat Arun' },
  PR: { primary: 'Q550502', note: 'Castillo San Felipe del Morro (automatic pick was a painting inside an art museum)' },
  NL: { primary: 'Q12012965', secondary: ['Q190804'], note: 'Windmills at Kinderdijk; Rijksmuseum (automatic pick was a church in Curaçao)' },
  VI: { primary: 'Q4573739', note: 'Trunk Bay (automatic pick was an oil refinery)' },
  SB: { primary: 'Q6772429', note: 'Marovo Lagoon (automatic pick was a WWII airfield photo)' },
  MO: { primary: 'Q1551411', secondary: ['Q837935'], note: 'Ruins of St. Paul\'s; Senado Square (automatic pick was a hotel)' },
  EE: { primary: 'Q726803', secondary: ['Q859010'], note: 'Tallinn Old Town; Toompea Castle (automatic pick was the Gulf of Finland)' },
  LU: { primary: 'Q1205254', note: 'Grand Ducal Palace (automatic pick was the Way of St James)' },
  SI: { primary: 'Q648902', note: 'Lake Bled (automatic pick was the Way of St James)' },
  JE: { primary: 'Q1313383', note: 'Mont Orgueil castle (automatic pick was a zoo)' },
  KR: { primary: 'Q482485', secondary: ['Q69134'], note: 'Gyeongbokgung; N Seoul Tower' },
  CH: { primary: 'Q1374', secondary: ['Q15312'], note: 'Matterhorn; Jungfrau' },
  US: { primary: 'Q9202', secondary: ['Q44440', 'Q118841'], note: 'Statue of Liberty; Golden Gate Bridge; Grand Canyon' },
  CA: { primary: 'Q134883', secondary: ['Q1072342', 'Q745964'], note: 'CN Tower; Moraine Lake; Château Frontenac' },
  MX: { primary: 'Q1128327', secondary: ['Q5859'], note: 'Temple of Kukulcan (El Castillo); Chichen Itza' },
  BR: { primary: 'Q79961', secondary: ['Q210722'], note: 'Christ the Redeemer; Sugarloaf Mountain (Rio)' },
  AR: { primary: 'Q367943', secondary: ['Q831389'], note: 'Perito Moreno Glacier; Obelisco de Buenos Aires' },
  PE: { primary: 'Q676203', note: 'Machu Picchu' },
  CL: { primary: 'Q20350', secondary: ['Q901646'], note: 'Moai (Easter Island); Torres del Paine' },
  CO: { primary: 'Q91110', note: 'Castillo San Felipe de Barajas, Cartagena' },
  CU: { primary: 'Q1352908', note: 'El Capitolio, Havana' },
  EG: { primary: 'Q37200', secondary: ['Q12508'], note: 'Great Pyramid of Giza; Giza pyramid complex' },
  MA: { primary: 'Q41346', note: 'Hassan II Mosque' },
  ZA: { primary: 'Q213360', note: 'Table Mountain' },
  KE: { primary: 'Q207724', note: 'Masai Mara' },
  TZ: { primary: 'Q7296', note: 'Mount Kilimanjaro' },
  IN: { primary: 'Q9141', note: 'Taj Mahal' },
  NP: { primary: 'Q513', secondary: ['Q889902'], note: 'Mount Everest; Boudhanath' },
  LK: { primary: 'Q272153', note: 'Sigiriya' },
  ID: { primary: 'Q42798', note: 'Borobudur Temple' },
  VN: { primary: 'Q190128', note: 'Ha Long Bay' },
  PH: { primary: 'Q977422', note: 'Chocolate Hills' },
  KH: { primary: 'Q43473', note: 'Angkor Wat' },
  MM: { primary: 'Q464535', note: 'Shwedagon Pagoda' },
  LA: { primary: 'Q1059720', note: 'Pha That Luang' },
  TW: { primary: 'Q83101', note: 'Taipei 101' },
  AE: { primary: 'Q12495', note: 'Burj Khalifa' },
  SA: { primary: 'Q27356', secondary: ['Q656743'], note: 'Hegra (Al-Hijr); Kingdom Centre' },
  QA: { primary: 'Q1148353', note: 'Museum of Islamic Art, Doha' },
  TR: { primary: 'Q12506', note: 'Hagia Sophia' },
  GR: { primary: 'Q10288', note: 'Parthenon' },
  ES: { primary: 'Q48435', note: 'Sagrada Família' },
  PT: { primary: 'Q215003', note: 'Belém Tower' },
  DE: { primary: 'Q82425', note: 'Brandenburg Gate' },
  BE: { primary: 'Q180901', note: 'Atomium' },
  AT: { primary: 'Q131330', note: 'Schönbrunn Palace' },
  CZ: { primary: 'Q204871', note: 'Charles Bridge' },
  HU: { primary: 'Q11819', note: 'Hungarian Parliament Building' },
  PL: { primary: 'Q18820', note: 'Wawel Castle' },
  RU: { primary: 'Q129846', note: "Saint Basil's Cathedral" },
  UA: { primary: 'Q830054', note: 'Saint Sophia Cathedral, Kyiv' },
  IE: { primary: 'Q239477', note: 'Cliffs of Moher' },
  IS: { primary: 'Q271466', secondary: ['Q38519'], note: 'Hallgrímskirkja; Gullfoss' },
  NO: { primary: 'Q193989', note: 'Geirangerfjord' },
  SE: { primary: 'Q648483', note: 'Stockholm City Hall' },
  DK: { primary: 'Q943946', note: 'Nyhavn' },
  FI: { primary: 'Q738015', note: 'Helsinki Cathedral' },
  HR: { primary: 'Q931733', note: 'Walls of Dubrovnik' },
  AU: { primary: 'Q45178', secondary: ['Q33910'], note: 'Sydney Opera House; Uluru' },
  NZ: { primary: 'Q187197', note: 'Milford Sound' },
  IL: { primary: 'Q186312', note: 'Masada' },
  IR: { primary: 'Q4519', note: 'Naqsh-e Jahan Square' },
  PK: { primary: 'Q330872', note: 'Badshahi Mosque' },
  MN: { primary: 'Q1165021', note: 'Genghis Khan Equestrian Statue' },
  UZ: { primary: 'Q1373583', note: 'Registan, Samarkand' },
  BT: { primary: 'Q2209873', note: "Paro Taktsang (Tiger's Nest)" },
}

/** Keyed by the city's Wikidata QID. */
export const cityLandmarks: Record<string, LandmarkMapping> = {
  Q1865: { primary: 'Q83063', note: 'Kuala Lumpur → Petronas Towers' },
  Q61092: { primary: 'Q131465681', note: 'George Town (Penang) → heritage city' },
  Q61089: { primary: 'Q1954873', note: 'Melaka → Stadthuys, Dutch Square' },
  Q1490: { primary: 'Q183536', secondary: ['Q57965'], note: 'Tokyo → Tokyo Tower; Tokyo Skytree' },
  Q34600: { primary: 'Q714828', note: 'Kyoto → Fushimi Inari-taisha' },
  Q90: { primary: 'Q243', note: 'Paris → Eiffel Tower' },
  Q220: { primary: 'Q10285', note: 'Rome → Colosseum' },
}
