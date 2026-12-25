/**
 * Mencocokkan tekstur yang diminta model dengan berkas gambar yang benar-benar ada.
 * Unduhan FBX sering memindahkan atau mengganti nama teksturnya: "Tex_Hair_Diffuse.png" menjadi "Tex_Hair_.png".
 */
const PART = /^(hair|face|body|dress|cloth|clothes|skin|eye|eyes|iris|brow|brows|eyebrow|mouth|teeth|tongue|head|shoes?|stockings?|weapon|cloak|cloack|cape|hat|skirt|pants|shirt|arm|arms|leg|legs|tail|ear|ears|pupil|lash|eyelash|eyestar|eff|effect)$/;
const COLOR = /^(d|c|diff|diffus|diffuse|albedo|base|basecolor|color|colour|col|main|rgb)$/;
const OTHER = /^(n|nrm|normal|normalmap|bump|light|lightmap|shadow|ramp|metal|metalmap|metallic|spec|specular|gloss|smoothness|rough|roughness|ao|occlusion|mask|emission|emissive|emi|glow|matcap|sphere|sdf|detail|detailmap|height|opacity|alpha|outline|fresnel)$/;
const FILLER = /^(tex|texture|textures|mat|material|map|t|m|png|\d+k?)$/;

const base = (p) => p.split(/[\\/]/).pop();
const stem = (p) => base(p).replace(/\.[a-z0-9]{2,4}$/i, '').toLowerCase();

function parse(name) {
  const words = stem(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  // Kata pemisah huruf besar hanya berguna sebelum dikecilkan.
  const camel = base(name).replace(/\.[a-z0-9]{2,4}$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  const all = new Set([...words, ...camel]);
  return {
    parts: [...all].filter((w) => PART.test(w)),
    other: [...all].some((w) => OTHER.test(w)),
    key: new Set(camel.filter((w) => !COLOR.test(w) && !OTHER.test(w) && !FILLER.test(w))),
  };
}

const overlap = (a, b) => {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / Math.max(1, a.size + b.size - n);
};

/**
 * @param {string} wanted nama tekstur di model, atau nama materialnya
 * @param {{name:string, url:string}[]} files gambar yang tersedia
 * @param {{loose?:boolean}} opt loose = folder campuran (misalnya Downloads), jadi tebakan harus lebih yakin
 * @returns {{name:string, url:string}|null}
 */
export function matchTexture(wanted, files, { loose = false } = {}) {
  if (!wanted) return null;
  const name = base(wanted).toLowerCase();
  const exact = files.find((f) => f.name.toLowerCase() === name) ?? files.find((f) => stem(f.name) === stem(name));
  if (exact) return exact;
  const w = parse(wanted);
  if (w.other) return null; // peta normal, bayangan, dan sejenisnya tidak boleh ditebak
  const scored = files.map((f) => ({ f, p: parse(f.name) })).filter(({ p }) => !p.other);
  const same = scored.filter(({ p }) => p.parts.length === w.parts.length && p.parts.every((x) => w.parts.includes(x)))
    .map((s) => ({ ...s, score: overlap(w.key, s.p.key) })).sort((a, b) => b.score - a.score);
  if (!same.length) return null;
  const sure = w.parts.length > 0 && (same[0].score >= 0.4 || (same.length === 1 && !loose));
  return sure || same[0].score >= 0.6 ? same[0].f : null;
}
