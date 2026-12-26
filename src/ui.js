/** Tampilan aplikasi: tab, tema, font, ukuran teks, dan angka di samping tiap penggeser. */
import { tr } from './i18n.js';

export const THEMES = [
  ['yozakura', tr`Yozakura`, 'dark'], ['grafit', tr`Grafit`, 'dark'], ['arcade', tr`Arcade`, 'dark'],
  ['sakura', tr`Sakura`, 'light'], ['langit', tr`Langit`, 'light'], ['kontras', tr`Kontras tinggi`, 'dark'],
];
// Semua font ini bawaan Windows 10 dan 11, jadi tidak ada berkas font yang perlu disertakan.
export const FONTS = [
  ['segoe', 'Segoe UI', tr`Bawaan`], ['yugothic', 'Yu Gothic UI', tr`Anime`], ['bahnschrift', 'Bahnschrift', tr`Game`],
  ['candara', 'Candara', tr`Lembut`], ['trebuchet', 'Trebuchet MS', tr`Ceria`], ['verdana', 'Verdana', tr`Mudah dibaca`],
  ['calibri', 'Calibri', tr`Rapi`], ['corbel', 'Corbel', tr`Modern`], ['tahoma', 'Tahoma', tr`Padat`], ['franklin', 'Franklin Gothic', tr`Tegas`],
  ['comic', 'Comic Sans MS', tr`Santai`], ['print', 'Segoe Print', tr`Tulisan tangan`], ['ink', 'Ink Free', tr`Coretan`],
  ['georgia', 'Georgia', tr`Klasik`], ['constantia', 'Constantia', tr`Buku cerita`], ['consolas', 'Consolas', tr`Kode`],
];
/** Warna aksen; 'theme' memakai warna bawaan tema. Warna buatan sendiri disimpan sebagai #rrggbb. */
export const ACCENTS = [
  ['theme', tr`Ikut tema`], ['#ff8fb8', tr`Merah muda`], ['#ff5a5f', tr`Merah`], ['#ff9f43', tr`Oranye`], ['#ffd93b', tr`Kuning`], ['#9ad83c', tr`Hijau muda`],
  ['#35c77b', tr`Hijau`], ['#2fd6c4', tr`Toska`], ['#4cb4ff', tr`Biru langit`], ['#5b7cff', tr`Biru`], ['#a77bff', tr`Ungu`], ['#f062d0', tr`Magenta`],
];
export const SIZES = [['small', tr`Kecil`], ['normal', tr`Normal`], ['large', tr`Besar`]];
export const UI_DEFAULTS = { theme: 'yozakura', font: 'segoe', textSize: 'normal', accent: 'theme', tab: 'character' };

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Cerahkan atau gelapkan warna pilihan secukupnya agar tetap terlihat di panel, lalu pilih warna teks di atasnya. */
export function fitAccent(hex, panel) {
  const toward = luminance(panel) < 0.18 ? 255 : 0;
  let accent = hex;
  for (let k = 0.04; contrast(accent, panel) < 3.2 && k < 1; k += 0.04) {
    accent = `#${rgb(hex).map((v) => Math.round(v + (toward - v) * k).toString(16).padStart(2, '0')).join('')}`;
  }
  return { accent, on: contrast(accent, '#000000') >= contrast(accent, '#ffffff') ? '#000000' : '#ffffff' };
}
const isHex = (v) => /^#[0-9a-f]{6}$/i.test(v);

const $ = (id) => document.getElementById(id);
const known = (list, id, fallback) => (list.some(([x]) => x === id) ? id : fallback);
const percent = (v) => `${Math.round(v * 100)}%`;
const FORMAT = {
  lightAngle: (v) => (!v ? tr`Tengah` : v > 0 ? tr`${v}° kanan` : tr`${-v}° kiri`),
  pipSize: (v) => tr`${v} piksel`,
  propSize: (v) => `${Math.round(2 ** v * 100)}%`,
  ...Object.fromEntries(['propX', 'propY', 'propZ'].map((k) => [k, (v) => `${(v * 100).toFixed(1).replace('.0', '')} cm`])),
  ...Object.fromEntries(['propRX', 'propRY', 'propRZ'].map((k) => [k, (v) => `${v}°`])),
  breathRate: (v) => tr`${v} per menit`,
};

/** Perbarui isi warna dan angka sebuah penggeser. */
export function syncRange(el) {
  const v = Number(el.value);
  el.style.setProperty('--p', `${((v - el.min) / (el.max - el.min)) * 100}%`);
  const out = el.parentElement.querySelector('output');
  if (out) out.textContent = (FORMAT[el.id] ?? percent)(v);
}

function applyLook(S) {
  const root = document.documentElement;
  root.dataset.theme = known(THEMES, S.theme, UI_DEFAULTS.theme);
  root.dataset.font = known(FONTS, S.font, UI_DEFAULTS.font);
  root.dataset.size = known(SIZES, S.textSize, UI_DEFAULTS.textSize);
  root.style.removeProperty('--accent');
  root.style.removeProperty('--on-accent');
  const css = getComputedStyle(root);
  const [panel, own] = ['--panel', '--accent'].map((k) => css.getPropertyValue(k).trim());
  for (const b of $('accents').children) b.style.setProperty('--c', isHex(b.dataset.id) ? fitAccent(b.dataset.id, panel).accent : own);
  $('accentCustom').value = isHex(S.accent) ? S.accent : own;
  if (isHex(S.accent)) {
    const { accent, on } = fitAccent(S.accent, panel);
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--on-accent', on);
  }
  window.kina?.setScheme(THEMES.find(([id]) => id === root.dataset.theme)[2]);
}

/** Kelompok pilihan yang bisa dipindah dengan tombol panah. */
function choices(box, list, draw, get, set) {
  const paint = () => {
    let any = false;
    for (const b of box.children) {
      const on = b.dataset.id === get();
      any ||= on;
      b.setAttribute('aria-checked', on);
      b.tabIndex = on ? 0 : -1;
    }
    if (!any) box.firstElementChild.tabIndex = 0;
  };
  box.setAttribute('role', 'radiogroup');
  box.replaceChildren(...list.map((item) => {
    const b = document.createElement('button');
    b.dataset.id = item[0];
    b.setAttribute('role', 'radio');
    draw(b, item);
    b.onclick = () => { set(item[0]); paint(); };
    return b;
  }));
  box.onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...box.children];
    const next = all[(all.indexOf(document.activeElement) + step + all.length) % all.length];
    next.click();
    next.focus();
  };
  paint();
  return paint;
}
const line = (tag, text, cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });

export function initUi(S, save) {
  const pick = (key) => (id) => { S[key] = id; save(); applyLook(S); };
  const paintAccents = choices($('accents'), ACCENTS, (b, [, name]) => { b.title = name; b.setAttribute('aria-label', name); }, () => (isHex(S.accent) ? S.accent : 'theme'), pick('accent'));
  $('accentCustom').oninput = (e) => { pick('accent')(e.target.value); paintAccents(); };
  applyLook(S);
  choices($('themes'), THEMES, (b, [id, name]) => {
    b.dataset.theme = id; // ubin memakai warna temanya sendiri
    b.className = 'theme';
    const art = line('span', '', 'art');
    art.append(line('i', ''), line('i', ''), line('i', ''));
    b.append(art, line('span', name));
  }, () => document.documentElement.dataset.theme, pick('theme'));
  choices($('fonts'), FONTS, (b, [id, name, mood]) => {
    b.dataset.font = id;
    b.className = 'font';
    b.append(line('b', name), line('small', mood));
  }, () => document.documentElement.dataset.font, pick('font'));
  choices($('sizes'), SIZES, (b, [, name]) => { b.textContent = name; }, () => document.documentElement.dataset.size, pick('textSize'));

  const tabs = [...document.querySelectorAll('[role=tab]')];
  let current = null;
  /** Letakkan sorotan di belakang tab yang aktif; CSS yang menggesernya. */
  const mark = () => {
    const row = getComputedStyle($('tabs')).flexDirection === 'row'; // HP tegak: tab berjajar
    $('tabMark').style.translate = `${row ? current.offsetLeft : 0}px ${current.offsetTop}px`;
    $('tabMark').style.width = row ? `${current.offsetWidth}px` : '';
    $('tabMark').style.height = `${current.offsetHeight}px`;
  };
  const slide = (pane, from) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const panel = $('panel');
    for (const a of panel.getAnimations({ subtree: true })) if (a.id === 'tab') a.cancel();
    panel.classList.add('sliding');
    const a = pane.animate([{ opacity: 0, transform: `translateY(${from}px)` }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2, .8, .2, 1)', id: 'tab' });
    a.onfinish = () => panel.classList.remove('sliding');
  };
  const show = (name, focus) => {
    const active = tabs.find((t) => t.dataset.tab === name) ?? tabs[0];
    const before = current;
    current = active;
    for (const t of tabs) {
      const on = t === active;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = !on;
    }
    $('panel').scrollTop = 0;
    mark();
    // Isi datang dari arah tab yang dituju: ke bawah masuk dari bawah, ke atas masuk dari atas.
    if (before && before !== active) slide($(active.getAttribute('aria-controls')), tabs.indexOf(active) > tabs.indexOf(before) ? 36 : -36);
    if (focus) active.focus();
    if (S.tab !== active.dataset.tab) { S.tab = active.dataset.tab; save(); }
  };
  for (const t of tabs) t.onclick = () => show(t.dataset.tab);
  $('tabs').onkeydown = (e) => {
    const i = tabs.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    show(tabs[(to + tabs.length) % tabs.length].dataset.tab, true);
  };
  // Muat semua font contoh sekarang, supaya membuka tab Tampilan tidak tersendat di tengah live.
  $('pane-look').hidden = false;
  void $('pane-look').offsetHeight;
  show(S.tab);
  const watch = new ResizeObserver(mark); // ukuran jendela, font, dan ukuran teks
  for (const el of [$('tabs'), ...tabs]) watch.observe(el);
  requestAnimationFrame(() => $('tabMark').classList.add('ready'));

  for (const el of document.querySelectorAll('.range input[type=range]')) el.before(document.createElement('output'));
  return { show };
}

/** Ubin suasana lampu, digambar dari warna lampunya sendiri. */
export function lightTiles(presets, select) {
  const box = $('vlTiles');
  const paint = () => { for (const b of box.children) b.setAttribute('aria-pressed', b.dataset.id === select.value); };
  box.replaceChildren(...Object.entries(presets).map(([id, p]) => {
    const b = document.createElement('button');
    b.dataset.id = id;
    const art = line('span', '', 'art');
    art.style.background = `radial-gradient(circle at 50% 0, ${p.vlBackColor}, transparent 60%), linear-gradient(90deg, ${p.vlLeftColor}, ${p.vlRightColor})`;
    b.append(art, line('span', [...select.options].find((o) => o.value === id).textContent));
    b.onclick = () => { select.value = id; select.dispatchEvent(new Event('change')); };
    return b;
  }));
  return paint;
}
