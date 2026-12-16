// Languages Schlepping.Earth offers, using Google Translate's language codes.
// cc = the flag shown when the schleper's home country doesn't speak that language.
export const LANGS = [
  ['en', 'English', 'English', 'US'], ['es', 'Español', 'Spanish', 'ES'], ['pt', 'Português', 'Portuguese', 'PT'],
  ['fr', 'Français', 'French', 'FR'], ['de', 'Deutsch', 'German', 'DE'], ['it', 'Italiano', 'Italian', 'IT'],
  ['nl', 'Nederlands', 'Dutch', 'NL'], ['sv', 'Svenska', 'Swedish', 'SE'], ['da', 'Dansk', 'Danish', 'DK'],
  ['no', 'Norsk', 'Norwegian', 'NO'], ['fi', 'Suomi', 'Finnish', 'FI'], ['is', 'Íslenska', 'Icelandic', 'IS'],
  ['et', 'Eesti', 'Estonian', 'EE'], ['pl', 'Polski', 'Polish', 'PL'], ['cs', 'Čeština', 'Czech', 'CZ'],
  ['hu', 'Magyar', 'Hungarian', 'HU'], ['ro', 'Română', 'Romanian', 'RO'], ['el', 'Ελληνικά', 'Greek', 'GR'],
  ['tr', 'Türkçe', 'Turkish', 'TR'], ['ka', 'ქართული', 'Georgian', 'GE'], ['uk', 'Українська', 'Ukrainian', 'UA'],
  ['ru', 'Русский', 'Russian', 'RU'], ['ar', 'العربية', 'Arabic', 'SA'], ['iw', 'עברית', 'Hebrew', 'IL'],
  ['fa', 'فارسی', 'Persian', 'IR'], ['ur', 'اردو', 'Urdu', 'PK'], ['hi', 'हिन्दी', 'Hindi', 'IN'],
  ['bn', 'বাংলা', 'Bengali', 'BD'], ['ne', 'नेपाली', 'Nepali', 'NP'], ['si', 'සිංහල', 'Sinhala', 'LK'],
  ['th', 'ไทย', 'Thai', 'TH'], ['vi', 'Tiếng Việt', 'Vietnamese', 'VN'], ['km', 'ខ្មែរ', 'Khmer', 'KH'],
  ['ms', 'Bahasa Melayu', 'Malay', 'MY'], ['id', 'Bahasa Indonesia', 'Indonesian', 'ID'], ['tl', 'Filipino', 'Filipino', 'PH'],
  ['zh-CN', '简体中文', 'Chinese (Simplified)', 'CN'], ['zh-TW', '繁體中文', 'Chinese (Traditional)', 'TW'],
  ['ja', '日本語', 'Japanese', 'JP'], ['ko', '한국어', 'Korean', 'KR'], ['mn', 'Монгол', 'Mongolian', 'MN'],
  ['uz', 'Oʻzbek', 'Uzbek', 'UZ'], ['kk', 'Қазақ', 'Kazakh', 'KZ'], ['am', 'አማርኛ', 'Amharic', 'ET'],
  ['sw', 'Kiswahili', 'Swahili', 'KE'], ['rw', 'Kinyarwanda', 'Kinyarwanda', 'RW'], ['mg', 'Malagasy', 'Malagasy', 'MG'],
].map(([code, name, english, cc]) => ({ code, name, english, cc }));
const BY_CODE = new Map(LANGS.map((l) => [l.code, l]));
export const langInfo = (code) => BY_CODE.get(code) || BY_CODE.get('en');

// Languages spoken per country, default first. Drives "default from home base".
export const COUNTRY_LANGS = {
  US: ['en', 'es'], CA: ['en', 'fr'], MX: ['es'], CU: ['es'], CO: ['es'], PE: ['es'], EC: ['es'], CL: ['es'], AR: ['es'],
  BR: ['pt'], UY: ['es'], BO: ['es'], VE: ['es'], GT: ['es'], CR: ['es'], PA: ['es'], PR: ['es', 'en'],
  IS: ['is'], IE: ['en'], GB: ['en'], PT: ['pt'], ES: ['es'], FR: ['fr'], NL: ['nl'], BE: ['nl', 'fr', 'de'], LU: ['fr', 'de'],
  DE: ['de'], CH: ['de', 'fr', 'it'], AT: ['de'], CZ: ['cs'], DK: ['da'], SE: ['sv'], NO: ['no'], FI: ['fi', 'sv'],
  EE: ['et'], PL: ['pl'], HU: ['hu'], IT: ['it'], GR: ['el'], TR: ['tr'], GE: ['ka'], UA: ['uk'], RU: ['ru'], RO: ['ro'],
  MA: ['ar', 'fr'], EG: ['ar'], TN: ['ar', 'fr'], SN: ['fr'], GH: ['en'], NG: ['en'], ET: ['am'], KE: ['en', 'sw'],
  TZ: ['sw', 'en'], RW: ['rw', 'en', 'fr'], ZA: ['en'], NA: ['en'], MG: ['mg', 'fr'], IL: ['iw'], JO: ['ar'], AE: ['ar'],
  SA: ['ar'], QA: ['ar'], OM: ['ar'], IR: ['fa'], UZ: ['uz'], KZ: ['kk', 'ru'], PK: ['ur', 'en'], IN: ['hi', 'en'],
  NP: ['ne'], LK: ['si'], BD: ['bn'], TH: ['th'], VN: ['vi'], KH: ['km'], MY: ['ms'], SG: ['en', 'zh-CN', 'ms'],
  ID: ['id'], PH: ['tl', 'en'], CN: ['zh-CN'], HK: ['zh-TW', 'en'], TW: ['zh-TW'], KR: ['ko'], JP: ['ja'], MN: ['mn'],
  AU: ['en'], NZ: ['en'], FJ: ['en'], PF: ['fr'],
};

// Country names as they appear in city labels (gazetteer and Google's formatted addresses).
const NAMES = {
  USA: 'US', 'United States': 'US', 'United States of America': 'US', Canada: 'CA', Mexico: 'MX', Cuba: 'CU', Colombia: 'CO',
  Peru: 'PE', Ecuador: 'EC', Chile: 'CL', Argentina: 'AR', Brazil: 'BR', Uruguay: 'UY', Bolivia: 'BO', Venezuela: 'VE',
  Guatemala: 'GT', 'Costa Rica': 'CR', Panama: 'PA', 'Puerto Rico': 'PR', Iceland: 'IS', Ireland: 'IE', UK: 'GB',
  'United Kingdom': 'GB', Portugal: 'PT', Spain: 'ES', France: 'FR', Netherlands: 'NL', Belgium: 'BE', Luxembourg: 'LU',
  Germany: 'DE', Switzerland: 'CH', Austria: 'AT', Czechia: 'CZ', 'Czech Republic': 'CZ', Denmark: 'DK', Sweden: 'SE',
  Norway: 'NO', Finland: 'FI', Estonia: 'EE', Poland: 'PL', Hungary: 'HU', Italy: 'IT', Greece: 'GR', Türkiye: 'TR',
  Turkey: 'TR', Georgia: 'GE', Ukraine: 'UA', Russia: 'RU', Romania: 'RO', Morocco: 'MA', Egypt: 'EG', Tunisia: 'TN',
  Senegal: 'SN', Ghana: 'GH', Nigeria: 'NG', Ethiopia: 'ET', Kenya: 'KE', Tanzania: 'TZ', Rwanda: 'RW',
  'South Africa': 'ZA', Namibia: 'NA', Madagascar: 'MG', Israel: 'IL', Jordan: 'JO', UAE: 'AE', 'United Arab Emirates': 'AE',
  'Saudi Arabia': 'SA', Qatar: 'QA', Oman: 'OM', Iran: 'IR', Uzbekistan: 'UZ', Kazakhstan: 'KZ', Pakistan: 'PK',
  India: 'IN', Nepal: 'NP', 'Sri Lanka': 'LK', Bangladesh: 'BD', Thailand: 'TH', Vietnam: 'VN', 'Viet Nam': 'VN',
  Cambodia: 'KH', Malaysia: 'MY', Singapore: 'SG', Indonesia: 'ID', Philippines: 'PH', China: 'CN', 'Hong Kong': 'HK',
  Taiwan: 'TW', 'South Korea': 'KR', Korea: 'KR', Japan: 'JP', Mongolia: 'MN', Australia: 'AU', 'New Zealand': 'NZ',
  Fiji: 'FJ', 'French Polynesia': 'PF',
};
// One display name per country: the first spelled-out name (not an abbreviation like USA).
export const COUNTRIES = (() => {
  const best = new Map();
  for (const [name, cc] of Object.entries(NAMES)) if (!best.has(cc) && /[a-z]/.test(name)) best.set(cc, name);
  return [...best].map(([cc, name]) => ({ cc, name })).sort((a, b) => a.name.localeCompare(b.name));
})();
export const ccFromCountry = (name) => NAMES[String(name || '').trim()] || '';
export const ccFromPlace = (label) => ccFromCountry(String(label || '').split(',').pop());
export const defaultLangFor = (cc) => (COUNTRY_LANGS[cc] || ['en'])[0];

// Flag shown for a language: the home country's own flag when it speaks that language.
export function flagFor(lang, homeCc) {
  if (homeCc && (COUNTRY_LANGS[homeCc] || []).includes(lang)) return homeCc;
  return langInfo(lang).cc;
}
const emoji = (cc) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '🏳');
// Flag images (flag-icons, MIT) because Windows does not draw flag emoji; emoji is the fallback.
export const flagImg = (cc) => /^[A-Z]{2}$/.test(cc)
  ? `<img class="flag" src="https://cdn.jsdelivr.net/npm/flag-icons@7/flags/4x3/${cc.toLowerCase()}.svg" alt="${emoji(cc)}" width="20" height="15" onerror="const s=document.createElement('span');s.className='flag';s.textContent=this.alt;this.replaceWith(s)">`
  : `<span class="flag">${emoji(cc)}</span>`;

// Map a browser language like "pt-BR" or "he" onto a supported code.
export function fromBrowser(tag) {
  tag = String(tag || 'en');
  const [base, region = ''] = tag.split('-');
  if (base === 'zh') return /TW|HK|MO|Hant/i.test(tag) ? 'zh-TW' : 'zh-CN';
  const alias = { he: 'iw', nb: 'no', nn: 'no', fil: 'tl' }[base] || base;
  return BY_CODE.has(alias) ? alias : 'en';
}
export const browserRegion = () => { const m = /-([A-Z]{2})\b/.exec(navigator.language || ''); return m ? m[1] : ''; };
export const htmlLang = (code) => ({ iw: 'he', tl: 'fil', no: 'nb' }[code] || code);
