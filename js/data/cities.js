import { ccFromCountry } from './locales.js';

// Built-in city gazetteer: [name, country, lat, lng]. Used for offline city search
// and as a fallback when the Google Geocoding API is not configured.
export const CITIES = [
  ['San Francisco','USA',37.77,-122.42],['Los Angeles','USA',34.05,-118.24],['San Diego','USA',32.72,-117.16],['Seattle','USA',47.61,-122.33],
  ['Portland','USA',45.52,-122.68],['Denver','USA',39.74,-104.99],['Austin','USA',30.27,-97.74],['Chicago','USA',41.88,-87.63],
  ['New York','USA',40.71,-74.01],['Boston','USA',42.36,-71.06],['Miami','USA',25.76,-80.19],['Honolulu','USA',21.31,-157.86],
  ['Anchorage','USA',61.22,-149.9],['New Orleans','USA',29.95,-90.07],['Washington','USA',38.91,-77.04],['Atlanta','USA',33.75,-84.39],
  ['Vancouver','Canada',49.28,-123.12],['Toronto','Canada',43.65,-79.38],['Montréal','Canada',45.5,-73.57],
  ['Mexico City','Mexico',19.43,-99.13],['Oaxaca','Mexico',17.07,-96.72],['Havana','Cuba',23.11,-82.37],
  ['Bogotá','Colombia',4.71,-74.07],['Medellín','Colombia',6.24,-75.58],['Lima','Peru',-12.05,-77.04],['Cusco','Peru',-13.53,-71.97],
  ['Quito','Ecuador',-0.18,-78.47],['Santiago','Chile',-33.45,-70.67],['Buenos Aires','Argentina',-34.6,-58.38],['Ushuaia','Argentina',-54.8,-68.3],
  ['São Paulo','Brazil',-23.55,-46.63],['Rio de Janeiro','Brazil',-22.91,-43.17],['Montevideo','Uruguay',-34.9,-56.16],['La Paz','Bolivia',-16.5,-68.15],
  ['Reykjavík','Iceland',64.15,-21.94],['Dublin','Ireland',53.35,-6.26],['London','UK',51.51,-0.13],['Edinburgh','UK',55.95,-3.19],
  ['Lisbon','Portugal',38.72,-9.14],['Porto','Portugal',41.15,-8.61],['Madrid','Spain',40.42,-3.7],['Barcelona','Spain',41.39,2.17],
  ['Paris','France',48.86,2.35],['Marseille','France',43.3,5.37],['Amsterdam','Netherlands',52.37,4.9],['Brussels','Belgium',50.85,4.35],
  ['Berlin','Germany',52.52,13.4],['Munich','Germany',48.14,11.58],['Hamburg','Germany',53.55,9.99],['Zürich','Switzerland',47.37,8.54],
  ['Vienna','Austria',48.21,16.37],['Prague','Czechia',50.08,14.44],['Copenhagen','Denmark',55.68,12.57],['Stockholm','Sweden',59.33,18.07],
  ['Oslo','Norway',59.91,10.75],['Tromsø','Norway',69.65,18.96],['Helsinki','Finland',60.17,24.94],['Tallinn','Estonia',59.44,24.75],
  ['Warsaw','Poland',52.23,21.01],['Kraków','Poland',50.06,19.94],['Budapest','Hungary',47.5,19.04],['Rome','Italy',41.9,12.5],
  ['Milan','Italy',45.46,9.19],['Florence','Italy',43.77,11.26],['Naples','Italy',40.85,14.27],['Athens','Greece',37.98,23.73],
  ['Istanbul','Türkiye',41.01,28.98],['Tbilisi','Georgia',41.72,44.79],['Kyiv','Ukraine',50.45,30.52],['Bucharest','Romania',44.43,26.1],
  ['Marrakesh','Morocco',31.63,-7.99],['Casablanca','Morocco',33.57,-7.59],['Cairo','Egypt',30.04,31.24],['Tunis','Tunisia',36.81,10.18],
  ['Dakar','Senegal',14.72,-17.47],['Accra','Ghana',5.6,-0.19],['Lagos','Nigeria',6.52,3.38],['Addis Ababa','Ethiopia',9.03,38.74],
  ['Nairobi','Kenya',-1.29,36.82],['Zanzibar','Tanzania',-6.16,39.2],['Kigali','Rwanda',-1.95,30.06],['Cape Town','South Africa',-33.92,18.42],
  ['Johannesburg','South Africa',-26.2,28.05],['Windhoek','Namibia',-22.56,17.08],['Antananarivo','Madagascar',-18.88,47.51],
  ['Tel Aviv','Israel',32.09,34.78],['Amman','Jordan',31.95,35.93],['Dubai','UAE',25.2,55.27],['Doha','Qatar',25.29,51.53],['Muscat','Oman',23.59,58.41],
  ['Tashkent','Uzbekistan',41.3,69.24],['Almaty','Kazakhstan',43.24,76.89],['Karachi','Pakistan',24.86,67.01],['Lahore','Pakistan',31.55,74.34],
  ['Delhi','India',28.61,77.21],['Mumbai','India',19.08,72.88],['Bengaluru','India',12.97,77.59],['Kolkata','India',22.57,88.36],
  ['Kathmandu','Nepal',27.72,85.32],['Colombo','Sri Lanka',6.93,79.86],['Dhaka','Bangladesh',23.81,90.41],
  ['Bangkok','Thailand',13.76,100.5],['Chiang Mai','Thailand',18.79,98.98],['Hanoi','Vietnam',21.03,105.85],['Ho Chi Minh City','Vietnam',10.82,106.63],
  ['Phnom Penh','Cambodia',11.56,104.92],['Kuala Lumpur','Malaysia',3.14,101.69],['Singapore','Singapore',1.35,103.82],
  ['Jakarta','Indonesia',-6.21,106.85],['Denpasar','Indonesia',-8.65,115.22],['Manila','Philippines',14.6,120.98],
  ['Hong Kong','China',22.32,114.17],['Shanghai','China',31.23,121.47],['Beijing','China',39.9,116.41],['Chengdu','China',30.57,104.07],
  ['Taipei','Taiwan',25.03,121.57],['Seoul','South Korea',37.57,126.98],['Busan','South Korea',35.18,129.08],
  ['Tokyo','Japan',35.68,139.69],['Kyoto','Japan',35.01,135.77],['Osaka','Japan',34.69,135.5],['Sapporo','Japan',43.06,141.35],
  ['Ulaanbaatar','Mongolia',47.89,106.91],['Sydney','Australia',-33.87,151.21],['Melbourne','Australia',-37.81,144.96],['Perth','Australia',-31.95,115.86],
  ['Hobart','Australia',-42.88,147.33],['Auckland','New Zealand',-36.85,174.76],['Queenstown','New Zealand',-45.03,168.66],['Nadi','Fiji',-17.78,177.44],
  ['Papeete','French Polynesia',-17.54,-149.57],
].map(([name, country, lat, lng]) => ({ name, country, lat, lng, cc: ccFromCountry(country), label: `${name}, ${country}` }));

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
export function searchCities(q, limit = 6) {
  q = norm(q.trim());
  if (!q) return [];
  const starts = [], has = [];
  for (const c of CITIES) {
    const n = norm(c.label);
    if (n.startsWith(q)) starts.push(c); else if (n.includes(q)) has.push(c);
  }
  return [...starts, ...has].slice(0, limit);
}
export const cityByName = (name) => CITIES.find((c) => c.name === name);

// Main airport for each built-in city, for auto-generated schlep titles like "SFO → OSL → KEF".
const IATA = {
  'San Francisco': 'SFO', 'Los Angeles': 'LAX', 'San Diego': 'SAN', 'Seattle': 'SEA', 'Portland': 'PDX', 'Denver': 'DEN', 'Austin': 'AUS', 'Chicago': 'ORD',
  'New York': 'JFK', 'Boston': 'BOS', 'Miami': 'MIA', 'Honolulu': 'HNL', 'Anchorage': 'ANC', 'New Orleans': 'MSY', 'Washington': 'IAD', 'Atlanta': 'ATL',
  'Vancouver': 'YVR', 'Toronto': 'YYZ', 'Montréal': 'YUL', 'Mexico City': 'MEX', 'Oaxaca': 'OAX', 'Havana': 'HAV', 'Bogotá': 'BOG', 'Medellín': 'MDE',
  'Lima': 'LIM', 'Cusco': 'CUZ', 'Quito': 'UIO', 'Santiago': 'SCL', 'Buenos Aires': 'EZE', 'Ushuaia': 'USH', 'São Paulo': 'GRU', 'Rio de Janeiro': 'GIG',
  'Montevideo': 'MVD', 'La Paz': 'LPB', 'Reykjavík': 'KEF', 'Dublin': 'DUB', 'London': 'LHR', 'Edinburgh': 'EDI', 'Lisbon': 'LIS', 'Porto': 'OPO',
  'Madrid': 'MAD', 'Barcelona': 'BCN', 'Paris': 'CDG', 'Marseille': 'MRS', 'Amsterdam': 'AMS', 'Brussels': 'BRU', 'Berlin': 'BER', 'Munich': 'MUC',
  'Hamburg': 'HAM', 'Zürich': 'ZRH', 'Vienna': 'VIE', 'Prague': 'PRG', 'Copenhagen': 'CPH', 'Stockholm': 'ARN', 'Oslo': 'OSL', 'Tromsø': 'TOS',
  'Helsinki': 'HEL', 'Tallinn': 'TLL', 'Warsaw': 'WAW', 'Kraków': 'KRK', 'Budapest': 'BUD', 'Rome': 'FCO', 'Milan': 'MXP', 'Florence': 'FLR',
  'Naples': 'NAP', 'Athens': 'ATH', 'Istanbul': 'IST', 'Tbilisi': 'TBS', 'Kyiv': 'KBP', 'Bucharest': 'OTP', 'Marrakesh': 'RAK', 'Casablanca': 'CMN',
  'Cairo': 'CAI', 'Tunis': 'TUN', 'Dakar': 'DSS', 'Accra': 'ACC', 'Lagos': 'LOS', 'Addis Ababa': 'ADD', 'Nairobi': 'NBO', 'Zanzibar': 'ZNZ',
  'Kigali': 'KGL', 'Cape Town': 'CPT', 'Johannesburg': 'JNB', 'Windhoek': 'WDH', 'Antananarivo': 'TNR', 'Tel Aviv': 'TLV', 'Amman': 'AMM', 'Dubai': 'DXB',
  'Doha': 'DOH', 'Muscat': 'MCT', 'Tashkent': 'TAS', 'Almaty': 'ALA', 'Karachi': 'KHI', 'Lahore': 'LHE', 'Delhi': 'DEL', 'Mumbai': 'BOM',
  'Bengaluru': 'BLR', 'Kolkata': 'CCU', 'Kathmandu': 'KTM', 'Colombo': 'CMB', 'Dhaka': 'DAC', 'Bangkok': 'BKK', 'Chiang Mai': 'CNX', 'Hanoi': 'HAN',
  'Ho Chi Minh City': 'SGN', 'Phnom Penh': 'PNH', 'Kuala Lumpur': 'KUL', 'Singapore': 'SIN', 'Jakarta': 'CGK', 'Denpasar': 'DPS', 'Manila': 'MNL', 'Hong Kong': 'HKG',
  'Shanghai': 'PVG', 'Beijing': 'PEK', 'Chengdu': 'TFU', 'Taipei': 'TPE', 'Seoul': 'ICN', 'Busan': 'PUS', 'Tokyo': 'HND', 'Kyoto': 'UKY',
  'Osaka': 'KIX', 'Sapporo': 'CTS', 'Ulaanbaatar': 'UBN', 'Sydney': 'SYD', 'Melbourne': 'MEL', 'Perth': 'PER', 'Hobart': 'HBA', 'Auckland': 'AKL',
  'Queenstown': 'ZQN', 'Nadi': 'NAN', 'Papeete': 'PPT',
};
// A place's airport code: its own city's, else the nearest listed city within ~150 km, else the
// first three letters of its name.
export function airportCode(label, lat, lng) {
  const name = String(label || '').split(/[·,]/)[0].trim();
  const own = CITIES.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (own && IATA[own.name]) return IATA[own.name];
  if (isFinite(lat) && isFinite(lng) && lat !== '' && lat != null) {
    let best = null, bd = Infinity;
    for (const c of CITIES) { const d = Math.hypot(c.lat - lat, (c.lng - lng) * Math.cos((lat * Math.PI) / 180)) * 111; if (d < bd) { bd = d; best = c; } }
    if (best && bd < 150 && IATA[best.name]) return IATA[best.name];
  }
  return name.normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || '???';
}
