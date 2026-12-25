'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const { VirtualCamera } = require('./virtual-camera.cjs');

const cam = new VirtualCamera();
// Lepaskan driver saat jendela ditutup atau dimuat ulang.
window.addEventListener('pagehide', () => cam.stop());

contextBridge.exposeInMainWorld('kina', {
  reload: () => ipcRenderer.send('window:reload'),
  // Karakter & berkas
  openModel: () => ipcRenderer.invoke('model:open'),
  registerModel: (p) => ipcRenderer.invoke('model:register', p),
  pathForFile: (file) => webUtils.getPathForFile(file),
  openImage: () => ipcRenderer.invoke('image:open'),
  openVroid: (p) => ipcRenderer.invoke('vroid:open', p),
  onVroidExport: (cb) => ipcRenderer.on('vroid:exported', (_e, m) => cb(m)),

  // Kamera virtual
  vcamInstalled: () => ipcRenderer.invoke('vcam:installed'),
  vcamStart: (w, h, fps) => cam.start(w, h, fps),
  vcamSend: (bytes) => cam.send(bytes),
  vcamStop: () => cam.stop(),

  // Rekaman
  recStart: (ext) => ipcRenderer.invoke('rec:start', ext),
  recChunk: (id, bytes) => ipcRenderer.invoke('rec:chunk', id, bytes),
  recStop: (id) => ipcRenderer.invoke('rec:stop', id),
  saveImage: (bytes) => ipcRenderer.invoke('image:save', bytes),
  reveal: (p) => ipcRenderer.invoke('file:reveal', p),
});
