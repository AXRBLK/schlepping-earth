// One shared record per bag model. Two entries are the same bag when the brand and model match (ignoring case,
// spaces and punctuation) and their capacity doesn't disagree: "GR1 26 L" is "GR1 26L", while "GR1" in 21 L and
// "GR1" in 26 L are two different bags. Kept in step with norm_/sameModel_ in backend/Code.gs.
const CAP = /(\d{1,3}(?:\.\d)?)\s*(?:l|lt|liters?|litres?)\b/i;
export const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
export const capIn = (name) => { const m = String(name || '').match(CAP); return m ? Math.round(Number(m[1])) : ''; };
export const baseName = (name) => norm(String(name || '').replace(new RegExp(CAP.source, 'ig'), ' '));
export function sameModel(m, brandId, name, cap) {
  if (m.brand_id !== brandId) return false;
  const mc = Number(m.capacity_l) || capIn(m.name), c = Number(cap) || capIn(name);
  if (mc && c && mc !== c) return false;
  return norm(m.name) === norm(name) || (!!mc && !!c && baseName(m.name) === baseName(name));
}
// Suggestions while typing: same brand (or a brand that starts with what's typed), and a model name that contains
// every typed word. Exact matches first, then the ones more people carry.
export function suggestModels(models, brands, brandText, modelText, carriers = () => 0, max = 4) {
  const bk = norm(brandText), words = String(modelText || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!bk && !words.length) return [];
  const brandOk = new Map(brands.map((b) => [b.id, bk && (norm(b.name) === bk ? 2 : norm(b.name).startsWith(bk) ? 1 : 0)]));
  return models.map((m) => {
    const bs = bk ? brandOk.get(m.brand_id) || 0 : 1; if (!bs) return null;
    const n = norm(m.name), hit = words.every((w) => n.includes(w)); if (words.length && !hit) return null;
    const exact = words.length && n === norm(modelText) ? 2 : 0;
    return { m, score: bs * 10 + exact * 10 + Math.min(9, carriers(m.id)) };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.m);
}
