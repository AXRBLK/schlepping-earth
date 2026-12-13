// Starter catalog. Crowdsourced from here on: schlepers add brands, models and style tags.
// [brand, model, category, style tags]
import { RETAIL } from './retail.js';
export const CATALOG = [
  ['Patagonia', 'Black Hole Duffel 55L', 'duffel', 'outdoor,weatherproof'],
  ['Patagonia', 'Black Hole MLC 45L', 'travel pack', 'outdoor,one-bag'],
  ['Osprey', 'Farpoint 40', 'travel pack', 'one-bag,outdoor'],
  ['Osprey', 'Fairview 40', 'travel pack', 'one-bag,outdoor'],
  ['Osprey', 'Daylite Plus', 'daypack', 'outdoor,minimalist'],
  ['Peak Design', 'Travel Backpack 45L', 'travel pack', 'one-bag,camera,techwear'],
  ['Peak Design', 'Everyday Backpack 20L', 'daypack', 'camera,techwear'],
  ['Tom Bihn', 'Synik 30', 'backpack', 'one-bag,made-in-usa'],
  ['Tom Bihn', 'Aeronaut 45', 'duffel', 'one-bag,made-in-usa'],
  ['Aer', 'Travel Pack 3', 'travel pack', 'one-bag,techwear,urban'],
  ['GORUCK', 'GR1 26L', 'backpack', 'rugged,made-in-usa,one-bag'],
  ['GORUCK', 'GR2 40L', 'travel pack', 'rugged,made-in-usa,one-bag'],
  ['Cotopaxi', 'Allpa 35L', 'travel pack', 'one-bag,colorful,outdoor'],
  ['Evergoods', 'Civic Travel Bag 35L', 'travel pack', 'one-bag,techwear'],
  ['Rimowa', 'Classic Cabin', 'roller', 'aluminum,heritage,luxury'],
  ['Rimowa', 'Essential Cabin', 'roller', 'polycarbonate,luxury'],
  ['Away', 'The Carry-On', 'roller', 'polycarbonate,minimalist'],
  ['Away', 'The Bigger Carry-On', 'roller', 'polycarbonate,minimalist'],
  ['Briggs & Riley', 'Baseline Essential Carry-On', 'roller', 'ballistic-nylon,business'],
  ['Tumi', '19 Degree Aluminum Carry-On', 'roller', 'aluminum,luxury,business'],
  ['Filson', 'Medium Rugged Twill Duffle', 'duffel', 'heritage,canvas,rugged'],
  ['Fjällräven', 'Kånken', 'daypack', 'heritage,colorful,minimalist'],
  ['The North Face', 'Base Camp Duffel M', 'duffel', 'outdoor,weatherproof,rugged'],
  ['Bellroy', 'Transit Backpack 28L', 'travel pack', 'minimalist,urban'],
  ['Topo Designs', 'Global Travel Bag 40L', 'travel pack', 'colorful,outdoor,one-bag'],
  ['Porter-Yoshida & Co.', 'Tanker 2Way Briefcase', 'briefcase', 'heritage,nylon,business'],
  ['Porter-Yoshida & Co.', 'Tanker Daypack', 'daypack', 'heritage,nylon,urban'],
  ['L.L.Bean', 'Boat and Tote', 'tote', 'heritage,canvas'],
  ['Eagle Creek', 'Cargo Hauler Duffel 60L', 'duffel', 'outdoor,packable'],
  ['Timbuk2', 'Classic Messenger', 'messenger', 'urban,cycling'],
  ['Chrome Industries', 'Citizen Messenger', 'messenger', 'urban,cycling,weatherproof'],
  ['Mission Workshop', 'The Rhake', 'backpack', 'techwear,urban,weatherproof'],
  ['Samsonite', 'Freeform Carry-On Spinner', 'roller', 'polycarbonate'],
  ['Monos', 'Carry-On', 'roller', 'polycarbonate,minimalist'],
  ['Eastpak', 'Tranverz S', 'roller', 'soft-shell,urban'],
  ['Eastpak', "Padded Pak'r", 'daypack', 'heritage,urban'],
  ['Herschel', 'Novel Duffle', 'duffel', 'urban,heritage'],
  ['Able Carry', 'Max Backpack', 'backpack', 'techwear,one-bag'],
  ['Minaal', 'Carry-On 3.0', 'travel pack', 'one-bag,minimalist'],
  ['ULA Equipment', 'Dragonfly', 'backpack', 'ultralight,one-bag'],
  ['Hyperlite Mountain Gear', 'Southwest 40', 'backpack', 'ultralight,dyneema,outdoor'],
  ['Gregory', 'Baltoro 65', 'backpack', 'outdoor,trekking'],
  ['Longchamp', 'Le Pliage Original L', 'tote', 'packable,heritage'],
  ['Porter-Yoshida & Co.', 'Haven Helmet Bag', 'tote', 'xpac,heritage,urban'],
  ['Baggu', 'Standard Baggu', 'tote', 'packable,colorful'],
  ['Baggu', 'Medium Nylon Crescent Bag', 'sling', 'urban,colorful'],
  ['Bellroy', 'Sling 7L', 'sling', 'minimalist,urban'],
  ['Peak Design', 'Everyday Sling 6L', 'sling', 'camera,techwear'],
  ['Aer', 'City Sling 2', 'sling', 'techwear,urban'],
  ['Patagonia', 'Ultralight Black Hole Mini Hip Pack', 'sling', 'packable,outdoor'],
  ['Cotopaxi', 'Batac 16L', 'daypack', 'colorful,packable'],
  ['Herschel', 'Little America', 'backpack', 'heritage,urban'],
  ['Herschel', 'Retreat', 'daypack', 'heritage,urban'],
  ['Arc\'teryx', 'Granville 16', 'daypack', 'weatherproof,minimalist,urban'],
  ['Arc\'teryx', 'Mantis 26', 'backpack', 'outdoor,minimalist'],
  ['Arc\'teryx', 'Arro 22', 'daypack', 'weatherproof,minimalist'],
  ['Mystery Ranch', '2-Day Assault', 'backpack', 'rugged,made-in-usa'],
  ['Mystery Ranch', 'Mission Duffel 55', 'duffel', 'rugged,outdoor'],
  ['Osprey', 'Transporter 40', 'duffel', 'outdoor,weatherproof'],
  ['Osprey', 'Aether 55', 'backpack', 'outdoor,trekking'],
  ['Deuter', 'Futura 27', 'backpack', 'outdoor,trekking'],
  ['Fjällräven', 'Kånken No. 2 Laptop', 'daypack', 'heritage,waxed'],
  ['Fjällräven', 'Splitpack Large', 'duffel', 'heritage,outdoor'],
  ['Filson', 'Rugged Twill Tote', 'tote', 'heritage,canvas,rugged'],
  ['Filson', 'Original Briefcase', 'briefcase', 'heritage,canvas,business'],
  ['Tumi', 'Alpha Bravo Navigation Backpack', 'backpack', 'ballistic-nylon,business'],
  ['Tumi', 'Alpha 3 Expandable Briefcase', 'briefcase', 'ballistic-nylon,business'],
  ['Briggs & Riley', 'Rhapsody Tote', 'tote', 'business,minimalist'],
  ['Rimowa', 'Original Check-In M', 'roller', 'aluminum,luxury'],
  ['July', 'Carry On Light', 'roller', 'polycarbonate,minimalist'],
  ['Away', 'The Everywhere Bag', 'duffel', 'minimalist,urban'],
  ['Monos', 'Metro Duffel', 'duffel', 'minimalist,urban'],
  ['Samsonite', 'Pro Slim Backpack', 'backpack', 'business,minimalist'],
  ['Chrome Industries', 'Barrage Cargo', 'backpack', 'weatherproof,cycling'],
  ['Timbuk2', 'Authority Pack', 'backpack', 'urban,cycling'],
  ['Mission Workshop', 'The Speedwell', 'messenger', 'techwear,urban,weatherproof'],
  ['Ortlieb', 'Messenger Bag', 'messenger', 'weatherproof,cycling'],
  ['Ortlieb', 'Duffle RS 85L', 'duffel', 'weatherproof,outdoor'],
  ['Tom Bihn', 'Pilot', 'briefcase', 'one-bag,made-in-usa'],
  ['Tom Bihn', 'Daylight Backpack', 'daypack', 'packable,made-in-usa'],
  ['Evergoods', 'Mountain Hip Pack 3.5L', 'sling', 'techwear,outdoor'],
  ['GORUCK', 'Bullet 15L', 'daypack', 'rugged,made-in-usa'],
  ['Able Carry', 'Daily Plus', 'daypack', 'techwear,minimalist'],
  ['Db', 'Ramverk Carry-on', 'roller', 'polycarbonate,minimalist'],
  ['Db', 'Hugger Backpack 30L', 'backpack', 'weatherproof,minimalist'],
];

export const CATEGORIES = ['backpack', 'travel pack', 'daypack', 'duffel', 'roller', 'tote', 'messenger', 'briefcase', 'sling', 'other'];

export const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Build brand + model rows with stable ids (same ids are seeded into the Google Sheet).
// Starting material and capacity for catalog models: litres from the name ("Farpoint 40", "35L"),
// otherwise a typical size for the category; material from the style tags. Schlepers can correct both.
const TYPICAL_L = { daypack: 20, backpack: 28, 'travel pack': 40, duffel: 60, roller: 39, tote: 25, messenger: 18, sling: 6, briefcase: 15 };
export function guessDetails(name, category, tags = '') {
  const m = String(name).match(/(\d{1,3})\s?L\b/i) || String(name).match(/\b(\d{2,3})\b/);
  const n = m ? +m[1] : 0, cap = n >= 4 && n <= 120 ? n : TYPICAL_L[category] || '';
  const t = String(tags).toLowerCase(), has = (k) => t.includes(k) || String(name).toLowerCase().includes(k);
  const material = has('xpac') || has('x-pac') ? 'x-pac' : has('dyneema') ? 'dyneema' : has('polycarbonate') ? 'polycarbonate' : has('alumin') ? 'aluminum'
    : has('ballistic') ? 'ballistic nylon' : has('leather') ? 'leather' : has('waxed') ? 'waxed canvas' : has('canvas') ? 'canvas' : has('cordura') ? 'cordura'
    : has('nylon') ? 'nylon' : category === 'roller' ? 'polycarbonate' : has('heritage') ? 'canvas' : 'nylon';
  return { material, capacity_l: cap };
}
export function catalogRows() {
  const brands = [], models = [], seen = new Map();
  for (const [b, m, category, style_tags] of CATALOG) {
    if (!seen.has(b)) { seen.set(b, 'br_' + slug(b)); brands.push({ id: seen.get(b), name: b, created_by: 'seed', created_at: '2026-12-08' }); }
    models.push({ id: 'md_' + slug(b) + '_' + slug(m), brand_id: seen.get(b), name: m, category, style_tags, created_by: 'seed', created_at: '2026-12-08', ...guessDetails(m, category, style_tags) });
  }
  // Retail bags (see retail.js): one model per product, its photo linked from the shop with credit.
  for (const [b, m, category, style_tags, , , price, page, img, credit] of RETAIL) {
    if (!seen.has(b)) { seen.set(b, 'br_' + slug(b)); brands.push({ id: seen.get(b), name: b, created_by: 'seed', created_at: '2026-12-12' }); }
    const id = 'md_' + slug(b) + '_' + slug(m);
    let md = models.find((x) => x.id === id);
    if (!md) { md = { id, brand_id: seen.get(b), name: m, category, style_tags, created_by: 'seed', created_at: '2026-12-12', retail: true, ...guessDetails(m, category, style_tags) }; models.push(md); }
    if (!md.image_url && img) Object.assign(md, { image_url: img, image_thumb: '', image_page: page, image_credit: credit });
    if (!md.retail_usd && price) md.retail_usd = price;
  }
  return { brands, models };
}
