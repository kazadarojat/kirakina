/** Aturan berkas karakter di web: model mana yang ada, tekstur, dan .gltf dengan berkas pendamping. */
export const MODELS = ['vrm', 'glb', 'gltf', 'fbx', 'vroid'];
export const IMAGES = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tga', 'psd', 'dds', 'tif', 'tiff'];
export const WANTED = new Set([...MODELS, ...IMAGES, 'bin', 'ktx2']);
export const extOf = (n) => /\.([^./\\]+)$/.exec(n)?.[1].toLowerCase() ?? '';
export const baseName = (n) => n.split('/').pop();

/** Model di antara sekumpulan berkas, yang paling mungkin dulu. Proyek VRoid hanya bila tidak ada model jadi. */
export function modelsIn(files) {
  let models = [...files].filter(([n]) => MODELS.includes(extOf(n))).map(([member, blob]) => ({ member, size: blob.size }));
  if (models.some((m) => extOf(m.member) !== 'vroid')) models = models.filter((m) => extOf(m.member) !== 'vroid');
  return models.sort((a, b) => MODELS.indexOf(extOf(a.member)) - MODELS.indexOf(extOf(b.member)) || b.size - a.size);
}

/** .gltf menunjuk berkas lain lewat nama; di browser nama itu diganti dengan alamat berkasnya. */
export async function linkGltf(blob, member, files, urlOf) {
  const json = JSON.parse(await blob.text());
  const dir = member.includes('/') ? member.slice(0, member.lastIndexOf('/') + 1) : '';
  const byName = new Map([...files.keys()].map((n) => [baseName(n).toLowerCase(), n]));
  for (const item of [...(json.buffers ?? []), ...(json.images ?? [])]) {
    if (!item.uri || item.uri.startsWith('data:')) continue;
    let uri = item.uri;
    try { uri = decodeURIComponent(uri); } catch { /* sudah apa adanya */ }
    const hit = files.has(dir + uri) ? dir + uri : byName.get(baseName(uri).toLowerCase());
    if (!hit) throw new Error(`Berkas pendamping ${baseName(uri)} tidak ada. Pilih semuanya sekaligus, atau masukkan ke dalam satu .zip`);
    item.uri = urlOf(hit);
  }
  return new Blob([JSON.stringify(json)], { type: 'model/gltf+json' });
}
