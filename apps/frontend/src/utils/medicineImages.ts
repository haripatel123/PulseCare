/**
 * Client-side medicine image resolver.
 *
 * The backend seed data ships without imageUrl for most medicines, so the
 * store cards all default to the same /order-medicine.jpg. This module picks
 * a visually appropriate photograph for each medicine based on its name and
 * format (tablet / syrup / cream / inhaler / etc.).
 *
 * All URLs point at Unsplash's images CDN — real photographs under the
 * Unsplash License (free commercial use, no attribution required). We cap
 * width and request auto-format so the browser gets WebP where supported.
 *
 * The <img> tag that consumes these URLs should also set onError to fall
 * back to /order-medicine.jpg in case a photo is retired upstream.
 */

const U = (id: string, w = 400) =>
  `https://images.unsplash.com/photo-${id}?w=${w}&q=80&fit=crop&auto=format`;

// Verified-live photo pool, keyed by what the photo actually shows.
const PHOTOS = {
  tabletStrip: U('1631549916768-4119b2e5f926'),  // tablets in blister pack
  pillBottle: U('1587854692152-cbe660dbde88'),   // pill bottles
  capsules: U('1584308666744-24d5c474f2ae'),     // capsule pile
  syrup: U('1550572017-edd951b55104'),           // medicine bottle
  cream: U('1556228720-195a672e8a03'),           // skincare tube
  inhaler: U('1584362917165-526a968579e8'),      // inhaler / respiratory
  gummies: U('1585435557343-3b092031a831'),      // chewable supplements
  drops: U('1559757148-5c350d0d3c56'),           // drops bottle
  injection: U('1576091160550-2173dba999ef'),    // vial / injection
  genericPill: U('1471864190281-a93a3070b6de'),  // pills, generic
  antiseptic: U('1607619056574-7b8d3ee536b2'),   // antiseptic / first aid
  vitamin: U('1512069772995-ec65ed45afd6'),      // supplements
};

type Rule = { match: RegExp; photo: string };

// Ordered: first match wins. Specific categories first, generic last.
const RULES: Rule[] = [
  // Syrups / liquids / suspensions
  { match: /syrup|suspension|liquid|elixir|solution|drink|tonic/i, photo: PHOTOS.syrup },

  // Inhalers / sprays / aerosols
  { match: /inhaler|nasal\s*spray|spray|puff|aerosol|salbutamol/i, photo: PHOTOS.inhaler },

  // Drops (eye, ear, oral drops)
  { match: /\bdrops?\b|eye\s*drop|ear\s*drop/i, photo: PHOTOS.drops },

  // Creams / gels / ointments / lotions
  { match: /cream|gel|ointment|lotion|balm|moisturiz|moisturis|hydrocortisone|betadine|diclofenac\s*gel|aloe/i, photo: PHOTOS.cream },

  // Gummies / chewables / lozenges
  { match: /gummy|gummies|chewable|lozenge|limcee|chewy/i, photo: PHOTOS.gummies },

  // Injections / vials / IV
  { match: /injection|vial|ampoule|ampule|iv\s|\biv\b|intravenous|infus|saline/i, photo: PHOTOS.injection },

  // Antiseptic / first-aid style
  { match: /antiseptic|iodine|betadine|savlon|disinfect|bandage|wound/i, photo: PHOTOS.antiseptic },

  // Vitamins & supplements (non-chewable)
  { match: /vitamin|multivit|calcium|iron|folic|b12|cyanocob|zinc|magnesium|supplement|probiotic|lactobacillus|tocopherol/i, photo: PHOTOS.vitamin },

  // Capsules / softgels explicitly
  { match: /capsule|softgel|soft\s*gel/i, photo: PHOTOS.capsules },

  // Explicit tablet / strip language
  { match: /tablet|strip|film\s*coated|dispersible/i, photo: PHOTOS.tabletStrip },

  // Pill-bottle feel for packaged OTC named drugs
  { match: /paracetamol|dolo|crocin|ibuprofen|aspirin|disprin|combiflam|pan\s?40|pantoprazole|omeprazole|tylenol|acetaminophen|cetirizine|cetzine|loratadine|claritin|azithromycin|azithral|amoxicillin|augmentin|clopidogrel|plavix|atorvastatin|lipitor|rosuvastatin|crestor|amlodipine|telmisartan|telma|metformin|glycomet|glimepiride|glipizide|loperamide|imodium|ranitidine|zantac|simethicone|gas-x|naproxen|doxazosin|pseudoephedrine|sudafed|rosiglitazone/i, photo: PHOTOS.pillBottle },
];

export function getMedicineImage(name?: string | null, backendImageUrl?: string | null): string {
  if (backendImageUrl && backendImageUrl.trim().length > 0) return backendImageUrl;
  if (!name) return PHOTOS.genericPill;
  for (const rule of RULES) {
    if (rule.match.test(name)) return rule.photo;
  }
  return PHOTOS.genericPill;
}

export const MEDICINE_IMAGE_FALLBACK = '/order-medicine.jpg';
