# KiraKina versi web

Antarmuka, karakter 3D, dan pelacakannya sama dengan aplikasi Windows, tetapi berjalan di browser. Gambar kamera dan berkas karakter tetap di perangkat Anda; situsnya hanya mengirim aplikasinya.

## Mencoba di komputer

```powershell
npm run web
```

Lalu buka http://localhost:8080 di Edge atau Chrome.

## Memasang di internet

`npm run build:web` menghasilkan folder `dist-web` (sekitar 48 MB) yang berisi berkas biasa saja, jadi bisa ditaruh di hosting statis mana pun. Alamatnya harus HTTPS; tanpa itu browser tidak mengizinkan kamera.

Di Android, buka alamatnya dengan Chrome, lalu pilih **Tambahkan ke layar utama** atau **Instal aplikasi**.

## Bedanya dengan aplikasi Windows

- Tidak ada kamera virtual. Untuk siaran, tangkap jendela browser di OBS, atau pakai siaran layar di HP.
- Foto dan rekaman menjadi unduhan.
- Tidak ada pintasan tombol saat jendela tidak aktif.
- `.rar`, `.7z`, dan `.vroid` tidak bisa dibuka. Untuk `.vroid`, ekspor dulu ke VRM dari VRoid Studio.
- `.gltf` atau `.fbx` dengan tekstur terpisah: pilih semua berkasnya sekaligus, atau masukkan ke satu `.zip`.
- Berkas yang pernah dibuka disimpan di browser supaya bisa dibuka lagi. Menghapus data situs ikut menghapusnya.
