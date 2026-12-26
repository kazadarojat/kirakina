<p align="center"><img src="docs/logo.png" alt="KiraKina" width="128"></p>

# KiraKina: 3D Character Studio

[English](README.md) · [日本語](README.ja.md) · **Bahasa Indonesia** · [简体中文](README.zh-CN.md)

**Hidupkan karaktermu.** Aplikasi Windows untuk menggerakkan karakter 3D secara langsung dengan webcam biasa. Hasilnya bisa dikirim ke kamera virtual atau direkam. Pelacakan berjalan di komputer sendiri; gambar webcam tidak dikirim ke mana pun.

## Pratinjau

<p align="center"><img src="docs/preview.gif" alt="KiraKina" width="420"></p>

**[Coba versi web](https://kazadarojat.github.io/kirakina/)** (Edge atau Chrome, gambar kamera diproses di perangkat Anda; tanpa kamera virtual).

![KiraKina](docs/screenshot.png)

*Mira, karakter dari VRoid Studio. Gerakan pada gambar ini adalah simulasi, bukan rekaman dari webcam.*

## Fitur

- **Wajah:** arah kepala, lirikan, kedipan kiri dan kanan terpisah, bentuk mulut, senyum, dan alis
- **Tangan:** tiga sendi per jari di kedua tangan, ditambah putaran pergelangan
- **Seluruh tubuh:** pinggul, punggung, lengan, kaki, dan telapak, termasuk berputar 360°
- **Gerak alami:** peredam getaran, napas otomatis, dan pencegah tangan menembus badan
- **Rambut bereaksi pada sentuhan:** tangan dan jari menyibak rambut, pada karakter yang rambutnya bertulang. Rok, jubah, dan pita juga ikut berayun
- **Latar dan adegan:** pakai gambar, video berulang, webcam, atau kamera virtual sebagai latar. Simpan karakter, latar, lampu, dan bidikan sebagai adegan, lalu berganti dengan satu klik
- **Praktis saat live:** pintasan global yang bekerja walau aplikasi lain di depan, dan pose santai saat Anda meninggalkan kamera
- **Tampilan aplikasi:** 6 tema, 16 font, warna aksen bebas, dan 3 ukuran teks
- **Gerakan dan properti:** mainkan lambaian, tarian, atau berkas gerakan VRMA, FBX, dan GLB sendiri. Pasang mikrofon, topi, kacamata, atau benda 3D lain
- **Kalibrasi terpandu dan isyarat tangan:** kepekaan disesuaikan dengan wajah Anda langkah demi langkah. Tanda V atau jempol bisa memicu ekspresi, gerakan, atau adegan
- **Empat bahasa antarmuka:** Indonesia, Inggris, Jepang, dan China sederhana
- **Mode Swap:** avatar menggantikan tubuh Anda di gambar kamera, di atas latar asli ruangan. Privasi ketat hanya menampilkan latar yang diambil saat bingkai kosong, cahaya avatar mengikuti kamera, dan geseran kecil kamera ikut diikuti
- **Lampu virtual:** tiga lampu berwarna dengan 8 suasana, misalnya neon, konser, dan badai petir. Bisa juga mengikuti suara atau warna layar
- **Keluaran:** kamera virtual, rekaman video, foto, serta latar hijau atau transparan

## Berkas yang didukung

| Berkas | Dukungan |
| --- | --- |
| `.vrm` | Penuh untuk 0.x dan 1.0, termasuk ekspresi serta fisika rambut dan baju |
| `.fbx` `.glb` `.gltf` | Perlu punya tulang. Tulang dicocokkan dari namanya dan bisa dibetulkan di aplikasi. Ekspresi butuh blendshape |
| `.zip` | Karakter dan teksturnya dicari di dalam arsip |
| `.vroid` | Perlu diekspor sekali ke VRM dari VRoid Studio |

## Cara memasang

1. Unduh ZIP dari [Releases](https://github.com/kazadarojat/kirakina/releases/latest).
2. Klik kanan, pilih **Extract All**.
3. Buka `KiraKina.exe`.

Perlu Windows 10 atau 11 64-bit dan webcam. Aplikasi belum ditandatangani secara digital, jadi Windows SmartScreen mungkin menampilkan peringatan.

## Cara memakai

1. **Buka karakter**, atau seret berkasnya ke jendela.
2. **Nyalakan kamera**, lihat lurus ke layar, lalu klik **Kalibrasi**.
3. **Mulai kamera virtual**, lalu pilih **OBS Virtual Camera** di Zoom, Discord, OBS, dan aplikasi lain.
4. **Rekam** menyimpan ke `Videos\KiraKina`, **Foto** ke `Pictures\KiraKina`.

Kamera virtual membutuhkan [OBS Studio](https://obsproject.com) yang sudah terpasang, tetapi OBS tidak perlu dibuka.

Untuk melacak seluruh tubuh, berdirilah sekitar 2 sampai 3 meter dari webcam dengan kepala dan kaki terlihat serta cahaya dari depan.

Penjelasan lebih rinci dan cara mengatasi masalah ada di [panduan lengkap](docs/panduan.md).

## Membangun dari kode sumber

Perlu [Node.js](https://nodejs.org) 22 atau lebih baru.

```powershell
npm install      # pasang pustaka
npm start        # jalankan
npm test         # uji
npm run package  # buat KiraKina.exe
```

## Lisensi

KiraKina dirilis dengan [Lisensi MIT](LICENSE).

Komponen pihak ketiga tetap memakai lisensinya masing-masing: [MediaPipe](https://github.com/google-ai-edge/mediapipe) dan model di `public/models` (Apache 2.0), [three.js](https://github.com/mrdoob/three.js), [three-vrm](https://github.com/pixiv/three-vrm), [Electron](https://github.com/electron/electron), dan [koffi](https://koffi.dev) (MIT).

Karakter 3D tidak disertakan. Karakter pada gambar pratinjau tidak termasuk dalam Lisensi MIT dan tidak boleh dipakai ulang.
