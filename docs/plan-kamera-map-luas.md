# Rencana: kamera dinamis, map Team Up 2×, UI minim

Status: **Fase 1–3 selesai** (2026-12-18), Fase 4 belum. Angka akhir hasil simulasi: lapangan 2×, gawang ×1,75, kecepatan ×1,6 (bukan ×1,5 / ×1,4 usulan awal); lihat `npm run sim`.
Referensi rasa kamera & UI: video ClusterPuck 99 (YouTube `YCnYmeodGQU`, menit ~40). Yang diambil hanya idenya
(kamera grup yang zoom sendiri, arena luas, UI hampir kosong); tampilan tetap gaya MA-BALL.

## Keputusan Haqqi (2026-12-18)

| Pertanyaan | Keputusan |
|---|---|
| Seberapa luas | **2× dari sekarang** |
| Posisi gawang | **Tetap di dinding** seperti sekarang (tidak dipindah ke dalam lapangan) |
| Mode yang diubah | **Team Up dulu**; 1 vs Semua (oktagon) tidak berubah |

Asumsi yang dipakai rencana ini (koreksi kalau salah):
- "2×" = panjang **dan** lebar 2× (luas 4×): 1224×690 → **2448×1380**. Ukurannya dibuat satu konstanta (`TEAM_SCALE`) supaya gampang diubah ke 1,6× dsb. setelah dicoba.
- Ukuran robot dan bola **tetap** (r 17 / 11). Di overview mereka terlihat lebih kecil; kamera yang menebusnya.

## Cara kerjanya sekarang (yang akan berubah)

- `client/src/lib/renderer.ts`: seluruh arena selalu dipaskan ke canvas (`scale = lebar canvas / A.W`); lapangan dilukis sekali ke canvas cadangan (`paintPitch`) seukuran layar. Portrait: Team Up diputar 90°.
- `client/src/components/GameScreen.svelte`: `fit()` menghitung ukuran canvas dari rasio arena, termasuk kolom joystick/turbo di landscape HP. Panel samping (`PowerPanel`, `Scoreboard` rail) mengapit arena.
- `shared/src/game.ts`: logika bot dan kickoff memakai banyak jarak tetap dalam px (formasi `FORMATION` 90–215 px, ambang `lim - 110`, `lim - 230`, `A.HY - 60`, kejar bola `d < 120 / 240`, dll.), ditala untuk lapangan 1080 px.
- Kecepatan: robot Team Up 150 px/s (boost 2,5× = 375), bot 180 px/s, bola kick 7–13,5 px/tick. Menyeberang lapangan sekarang ±7 dtk jalan biasa.

## Fase 1 — Kamera (tanpa mengubah gameplay)

Bisa di-deploy sendiri: ukuran map masih yang lama, jadi rasa kamera bisa dicoba dulu.

**1a. Renderer pakai koordinat dunia + kamera**
- `Renderer` dapat objek kamera `{ x, y, zoom }` (pusat pandangan di koordinat arena, zoom = px layar per unit arena).
  `base()` jadi: skala `zoom × dpr`, geser ke `-(cam.x, cam.y)` + setengah layar; rotasi 90° portrait tetap didukung (diterapkan setelah kamera).
- Canvas **memenuhi area main** (tidak lagi dipaskan ke rasio arena). Bagian luar arena diisi warna meja.
- Lapangan digambar **per frame sebagai vektor, hanya bagian yang terlihat** (garis-garis rumput yang di luar layar dilewati), supaya tajam di semua level zoom. Target ≤ 4 ms/frame di HP menengah; kalau lebih, ganti ke cache ubin (tile) per level zoom.
- Robot/bola/partikel di luar layar tidak digambar (culling).
- Getar layar (shake) tetap di ruang layar.
- 1 vs Semua: kamera mode **statis** = pas seluruh arena (perilaku sama seperti sekarang), jadi satu jalur kode untuk dua mode.

**1b. Modul kamera baru (`client/src/lib/camera.ts`)**
- **Mode grup** (layar utama, penonton, laptop): bingkai = kotak pembungkus semua robot yang main + bola (bola diberi bobot, bingkai ditambah ruang tepi ±robot r + 90 unit). Zoom = yang membuat bingkai muat di layar, dibatasi:
  - zoom terjauh = seluruh arena muat,
  - zoom terdekat = minimal ±700 unit arena terlihat (tidak terlalu dekat).
  Pusat kamera dijepit supaya pandangan tidak keluar arena (kalau pandangan lebih lebar dari arena, pusatkan).
- **Mode ikut pemain** (HP dengan "Show arena"): target = robot sendiri + 30% ke arah bola + sedikit ke arah gerak (look-ahead). Zoom default menampilkan ±900 unit lebar.
- **Penghalusan**: posisi dan zoom bergerak eksponensial ke target (pos τ ≈ 250 ms). Zoom **keluar cepat** (τ ≈ 150 ms, supaya tidak ada pemain hilang dari layar) dan **masuk pelan** (τ ≈ 700 ms). Zona mati: perubahan zoom < 3% diabaikan → tidak "bernapas" terus.
- Kamera mengikuti posisi yang **digambar** (hasil prediksi/interpolasi `session.frame()`), bukan data mentah → tidak bergetar.
- **Momen**: countdown/kickoff = overview seluruh arena; gol = dekati gawang yang kebobolan ±1,2 dtk lalu kembali overview saat reset.
- **Zoom manual**: pengali di atas zoom otomatis (×0,6–×1,6) lewat scroll/`+`/`-` di laptop dan tombol kecil +/− di HP; tombol "Auto" mengembalikan. Disimpan di localStorage (`maball:zoom`).

**1c. Input & layout**
- Joystick tetap relatif layar; kamera tidak memutar dunia, jadi pemetaan arah tidak berubah (rotasi portrait yang lama tetap dipakai).
- `GameScreen.svelte`: `fit()` disederhanakan, canvas = ukuran area main × DPR (HP maks 1,5). Logika kolom samping untuk kamera tidak dibutuhkan lagi (dibereskan di Fase 2).

**Uji Fase 1**: Chrome laptop + emulasi HP (portrait & landscape), frame time p95 ≤ 16,7 ms; skenario 5v5 bot menyebar vs bergerombol (zoom keluar-masuk tidak goyang, tidak ada robot terpotong); gol & kickoff; FFA tetap tampil seperti sekarang.

## Fase 2 — UI minim (Team Up)

- **Layar utama**: skor besar di atas tengah (warna tim, gaya referensi), timer/ronde kecil di bawahnya, nama di atas robot. Pil power-up kecil **hanya** saat power-up diumumkan/aktif.
- Dibuang dari layar main Team Up: `PowerPanel` sidebar & daftar power-up, `Scoreboard` di samping. Daftar pemain & statistik pindah ke menu pause dan layar akhir match (sudah ada).
- Header (`Hud`) saat main: ikon pause/layar penuh/suara saja di pojok, memudar setelah 3 dtk tanpa gerakan mouse/sentuh.
- **HP mode arena**: canvas layar penuh, joystick & turbo jadi overlay transparan di atas arena (bukan kolom), skor kecil di atas.
- HP mode controller (`ControllerPad`): tidak berubah.

**Uji Fase 2**: screenshot laptop 1920×1080 & 1366×768, HP portrait/landscape; tidak ada elemen yang menutupi bola di area main.

## Fase 3 — Map Team Up 2×

**3a. Geometri** (`shared/src/constants.ts`)
- `TEAM_SCALE = 2`; `ARENAS.team` = W 2448, H 1380, HX 1080, HY 652, CUT 252.
- **Ukuran gawang** (perlu dicoba): kalau tetap 218 sementara lapangan 2×, gol jauh lebih susah. Usulan awal ×1,5 → `GOAL_W` 327, `GOAL_DEPTH` tetap 52. Tetap menempel di dinding.

**3b. Jarak di logika bot & kickoff jadi relatif** (`shared/src/game.ts`)
- Pisahkan dua jenis angka:
  - **relatif robot/bola** (jarak dribel 26–30, jarak oper, hindar lawan 80–90, dll.) → **tetap**;
  - **relatif lapangan** (posisi `FORMATION`, kiper `A.HX - 45`, ambang `lim - 95/100/110/230`, jalur `A.HY - 60`, `bAlong > -40`, kejar `d < 120/240`, `rush`, `guard`) → dikali skala lapangan (`A.HX / 540`).
- Dengan lapangan 4× lebih luas, formasi 5v5 perlu dilebarkan (sayap dan gelandang), bukan hanya dikali.

**3c. Kecepatan** (perlu dicoba; satu set konstanta Team Up)
- Jalan biasa di lapangan 2160 px dengan 150 px/s = ±14 dtk menyeberang: terlalu lambat. Usulan awal **×1,4**: robot 210 px/s (boost 525), bot 250 px/s, bola kick/start/power ×1,4 → menyeberang ±10 dtk.
- Batas aman jaringan: klien menganggap gerak > `TELEPORT` (25 px/tick) sebagai teleport. Bola Hyper ×1,4 bisa ±19–28 px/tick → **naikkan `TELEPORT` ke 40** di `session.svelte.ts`.

**3d. Uji gameplay lewat simulasi** (skrip `npm run sim`, bot vs bot, ratusan match)
- Bandingkan dengan lapangan lama: gol per menit, lama rata-rata sampai gol, berapa kali bola macet (anti-stall), bola di dekat gawang vs tengah, cek tidak ada NaN.
- Target: tempo gol mendekati sekarang (±20%); kalau terlalu sepi → besarkan gawang / percepat bola.
- Server: biaya tick tetap kecil (sekarang 0,01 ms/tick); data per patch tidak berubah (jumlah robot sama).

**Uji Fase 3**: simulasi di atas + main manual 2v2 dan 5v5 di laptop; cek power-up (Triple, Big, Ice, Sticky) masih masuk akal di lapangan luas.

## Fase 4 — Polesan

- **Panah di tepi layar** untuk bola (dan robot sendiri di mode grup) yang keluar pandangan.
- **Minimap** kecil hanya di HP mode ikut pemain (di mode grup semua sudah terlihat).
- Penyesuaian rasa kamera dari hasil main bareng (τ, zona mati, zoom terdekat).

## Urutan, commit, deploy

1. Fase 1 → commit, coba di layar utama (bisa deploy; gameplay tidak berubah).
2. Fase 2 → commit, deploy.
3. Fase 3 → commit terpisah per bagian (geometri+bot, kecepatan, alat simulasi), deploy setelah main uji.
4. Fase 4 sesuai masukan.

## Masih perlu diputuskan saat dicoba

- 2× = panjang & lebar (asumsi rencana) atau luas?
- Lebar gawang di map baru (usulan 1,5×).
- Kecepatan robot & bola (usulan ×1,4).
- Layar utama boleh di-zoom manual oleh siapa? (usulan: hanya perangkat itu sendiri, tidak disinkronkan).

## Risiko

- **Pusing/goyang**: diatasi penghalusan, zona mati, zoom keluar cepat/masuk pelan.
- **Performa HP** dengan canvas layar penuh: DPR maks 1,5, culling, lapangan hanya bagian terlihat; ukur sebelum lanjut fase berikutnya.
- **Bot jadi bodoh di lapangan besar**: ditangkap lewat simulasi Fase 3d sebelum deploy.
- **Tes di HP asli** masih terhalang UFW port 1234 di laptop (butuh sudo Haqqi).
