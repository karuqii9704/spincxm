# spincxm

Roda putar (spin wheel) statis dengan panel admin. Host: GitHub Pages.

- Spin: <https://karuqii9704.github.io/spincxm/>
- Admin: <https://karuqii9704.github.io/spincxm/admin/>

## Cara kerja

- HTML, CSS, JS polos. Tanpa build, tanpa dependensi.
- Data (judul, item, riwayat) disimpan di `localStorage` browser dengan key `spincxm:v1`.
  Admin dan halaman spin harus dibuka di browser dan perangkat yang sama.
- Cadangan dan pindah perangkat: Admin > Cadangan > Unduh JSON, lalu Impor di perangkat lain.
- Logo di tengah roda: `assets/logo.png` (ganti berkasnya untuk mengganti logo; saat ini logo Jetro).
- Kelangkaan: item berlabel sama dihitung satu hadiah. Makin sedikit section-nya, makin banyak hiasan di roda (garis emas, permata, bintang, kilau) dan makin meriah layar pemenang (kilau, konfeti).
- Sebelum putaran pertama, chip "Spin sekarang!" melayang di posisi acak di sekitar roda. Di HP, roda juga bisa diketuk.
- Pemenang dipilih dengan `crypto.getRandomValues`, peluang sama untuk semua item aktif.
- Gerbang admin memeriksa hash SHA-256 di sisi klien. Ini pembatas tampilan, bukan keamanan sungguhan:
  semua file publik dan data ada di browser pengguna.

## Uji

```
node test/wheel.test.js
```

Lokal: sajikan folder ini lewat server statis (mis. `npx serve`) agar `crypto.subtle` tersedia.
