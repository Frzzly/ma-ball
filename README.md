# MA-BALL

Sepak bola robot RC di arena oktagon. Multiplayer realtime lintas device, satu pertandingan per server.

## Arena online
Pilih **Host Game** saat arena kosong. Pemain lain memilih **Join Game** di alamat yang sama.
Hanya host yang dapat memulai pertandingan. Jika host keluar, pemain aktif yang paling awal masuk mengambil alih.
Jika pemain manusia terakhir keluar atau terputus, pertandingan langsung berhenti, termasuk saat ada penonton.
Latihan offline berjalan terpisah.

## Mode
- **1 vs Semua**: 4 pemain, masing-masing menjaga 1 gawang (5 nyawa). Gawang tim yang tersingkir berubah jadi bumper.
- **Team Up**: Biru vs Merah, hingga 5 vs 5. Tiap tim menjaga 2 gawang dengan nyawa bersama (6).
- Ronde 3 menit, 3 ronde per pertandingan. Kalau waktu habis dan nyawa seri, lanjut sudden death (maks 90 detik).
- Kursi kosong diisi bot. Yang masuk saat pertandingan berjalan otomatis menonton. Selama masih ada pemain aktif, pemain yang terputus digantikan bot dan bisa masuk lagi dalam 30 detik.
- Power-up muncul tiap 5 detik dan aktif 10 detik, diumumkan 3 detik sebelumnya. Jenis: Triple, Hyper, Ghost, Big, Sticky (bola nempel, rebut dengan menyentuh bola, tap turbo = oper, tahan = tembakan keras), Phase Shift (robot saling tembus), Mirror Controls, Ice Rink. Semua power-up berlaku untuk semua pemain.
- **Bola: Classic / Sticky** (pilihan di lobby, untuk kedua mode). Sticky: bola selalu nempel ke yang menyentuh, rebut dengan menyentuh bola; tap turbo = oper, tahan turbo = tembakan yang makin kencang (bar di atas robot, pelan → maks 960 px/s dalam 1 detik) (selama bawa bola turbo tidak menambah kecepatan); power-up lain tetap bergiliran.
- Robot punya momentum ringan: kecepatan penuh dalam ~0,1 detik, belok/putar balik hampir instan, dan kalau terus lurus kecepatannya naik sampai +50 px/s. Robot saling mendorong (tidak tembus), kecuali saat Phase Shift.
- Latihan offline (vs bot) jalan langsung di browser tanpa server.

## Struktur
```
shared/   logika game (fisika, AI bot, aturan): dipakai server dan client
server/   Colyseus room "match" (authoritative, 60 tick/s, patch 30/s) + static file server
client/   Vite + Svelte 5 + Tailwind v4, render Canvas 2D
```

## Development
```bash
npm install
npm run dev:server   # :1234
npm run dev:client   # :5173 (client connects to :1234)
npm run check
```

## Deploy (server ini)
```bash
docker compose up -d --build   # container "ma-ball", port 1234
```
