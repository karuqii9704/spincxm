# spincxm

Roda putar (spin wheel) statis dengan panel admin. Host: GitHub Pages.

- Spin: <https://karuqii9704.github.io/spincxm/>
- Admin: <https://karuqii9704.github.io/spincxm/admin/>

## Cara kerja

- HTML, CSS, JS polos. Tanpa build, tanpa dependensi. Frontend memanggil fungsi Postgres di Supabase lewat `fetch` ke `/rest/v1/rpc/<nama>` (`api.js`).
- Data satu untuk semua perangkat: isi roda, daftar putaran, dan password admin ada di Supabase (project `spincxm`). Semua tabel ada di schema `private` dan tidak bisa dibaca lewat REST. Satu-satunya jalan adalah fungsi di `supabase/schema.sql`.
- Kunci `sb_publishable_...` di `api.js` memang publik. Password admin hanya ada sebagai hash bcrypt di database, tidak ada di repo.
- Halaman spin: klik putar membuka kolom nama (wajib, maks 80 karakter). Lokasi diminta setelah itu: GPS (8 detik), cadangan kota dari IP lewat `ipwho.is` (4 detik), atau tanpa lokasi. Kegagalan lokasi tidak menghalangi putaran. Pemenang dipilih server (`spin`), roda lalu dianimasikan ke pemenang itu. Bila jaringan gagal, roda tidak berputar dan nama tetap ada; putaran tidak diulang otomatis.
- Admin: Dashboard (ringkasan, tabel waktu WIB/nama/hadiah/IP/lokasi, cari, filter, ekspor CSV, hapus) dan Isi Roda (draf lokal, disimpan dengan tombol Simpan; bila server berubah di tempat lain, versi terbaru dimuat).
- Password admin disimpan di `sessionStorage` selama tab terbuka dan dikirim ke fungsi admin. Server membatasi 10 percobaan gagal per IP per 15 menit.
- Logo di tengah roda: `assets/logo.png` (ganti berkasnya untuk mengganti logo; saat ini logo Jetro).
- Kelangkaan: item berlabel sama dihitung satu hadiah. Makin sedikit section-nya, makin banyak hiasan di roda dan makin meriah layar pemenang.
- Sebelum putaran pertama, teks melengkung "Klik untuk memutar" dan "atau tekan ctrl+enter" tampil di atas roda dan roda berputar sangat pelan (mati pada reduced-motion). Pintasan: ketuk roda, tombol Putar, Space, Enter, atau Ctrl+Enter.
- Privasi: nama, waktu, IP, dan lokasi peserta dicatat dan hanya terlihat admin. Dialog nama memberi tahu hal ini. Bila GPS ditolak, IP peserta dikirim ke ipwho.is untuk perkiraan kota.

## Pasang database

Jalankan `supabase/schema.sql` di SQL editor project Supabase, lalu isi hash bcrypt password admin ke `private.admin_secret` (jangan simpan password atau hash di repo).

## Uji

```
node test/wheel.test.js
node test/api.test.js
```

Uji manual tanpa database: `node test/mock-server.js 8791` menyajikan situs dan meniru fungsi RPC (password uji `uji-lokal-123`). Buka `http://127.0.0.1:8791/`, lalu di konsol browser jalankan `localStorage.setItem('spincxm:api','http://127.0.0.1:8791')` dan muat ulang. Alamat server uji hanya dipakai di `localhost` / `127.0.0.1`.
