import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { ACCENTS, FONTS, SIZES, THEMES, UI_DEFAULTS, contrast, fitAccent } from '../src/ui.js';

const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const css = read('style.css');
const html = read('index.html');
const colors = (id) => {
  const block = new RegExp(`\\[data-theme=${id}\\] \\{([^}]+)\\}`).exec(css)[1];
  return Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
};

test('teks di semua tema cukup kontras (WCAG AA)', () => {
  for (const [id] of THEMES) {
    const c = colors(id);
    for (const [fg, bg, min] of [['text', 'panel', 7], ['text', 'field', 7], ['text', 'field-hi', 4.5], ['muted', 'panel', 4.5], ['muted', 'field', 4.5], ['on-accent', 'accent', 4.5], ['on-rec', 'rec', 4.5], ['accent', 'panel', 3], ['rec', 'field', 3]]) {
      const v = contrast(c[fg], c[bg]);
      assert.ok(v >= min, `${id}: ${fg} di ${bg} ${v.toFixed(2)} < ${min}`);
    }
  }
});

test('warna aksen apa pun tetap terbaca di semua tema', () => {
  assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 0.01 && Math.abs(contrast('#767676', '#ffffff') - 4.54) < 0.01);
  const steps = ['00', '33', '66', '99', 'cc', 'ff'];
  const all = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)));
  for (const [id] of THEMES) {
    const { panel } = colors(id);
    for (const hex of [...ACCENTS.slice(1).map(([x]) => x), ...all]) {
      const { accent, on } = fitAccent(hex, panel);
      assert.match(accent, /^#[0-9a-f]{6}$/);
      assert.ok(contrast(accent, panel) >= 3, `${id} ${hex} -> ${accent}`);
      assert.ok(contrast(on, accent) >= 4.5, `teks ${id} ${hex}`);
    }
  }
  assert.equal(fitAccent('#ffd93b', '#000000').accent, '#ffd93b', 'warna yang sudah jelas tidak diubah');
});

test('tiap tema dan font punya gayanya, dan nilai bawaannya ada', () => {
  for (const [id] of FONTS) assert.ok(css.includes(`[data-font=${id}]`), id);
  assert.ok(THEMES.some(([x]) => x === UI_DEFAULTS.theme) && FONTS.some(([x]) => x === UI_DEFAULTS.font) && SIZES.some(([x]) => x === UI_DEFAULTS.textSize));
});

test('semua id yang dipakai kode ada tepat satu di halaman', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const f of ['main.js', 'ui.js']) for (const [, id] of read(f).matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(ids.includes(id), `${f}: ${id}`);
  for (const [, id] of html.matchAll(/aria-controls="([^"]+)"/g)) assert.ok(ids.includes(id), id);
});
