import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { translate, trError } from '../src/i18n.js';
import { WORDS } from '../src/lang.js';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const holes = (s) => (s.match(/\{\d\}/g) ?? []).sort().join();

test('setiap kunci punya tiga terjemahan dengan isian yang sama', () => {
  for (const [k, v] of Object.entries(WORDS)) {
    assert.equal(v.length, 3, k);
    for (const t of v) { assert.ok(t, k); assert.equal(holes(t), holes(k), k); }
  }
});

test('semua tr`...` di kode ada di kamus', () => {
  for (const f of fs.readdirSync(new URL('../src/', import.meta.url)).filter((n) => n.endsWith('.js') && n !== 'i18n.js')) {
    const src = read(`src/${f}`);
    for (const m of src.matchAll(/\btr`((?:[^`$]|\$\{(?:[^{}`]|\{[^{}]*\}|`[^`]*`)*\})*)`/g)) {
      let i = 0;
      const key = m[1].replace(/\$\{(?:[^{}`]|\{[^{}]*\}|`[^`]*`)*\}/g, () => `{${i++}}`);
      assert.ok(WORDS[key], `${f}: ${key}`);
    }
  }
});

test('semua teks halaman ada di kamus', () => {
  let html = read('src/index.html').replace(/<(head|script|svg)[\s\S]*?<\/\1>/g, '');
  const need = [];
  html = html.replace(/<(\w+) data-h>([\s\S]*?)<\/\1>/g, (_m, _t, inner) => { need.push(inner.trim()); return ''; });
  for (const m of html.matchAll(/(?:title|aria-label|alt)="([^"]+)"/g)) need.push(m[1]);
  for (const t of html.replace(/<[^>]+>/g, '\n').split('\n')) need.push(t.trim());
  const same = /^$|^KiraKina$|^3D Character Studio$|^\d+ (×|fps)( \d+)?$/;
  for (const t of need) if (!same.test(t)) assert.ok(WORDS[t], t);
});

test('pesan proses utama bisa diterjemahkan', () => {
  for (const f of ['main', 'archive', 'virtual-camera']) {
    for (const m of read(`electron/${f}.cjs`).matchAll(/new Error\((['`])(.+?)\1\)/g)) {
      const key = m[2].replace(/\$\{[^}]+\}/g, '{0}');
      if (key !== 'IN_USE') assert.ok(WORDS[key], key);
    }
  }
  assert.equal(trError('Format .abc belum didukung'), 'Format .abc belum didukung');
  assert.equal(translate('Batal', 'en'), 'Cancel');
  assert.equal(translate('Batal', 'id'), 'Batal');
});
