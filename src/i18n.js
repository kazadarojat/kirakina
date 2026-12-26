/** Bahasa antarmuka. Teks asli ditulis dalam bahasa Indonesia dan menjadi kunci terjemahannya di lang.js. */
import { WORDS } from './lang.js';

export const LANGS = [['id', 'Bahasa Indonesia'], ['en', 'English'], ['ja', '日本語'], ['zh', '简体中文']];
export const LOCALE = { id: 'id-ID', en: 'en-GB', ja: 'ja-JP', zh: 'zh-CN' };

function detect() {
  if (typeof document === 'undefined') return 'id';
  try {
    const old = JSON.parse(localStorage.getItem('settings') || 'null');
    if (LANGS.some(([id]) => id === old?.lang)) return old.lang;
    if (old) return 'id'; // dipakai sebelum ada pilihan bahasa
  } catch { /* pengaturan rusak: ikuti Windows */ }
  const want = navigator.language.slice(0, 2);
  return LANGS.some(([id]) => id === want) ? want : 'en';
}
export const LANG = detect();

/** @returns {string} terjemahan sebuah kunci, atau teks aslinya bila belum ada */
export function translate(key, lang = LANG) {
  return lang === 'id' ? key : WORDS[key]?.[{ en: 0, ja: 1, zh: 2 }[lang]] ?? key;
}
/** Pemakaian: tr`Halo ${nama}`; kuncinya "Halo {0}". */
export function tr(parts, ...values) {
  return translate(parts.reduce((s, p, i) => `${s}{${i - 1}}${p}`)).replace(/\{(\d)\}/g, (_m, i) => values[i]);
}

/** Pesan galat dari proses utama datang sebagai teks jadi. */
const ERRORS = ['Format .{0} belum didukung', 'Arsip .{0} ini tidak bisa dibuka. Ekstrak dulu, lalu buka berkas karakternya', 'Arsip ini hanya berisi {0}, yang belum didukung. Ubah dulu ke .fbx, .glb, atau .vrm yang punya tulang'];
export function trError(text) {
  if (WORDS[text]) return translate(text);
  for (const key of ERRORS) {
    const [a, b] = key.split('{0}');
    if (text.startsWith(a) && text.endsWith(b)) return translate(key).replace('{0}', text.slice(a.length, text.length - b.length));
  }
  return text;
}

/** Terjemahkan halaman. Unsur dengan data-h diterjemahkan utuh beserta tag di dalamnya. */
export function translatePage(root = document) {
  document.documentElement.lang = LANG;
  if (LANG === 'id') return;
  for (const el of root.querySelectorAll('[data-h]')) el.innerHTML = translate(el.innerHTML.trim());
  for (const el of root.querySelectorAll('[title], [aria-label], [alt]')) for (const a of ['title', 'aria-label', 'alt']) if (el.hasAttribute(a)) el.setAttribute(a, translate(el.getAttribute(a)));
  const walk = document.createTreeWalker(root.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const n = walk.currentNode;
    const text = n.data.trim();
    if (text && !n.parentElement.closest('[data-h], script')) n.data = n.data.replace(text, () => translate(text));
  }
}
