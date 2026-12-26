# Tactical Arena: Bot Ops (BuddyBud Edition)

Fork dan optimasi produksi dari game FPS 3D offline [almaynabilsutrisna/GameAIStudio](https://github.com/almaynabilsutrisna/GameAIStudio) karya **Nabil** untuk **Prompt Battle GSA BuddyBud**.

- URL target: https://arena.hallojanu.me
- Hub BuddyBud: https://buddybud.hallojanu.me
- Arsitektur: Vite + React + TypeScript + Three.js statis (tanpa database, tanpa multiplayer, tanpa Gemini API runtime)

## Pengembangan Lokal

Wajib menggunakan **pnpm** (`12.15.0`).

```bash
pnpm install
pnpm run dev
pnpm run lint
pnpm test
pnpm run build
```

## Fitur Utama & Peningkatan

- Kontrol sentuh khusus perangkat layar sentuh (virtual joystick dengan zona lari, geser bidik, tembak sambil geser aim, lompat, reload, ADS/Zoom); kontrol desktop keyboard dan mouse tetap sama.
- Sensitivitas bidik tersimpan di `localStorage` dan dapat diatur dari menu awal maupun menu jeda.
- Optimasi performa Three.js untuk HP (pembatasan pixel ratio otomatis, shadow map ringan, cap anisotropy, skip render saat tab tersembunyi).
- PWA (manifest, service worker cache-first aset statis, ikon 192/512/Apple touch icon) serta OG/Twitter meta lengkap dengan `og-image.png`.
- Rekor terbaik `localStorage` dan integrasi opsional ke Hub BuddyBud:
  - `POST https://buddybud.hallojanu.me/api/plays` (`{ game: "arena" }`) saat pertandingan dimulai.
  - `POST https://buddybud.hallojanu.me/api/scores` (`{ game: "arena", name, score }`) saat pengguna mengirim skor di akhir pertandingan.
  - Keduanya gagal diam-diam bila offline atau API tidak terjangkau.
- Tombol Kembali (`https://buddybud.hallojanu.me`), Vote (`https://buddybud.hallojanu.me/?vote=arena`), dan kredit karya Nabil ke repo asli.

## Deployment Docker

```bash
docker compose -p buddybud-arena up -d --build
```

Snippet reverse proxy tersedia di [`stack/caddy.conf`](stack/caddy.conf).

## Kredit

Karya asli oleh **Nabil** ([almaynabilsutrisna/GameAIStudio](https://github.com/almaynabilsutrisna/GameAIStudio)).
