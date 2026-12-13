// Demo-mode sample world. Every schleper here is fictional. None of this is written
// to the Google Sheet; it only appears when config.API_URL is empty.
import { catalogRows, slug } from './catalog.js';
import { RETAIL } from './retail.js';
import { cityByName } from './cities.js';
import { defaultLangFor } from './locales.js';

// handle, name, home, bio, bags [brand|model], schleps [from, to, title, start, end]
const PEOPLE = [
  ['mossy_zip', 'Inez Okafor', 'Lagos', 'One bag, three continents.', ['Osprey|Farpoint 40', 'Fjällräven|Kånken'],
    [['Lagos', 'London', 'Aunties, then Brick Lane', '2026-03-02', '2026-03-16'], ['Lagos', 'Cape Town', 'Table Mountain in the wind', '2026-06-10', '2026-06-19'], ['London', 'Reykjavík', 'Side quest north', '2026-03-09', '2026-03-12']]],
  ['strapwise', 'Kenji Arai', 'Tokyo', 'Tanker loyalist since 2009.', ['Porter-Yoshida & Co.|Tanker 2Way Briefcase', 'Porter-Yoshida & Co.|Tanker Daypack', 'Rimowa|Classic Cabin'],
    [['Tokyo', 'Taipei', 'Night markets', '2026-02-11', '2026-02-15'], ['Tokyo', 'San Francisco', 'Work, then the coast', '2026-05-03', '2026-05-12'], ['Tokyo', 'Sapporo', 'Snow and soup curry', '2026-01-20', '2026-01-24']]],
  ['duffel_dana', 'Dana Whitfield', 'Denver', 'If it does not fit in the Black Hole it stays home.', ['Patagonia|Black Hole Duffel 55L', 'Hyperlite Mountain Gear|Southwest 40'],
    [['Denver', 'Anchorage', 'Float plane week', '2026-07-04', '2026-07-13'], ['Denver', 'Cusco', 'Salkantay', '2026-04-18', '2026-04-30'], ['Denver', 'Queenstown', 'Winter in July', '2026-08-01', '2026-08-15']]],
  ['carryon_cleo', 'Cléo Marchand', 'Paris', 'Cabin size only. Always.', ['Rimowa|Essential Cabin', 'Longchamp|Le Pliage Original L'],
    [['Paris', 'Marrakesh', 'Riad hopping', '2026-04-03', '2026-04-08'], ['Paris', 'Tokyo', 'Two weeks, one roller', '2026-10-05', '2026-10-19'], ['Paris', 'Lisbon', 'Long weekend', '2026-05-21', '2026-05-24']]],
  ['ultralight_uli', 'Uli Brandt', 'Munich', 'Base weight is a lifestyle.', ['ULA Equipment|Dragonfly', 'Hyperlite Mountain Gear|Southwest 40'],
    [['Munich', 'Kathmandu', 'Annapurna circuit', '2026-10-10', '2026-11-02'], ['Munich', 'Tromsø', 'Midnight sun ridge walks', '2026-06-20', '2026-06-28']]],
  ['zip_tie_zara', 'Zara Qureshi', 'Lahore', 'Messenger bags and monsoon trains.', ['Chrome Industries|Citizen Messenger', 'Osprey|Farpoint 40'],
    [['Lahore', 'Istanbul', 'Ferries all day', '2026-03-22', '2026-03-29'], ['Lahore', 'Colombo', 'Hill country by rail', '2026-08-12', '2026-08-22']]],
  ['tumbleweed_tom', 'Tomás Rivas', 'Buenos Aires', 'Southbound whenever possible.', ['The North Face|Base Camp Duffel M', 'Cotopaxi|Allpa 35L'],
    [['Buenos Aires', 'Ushuaia', 'End of the road', '2026-01-08', '2026-01-17'], ['Buenos Aires', 'Mexico City', 'Tacos al pastor census', '2026-09-01', '2026-09-10'], ['Buenos Aires', 'Madrid', 'Family', '2026-12-01', '2026-12-20']]],
  ['harbour_hana', 'Hana Lindqvist', 'Stockholm', 'Kånken since school. No regrets.', ['Fjällräven|Kånken', 'Peak Design|Travel Backpack 45L'],
    [['Stockholm', 'Tallinn', 'Overnight ferry', '2026-02-27', '2026-03-01'], ['Stockholm', 'Singapore', 'Hawker centres', '2026-11-03', '2026-11-12']]],
  ['roll_top_rui', 'Rui Tanaka-Lima', 'São Paulo', 'Photographer. Too many lenses.', ['Peak Design|Travel Backpack 45L', 'Peak Design|Everyday Backpack 20L'],
    [['São Paulo', 'Lisbon', 'Light and tiles', '2026-05-05', '2026-05-18'], ['São Paulo', 'La Paz', 'Altitude portraits', '2026-07-22', '2026-07-30'], ['São Paulo', 'Nairobi', 'Assignment', '2026-09-14', '2026-09-27']]],
  ['gr1_gus', 'Gus Petrakis', 'Melbourne', 'Rucks before coffee.', ['GORUCK|GR1 26L', 'GORUCK|GR2 40L'],
    [['Melbourne', 'Hobart', 'Overland Track', '2026-02-02', '2026-02-10'], ['Melbourne', 'Denpasar', 'Surf and scooters', '2026-06-01', '2026-06-11'], ['Melbourne', 'Athens', 'Yiayia summer', '2026-07-15', '2026-08-05']]],
  ['canvas_cam', 'Cam Delacroix', 'Montréal', 'Waxed, patched, repaired.', ['Filson|Medium Rugged Twill Duffle', 'L.L.Bean|Boat and Tote'],
    [['Montréal', 'Reykjavík', 'Ring road', '2026-09-03', '2026-09-13'], ['Montréal', 'New Orleans', 'Jazz Fest', '2026-04-24', '2026-04-29']]],
  ['aer_amara', 'Amara Nwosu', 'Nairobi', 'Product designer. Cable pouch enthusiast.', ['Aer|Travel Pack 3', 'Bellroy|Transit Backpack 28L'],
    [['Nairobi', 'Zanzibar', 'Dhow days', '2026-03-13', '2026-03-18'], ['Nairobi', 'Dubai', 'Conference', '2026-10-20', '2026-10-24'], ['Nairobi', 'Seoul', 'Design week', '2026-11-18', '2026-11-27']]],
  ['onebag_ollie', 'Ollie Park', 'Seoul', 'Seven kilos or bust.', ['Tom Bihn|Synik 30', 'Aer|Travel Pack 3'],
    [['Seoul', 'Kyoto', 'Temples in the rain', '2026-04-06', '2026-04-11'], ['Seoul', 'Vancouver', 'Mountains and ramen', '2026-08-20', '2026-08-30']]],
  ['tote_tess', 'Tess Halloran', 'San Francisco', 'Boat and Tote, farmers market to SFO.', ['L.L.Bean|Boat and Tote', 'Away|The Carry-On', 'Topo Designs|Global Travel Bag 40L'],
    [['San Francisco', 'Oaxaca', 'Mole and mezcal', '2026-02-14', '2026-02-21'], ['San Francisco', 'Honolulu', 'Shave ice research', '2026-06-25', '2026-07-01'], ['San Francisco', 'Kyoto', 'Autumn leaves', '2026-11-10', '2026-11-20']]],
  ['metro_mei', 'Mei Lin Chau', 'Hong Kong', 'Ferries, trams and one Synik.', ['Tom Bihn|Synik 30', 'Monos|Carry-On'],
    [['Hong Kong', 'Hanoi', 'Pho at 6 a.m.', '2026-03-04', '2026-03-09'], ['Hong Kong', 'Sydney', 'Harbour to harbour', '2026-09-08', '2026-09-18'], ['Hong Kong', 'Chengdu', 'Pandas and peppercorns', '2026-05-14', '2026-05-19']]],
  ['nomad_noor', 'Noor Haddad', 'Amman', 'Every border has a story.', ['Osprey|Fairview 40', "Eastpak|Padded Pak'r"],
    [['Amman', 'Tbilisi', 'Wine country', '2026-05-02', '2026-05-10'], ['Amman', 'Cairo', 'Pyramids at dawn', '2026-02-18', '2026-02-23'], ['Amman', 'Muscat', 'Wadis and dhows', '2026-11-12', '2026-11-19']]],
  ['brief_bo', 'Bo Andersen', 'Copenhagen', 'Bikes, briefcases and Baltic ferries.', ['Porter-Yoshida & Co.|Tanker 2Way Briefcase', 'Herschel|Novel Duffle'],
    [['Copenhagen', 'Berlin', 'Night train south', '2026-04-10', '2026-04-13'], ['Copenhagen', 'Helsinki', 'Sauna circuit', '2026-01-28', '2026-02-02'], ['Copenhagen', 'New York', 'Design week, NYC', '2026-05-15', '2026-05-22']]],
  ['sling_sol', 'Sol Mendoza', 'Mexico City', 'Street food cartographer.', ['Cotopaxi|Allpa 35L', 'Timbuk2|Classic Messenger'],
    [['Mexico City', 'Havana', 'Old cars, new friends', '2026-03-12', '2026-03-18'], ['Mexico City', 'Bogotá', 'Coffee country', '2026-07-02', '2026-07-12'], ['Mexico City', 'Barcelona', 'Tapas tour', '2026-10-03', '2026-10-13']]],
  ['peak_priya', 'Priya Raman', 'Bengaluru', 'Engineer. Packs like it is a deploy.', ['Peak Design|Travel Backpack 45L', 'Able Carry|Max Backpack'],
    [['Bengaluru', 'Kathmandu', 'Base camp-ish', '2026-04-01', '2026-04-14'], ['Bengaluru', 'Singapore', 'Conference and hawkers', '2026-08-03', '2026-08-08'], ['Bengaluru', 'Colombo', 'Train to Ella', '2026-12-01', '2026-12-09']]],
  ['duffle_dmitri', 'Dmitri Volkov', 'Tbilisi', 'Mountains first, maps later.', ['Eagle Creek|Cargo Hauler Duffel 60L', 'Gregory|Baltoro 65'],
    [['Tbilisi', 'Almaty', 'Tian Shan trek', '2026-07-08', '2026-07-22'], ['Tbilisi', 'Istanbul', 'Bosphorus weekend', '2026-03-20', '2026-03-23'], ['Tbilisi', 'Tashkent', 'Silk road samsa', '2026-09-15', '2026-09-24']]],
  ['kanken_kofi', 'Kofi Mensah', 'Accra', 'Kånken in every colour.', ['Fjällräven|Kånken', 'Away|The Bigger Carry-On'],
    [['Accra', 'Dakar', 'Coast road', '2026-02-06', '2026-02-13'], ['Accra', 'Lisbon', 'Fado nights', '2026-06-04', '2026-06-12'], ['Accra', 'Kigali', 'Gorilla permits', '2026-10-08', '2026-10-15']]],
  ['carry_cora', 'Cora Whitlock', 'Edinburgh', 'Fringe, firth and flights.', ['Minaal|Carry-On 3.0', 'Longchamp|Le Pliage Original L'],
    [['Edinburgh', 'Dublin', 'Pub sessions', '2026-03-14', '2026-03-17'], ['Edinburgh', 'Reykjavík', 'Northern lights attempt', '2026-11-20', '2026-11-25'], ['Edinburgh', 'Florence', 'Uffizi and gelato', '2026-05-09', '2026-05-16']]],
  ['rhake_raf', 'Rafael Duarte', 'Lisbon', 'Hills, trams, waxed canvas.', ['Mission Workshop|The Rhake', 'Evergoods|Civic Travel Bag 35L'],
    [['Lisbon', 'Porto', 'Port and bridges', '2026-02-20', '2026-02-23'], ['Lisbon', 'Rio de Janeiro', 'Carnaval', '2026-02-12', '2026-02-19'], ['Lisbon', 'Casablanca', 'Ferry and train', '2026-09-25', '2026-10-01']]],
  ['spinner_suki', 'Suki Tan', 'Kuala Lumpur', 'Spinner wheels, hawker stalls.', ['Samsonite|Freeform Carry-On Spinner', 'Bellroy|Transit Backpack 28L'],
    [['Kuala Lumpur', 'Bangkok', 'Night markets again', '2026-01-15', '2026-01-20'], ['Kuala Lumpur', 'Perth', 'Beach and quokkas', '2026-04-20', '2026-04-28'], ['Kuala Lumpur', 'Osaka', 'Street food sprint', '2026-10-22', '2026-10-29']]],
  ['tumi_theo', 'Theo Lambert', 'Brussels', 'Consultant. 140 flights a year.', ['Tumi|19 Degree Aluminum Carry-On', 'Briggs & Riley|Baseline Essential Carry-On'],
    [['Brussels', 'Dubai', 'Client week', '2026-02-02', '2026-02-06'], ['Brussels', 'Chicago', 'Board meeting', '2026-06-15', '2026-06-18'], ['Brussels', 'Johannesburg', 'Site visit', '2026-09-07', '2026-09-12']]],
  ['mlc_maya', 'Maya Goldberg', 'Tel Aviv', 'Black Hole MLC, nothing checked.', ['Patagonia|Black Hole MLC 45L', 'Osprey|Daylite Plus'],
    [['Tel Aviv', 'Athens', 'Island hopping', '2026-06-12', '2026-06-22'], ['Tel Aviv', 'Prague', 'Christmas markets', '2026-12-10', '2026-12-15'], ['Tel Aviv', 'Delhi', 'Rajasthan loop', '2026-02-01', '2026-02-16']]],
  ['aeronaut_ash', 'Ash Kowalski', 'Kraków', 'Tom Bihn devotee. Packing cubes for packing cubes.', ['Tom Bihn|Aeronaut 45', 'Eastpak|Tranverz S'],
    [['Kraków', 'Budapest', 'Thermal baths', '2026-03-06', '2026-03-09'], ['Kraków', 'Vienna', 'Opera on a budget', '2026-05-28', '2026-06-01'], ['Kraków', 'Hanoi', 'Ha Long Bay', '2026-10-12', '2026-10-26']]],
  ['gr2_greta', 'Greta Holm', 'Oslo', 'Fjords by foot.', ['GORUCK|GR2 40L', 'Hyperlite Mountain Gear|Southwest 40'],
    [['Oslo', 'Tromsø', 'Aurora hunting', '2026-01-10', '2026-01-15'], ['Oslo', 'Queenstown', 'Routeburn', '2026-02-10', '2026-02-24'], ['Oslo', 'Ulaanbaatar', 'Steppe and gers', '2026-07-01', '2026-07-14']]],
  ['rolltop_rana', 'Rana Aziz', 'Dubai', 'Desert to dive sites.', ['Topo Designs|Global Travel Bag 40L', 'The North Face|Base Camp Duffel M'],
    [['Dubai', 'Zanzibar', 'Spice island', '2026-02-14', '2026-02-21'], ['Dubai', 'Antananarivo', 'Baobab alley', '2026-08-05', '2026-08-17'], ['Dubai', 'Doha', 'Weekend in Doha', '2026-04-02', '2026-04-04']]],
  ['monos_mateo', 'Mateo Ruiz', 'Santiago', 'Andes on weekends.', ['Monos|Carry-On', 'Osprey|Farpoint 40'],
    [['Santiago', 'Lima', 'Ceviche crawl', '2026-03-01', '2026-03-06'], ['Santiago', 'Quito', 'Equator selfie', '2026-05-11', '2026-05-17'], ['Santiago', 'Nadi', 'Island time', '2026-08-20', '2026-08-30']]],
  ['pliage_paz', 'Paz Romero', 'Madrid', 'Pliage packed flat in the Pliage.', ['Longchamp|Le Pliage Original L', 'Away|The Carry-On'],
    [['Madrid', 'Marseille', 'Calanques', '2026-06-05', '2026-06-10'], ['Madrid', 'Milan', 'Fashion week', '2026-02-20', '2026-02-25'], ['Madrid', 'Havana', 'Salsa lessons', '2026-11-02', '2026-11-12']]],
  ['baltoro_bea', 'Bea Sandoval', 'Vancouver', 'Peaks before brunch.', ['Gregory|Baltoro 65', 'Osprey|Daylite Plus'],
    [['Vancouver', 'Anchorage', 'Glacier week', '2026-07-20', '2026-07-28'], ['Vancouver', 'Papeete', 'Lagoon reset', '2026-03-02', '2026-03-12'], ['Vancouver', 'Seattle', 'Quick one', '2026-05-01', '2026-05-03']]],
];

const MOMENTS = {
  'Annapurna circuit': [['pin', 'Thorong La', 'Crossed the pass at 5,416 m before sunrise.', '2026-10-24', 28.79, 83.94], ['note', 'Gear note', 'Dragonfly carried 6.8 kg all in. Would not change a thing.', '2026-10-30']],
  'End of the road': [['pin', 'Laguna Esmeralda', 'Mud to the knees. Worth it.', '2026-01-12', -54.72, -68.12]],
  'Two weeks, one roller': [['date', 'Wheel repair', 'Rimowa client care in Ginza swapped a wheel in twenty minutes.', '2026-10-11'], ['pin', 'Naoshima', 'Day trip with only the Pliage.', '2026-10-15', 34.46, 133.99]],
  'Float plane week': [['note', 'Weight limit', 'Pilot weighed every bag. The Black Hole made it with 200 g to spare.', '2026-07-05']],
  'Pho at 6 a.m.': [['pin', 'Pho stall on Hang Bac', 'The broth starts at 4.', '2026-03-05', 21.034, 105.853, 'restaurant'], ['pin', 'Egg coffee upstairs', 'Find the alley, climb the stairs.', '2026-03-06', 21.032, 105.852, 'cafe']],
  'Coffee country': [['pin', 'Finca tour, Salento', 'Picked, washed, roasted, drank.', '2026-07-06', 4.637, -75.570, 'cafe']],
  'Tapas tour': [['pin', 'Standing bar in El Born', 'Vermut at noon is a rule here.', '2026-10-05', 41.385, 2.182, 'restaurant'], ['pin', 'Gràcia leather workshop', 'Hand-stitched a strap for my Allpa.', '2026-10-07', 41.402, 2.157, 'store']],
  'Sauna circuit': [['pin', 'Harbour sauna', 'Sauna, sea, repeat.', '2026-01-30', 60.159, 24.955, 'fun']],
  'Night markets again': [['pin', 'Boat noodles row', 'Twelve bowls, no regrets.', '2026-01-16', 13.770, 100.537, 'restaurant']],
  'Street food sprint': [['pin', 'Dotonbori takoyaki', 'Queue moves fast.', '2026-10-23', 34.669, 135.501, 'restaurant'], ['pin', 'Namba bag street', 'Three floors of totes.', '2026-10-25', 34.665, 135.500, 'store']],
  'Thermal baths': [['pin', 'Outdoor pool at dusk', 'Chess in the steam.', '2026-03-07', 47.519, 19.081, 'fun']],
  'Fado nights': [['pin', 'Tasca in Alfama', 'No menu. Trust them.', '2026-06-06', 38.711, -9.130, 'restaurant']],
  'Island hopping': [['pin', 'Ferry café, Piraeus', 'Frappé before the 7 a.m. boat.', '2026-06-13', 37.942, 23.646, 'cafe']],
  'Christmas markets': [['pin', 'Old Town market', 'Trdelník and mulled wine.', '2026-12-11', 50.087, 14.421, 'fun']],
  'Ceviche crawl': [['pin', 'Cevichería in Surquillo', 'Gone by 3 p.m.', '2026-03-02', -12.112, -77.017, 'restaurant']],
  'Lagoon reset': [['pin', 'Snorkel off the motu', 'Rays everywhere.', '2026-03-05', -17.535, -149.569, 'fun']],
};

// Sample outposts. Fictional names in real cities, nudged off the city centre.
const OUTPOSTS = [
  ['Ginza Case Clinic', 'repair', 'Tokyo', 0.012, 0.06, 'carryon_cleo', 'Wheel swapped while I waited.'],
  ['Kuramae Canvas Works', 'shop', 'Tokyo', 0.03, 0.1, 'strapwise', 'Small-batch totes, sewn upstairs.'],
  ['Shinjuku Bag Drop', 'storage', 'Tokyo', 0.01, 0.0, 'strapwise', 'Coin lockers fill up by 10. This place never does.'],
  ['Marais Maroquinerie', 'repair', 'Paris', 0.008, 0.01, 'carryon_cleo', 'Re-stitched a Pliage handle overnight.'],
  ['Canal Saint-Martin Outfitters', 'shop', 'Paris', 0.02, 0.015, 'carryon_cleo', 'Good rolltops, better coffee next door.'],
  ['Lapa Luggage Lockers', 'storage', 'Lisbon', -0.005, -0.01, 'carryon_cleo', 'Cheap, staffed, open late.'],
  ['Mission Mending Co.', 'repair', 'San Francisco', -0.015, 0.0, 'duffel_dana', 'Zips, straps, buckles. Fair prices.'],
  ['Hayes Valley Supply', 'shop', 'San Francisco', 0.0, -0.01, 'duffel_dana', 'Packs you can try with weight in them.'],
  ['Palermo Mochilas', 'shop', 'Buenos Aires', -0.01, -0.02, 'tumbleweed_tom', 'Leather daypacks made on site.'],
  ['Södermalm Sömnad', 'repair', 'Stockholm', -0.01, 0.01, 'harbour_hana', 'Fixed a torn duffel base in an afternoon.'],
];

// Sample bag colours: mostly black, like real trunks, with some colour mixed in.
const SAMPLE_COLORS = ['black', 'black', 'black', 'black', 'grey', 'navy', 'olive', 'tan', 'blue', 'green', 'red', 'orange', 'brown', 'white', 'pink', 'yellow', 'purple', 'multi'];
export const sampleColor = (id) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return SAMPLE_COLORS[h % SAMPLE_COLORS.length]; };
export function demoWorld() {
  const { brands, models } = catalogRows();
  const t = { schlepers: [], brands, models, bags: [], schleps: [], moments: [], votes: [], follows: [], outposts: [], outpostnotes: [], deals: [], dealmessages: [], dealratings: [] };
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const used = new Map(), hash = (str) => { let h = 0; for (const ch of str) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
  PEOPLE.forEach(([, , , , bags]) => bags.forEach((bm) => { const [b, m] = bm.split('|'), id = 'md_' + slug(b) + '_' + slug(m); used.set(id, (used.get(id) || 0) + 1); }));
  PEOPLE.forEach(([handle, name, home, bio, bags, schleps], i) => {
    const c = cityByName(home), sid = 's_' + handle;
    t.schlepers.push({ id: sid, handle, display_name: name, avatar_url: '', bio, home_city: c.label, home_lat: c.lat, home_lng: c.lng, home_cc: c.cc, lang: defaultLangFor(c.cc), created_at: '2026-01-0' + (1 + (i % 9)) });
    // Twice the trunk: each sample schleper also owns as many extra bags as they started with, picked
    // from catalog models that are still rare in the sample world, so every category fills out.
    const own = new Set(bags.map((bm) => { const [b, m] = bm.split('|'); return 'md_' + slug(b) + '_' + slug(m); }));
    const extra = [];
    for (let k = 0; extra.length < bags.length && k < models.length; k++) {
      const pick = [...models].filter((x) => !x.retail && !own.has(x.id)).sort((x, y) => (used.get(x.id) || 0) - (used.get(y.id) || 0) || hash(handle + x.id) - hash(handle + y.id))[0];
      if (!pick) break; own.add(pick.id); used.set(pick.id, (used.get(pick.id) || 0) + 1); extra.push(pick);
    }
    const bagIds = bags.map((bm, j) => {
      const [b, m] = bm.split('|'), id = `bag_${handle}_${j}`;
      const been = [c, ...schleps.map((x) => cityByName(x[1]))].filter((x, k, a) => x && a.indexOf(x) === k).slice(0, 4);
      const md = models.find((x) => x.id === 'md_' + slug(b) + '_' + slug(m)) || {};
      t.bags.push({ id, schleper_id: sid, model_id: 'md_' + slug(b) + '_' + slug(m), nickname: '', notes: '', image_url: '', created_at: '2026-01-10', color: sampleColor(id), material: md.material || '', capacity_l: md.capacity_l || '',
        places: JSON.stringify(been.map((x) => ({ label: x.label, cc: x.cc, lat: x.lat, lng: x.lng }))) });
      return id;
    });
    extra.forEach((md, k) => {
      const id = `bag_${handle}_x${k}`, trip = cityByName(schleps[k % schleps.length][1]);
      t.bags.push({ id, schleper_id: sid, model_id: md.id, nickname: '', notes: '', image_url: '', created_at: '2026-02-1' + (k % 9), color: sampleColor(id), material: md.material || '', capacity_l: md.capacity_l || '',
        places: JSON.stringify([c, trip].filter((x, q, a) => x && a.indexOf(x) === q).map((x) => ({ label: x.label, cc: x.cc, lat: x.lat, lng: x.lng }))) });
    });
    schleps.forEach(([from, to, title, start, end], j) => {
      const a = cityByName(from), b = cityByName(to), id = `sch_${handle}_${j}`;
      t.schleps.push({ id, schleper_id: sid, title, origin_city: a.label, origin_lat: a.lat, origin_lng: a.lng, dest_city: b.label, dest_lat: b.lat, dest_lng: b.lng, start_date: start, end_date: end, bag_ids: bagIds[j % bagIds.length], notes: '', created_at: start });
      (MOMENTS[title] || []).forEach(([kind, mt, note, date, lat, lng, category], k) =>
        t.moments.push({ id: `mo_${handle}_${j}_${k}`, schlep_id: id, kind, title: mt, note, date, place: lat != null ? mt : '', lat: lat ?? '', lng: lng ?? '', image_url: '', created_at: date, category: category || '' }));
    });
  });
  // Deterministic sample votes and follows between the fictional schlepers.
  const ids = t.schlepers.map((s) => s.id);
  const cast = (type, id) => ids.forEach((voter) => { const r = rand(); if (r > 0.45) t.votes.push({ id: 'v' + t.votes.length, schleper_id: voter, target_type: type, target_id: id, value: r > 0.55 ? 1 : -1, created_at: '2026-11-01' }); });
  t.bags.forEach((b) => cast('bag', b.id));
  t.schleps.forEach((s) => cast('schlep', s.id));
  OUTPOSTS.forEach(([name, kind, cityName, dLat, dLng, handle, note], i) => {
    const c = cityByName(cityName); if (!c) return;
    const owner = t.schlepers.find((x) => x.handle === handle) || t.schlepers[i % t.schlepers.length];
    t.outposts.push({ id: 'op_demo_' + i, schleper_id: owner.id, name, kind, address: '', city: c.label, cc: c.cc, lat: +(c.lat + dLat).toFixed(5), lng: +(c.lng + dLng).toFixed(5), note, created_at: '2026-11-0' + (1 + (i % 9)) });
    cast('outpost', 'op_demo_' + i);
  });
  // Retail bags: one sample bag per product and colourway, spread across the sample schleppers.
  RETAIL.forEach(([b, m, , , color, , price, page, img, credit], i) => {
    const owner = t.schlepers[(i * 7 + 3) % t.schlepers.length], md = models.find((x) => x.id === 'md_' + slug(b) + '_' + slug(m)) || {};
    t.bags.push({ id: 'bag_retail_' + i, schleper_id: owner.id, model_id: md.id, nickname: '', notes: '', image_url: img || '', image_page: img ? page : '', image_credit: img ? credit : '', created_at: '2026-12-1' + (i % 3), color, material: md.material || '', capacity_l: md.capacity_l || '', new_usd: price || '',
      places: JSON.stringify([{ label: owner.home_city, cc: owner.home_cc, lat: owner.home_lat, lng: owner.home_lng }]) });
  });
  // a handful of sample bags are open to trade or sell
  t.bags.forEach((b, i) => { if (i % 11 === 3) b.open_to = 'trade'; else if (i % 13 === 5) b.open_to = 'sell'; else if (i % 29 === 7) b.open_to = 'both'; });
  t.bags.forEach((b, i) => { if (b.open_to) b.condition = JSON.stringify({ wear: 1 + (i % 4), life: ['long', 'years', 'years', 'short'][i % 4], funk: i % 5 === 0 ? 'faint' : 'none', ...(i % 5 === 0 ? { funk_note: 'Faint campfire smell from one trip.' } : {}), stains: i % 4 === 3, ...(i % 4 === 3 ? { stains_note: 'Coffee ring on the base panel.' } : {}), repairs: i % 6 === 1, ...(i % 6 === 1 ? { repairs_note: 'Zipper pull replaced.' } : {}) }); });
  t.bags.forEach((b, i) => { if (b.open_to === 'sell' || b.open_to === 'both') { b.new_usd = b.new_usd || 120 + (i % 7) * 35; b.asking_usd = Math.round(b.new_usd * (0.75 - (i % 4) * 0.1)); } });
  // a few sample ratings from past deals
  t.dealratings = [];
  t.schlepers.forEach((sp, i) => { if (i % 3 === 0) for (let k = 0; k < 1 + (i % 3); k++) t.dealratings.push({ id: 'dr_demo_' + i + '_' + k, deal_id: 'dl_demo_' + i + '_' + k, rater_id: t.schlepers[(i + 5 + k) % t.schlepers.length].id, ratee_id: sp.id, communication: 5 - (k % 2), accuracy: 4 + ((i + k) % 2), shipping: 3 + ((i + k) % 3), comment: ['Bag was exactly as described.', 'Fast shipper, well packed.', 'Easy trade, would deal again.'][(i + k) % 3], created_at: '2026-11-' + String(5 + i).padStart(2, '0') + 'T12:00:00Z' }); });
  // Sample contact details, and notes from other schlepers with a few hearts each.
  const PHONES = ['+81 3-5830-1150', '+1 415-555-0148', '+34 932 68 47 15', '+44 20 7946 0321', '+33 1 42 74 55 10', '+49 30 609 31 642'];
  t.outposts.forEach((o, i) => { if (i % 3 !== 2) { o.phone = PHONES[i % PHONES.length]; o.website = 'https://example.com/' + o.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'); } });
  t.outpostnotes = [];
  const NOTES = [
    'Ask for the *spare buckle drawer*. They have parts for bags they don’t even sell.',
    'Went back twice:\n- zipper slider swapped in 10 min\n- strap re-stitched overnight\n- __cash only__',
    'Small but the staff *really* know packs. Try before you buy.',
    'Closes early on Sundays. Good place to kill an hour before a train.',
    '- lockers fit a 40L duffel\n- pay by card\n- *open till midnight*',
    'They patched a hole in my X-Pac so cleanly I can’t find it.',
    'Bring the bag clean or they charge a __cleaning fee__.',
    'Great selection of *sling* bags, not much in big packs.',
  ];
  t.outposts.forEach((o, i) => {
    const n = (i % 3) + (i % 2);
    for (let k = 0; k < n; k++) {
      const author = t.schlepers[(i * 5 + k * 7 + 3) % t.schlepers.length]; if (author.id === o.schleper_id) continue;
      const id = 'on_demo_' + i + '_' + k;
      t.outpostnotes.push({ id, outpost_id: o.id, schleper_id: author.id, body: NOTES[(i + k * 3) % NOTES.length], created_at: '2026-11-' + String(10 + ((i + k) % 18)).padStart(2, '0') + 'T12:00:00Z' });
      ids.forEach((voter) => { if (voter !== author.id && rand() > 0.82 - k * 0.1) t.votes.push({ id: 'v' + t.votes.length, schleper_id: voter, target_type: 'note', target_id: id, value: 1, created_at: '2026-11-20' }); });
    }
  });
  ids.forEach((a) => ids.forEach((b) => { if (a !== b && rand() > 0.78) t.follows.push({ id: 'f' + t.follows.length, follower_id: a, followee_id: b, created_at: '2026-11-01' }); }));
  return t;
}
