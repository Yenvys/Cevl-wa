# Cevl — WhatsApp Bot

Cevl adalah bot WhatsApp multi-fitur berbasis Node.js (ESM) menggunakan **Baileys** dan **SQLite** (`better-sqlite3`). Arsitektur *plugin-based* mendukung hot-reload plugin tanpa restart penuh.

## Fitur Utama

| Kategori | Fitur |
|----------|-------|
| **AI** | Google Gemini (`.gemini`), DeepSeek (`.deepseek`), Claude AI (`.claude`), Web/Text Summarizer (`.summarize`) |
| **Downloader** | YouTube (`ytdl` & `play` dengan `yt-dlp` + `yt-search` + fallback), Auto-Downloader (`autodl`), TikTok, Instagram, Threads, Facebook, Twitter/X, MediaFire, Pixeldrain, Krakenfiles, Mp4Upload |
| **Search** | Google News, Google Image, Google Scholar, Google Lens, Wikipedia, Pinterest, Spotify, Apple Music, Sticker.ly, iQIYI, WeTV, LK21, Loklok |
| **Grup** | Autoclose, Antilink, Antiraid, Welcome & Goodbye, Leaderboard, Mute/Unmute |
| **Games** | Chess, Math Quiz, Tebak Gambar, Tebak Kata, Tetris, TicTacToe |
| **RPG** | Profil, Wallet & Bank, Market & Inventory, Bursa Kerja, Interview & Kerja |
| **Tools** | Reminder (`remind`), Catatan/Vault (`note`), Sticker/StickerPack/Crop, Brat/QC/SMeme, HD Img/Vid, RemoveBG, OCR, Transcribe, TTS, Translate, Compress/Convert Media, Speedtest |
| **Owner** | AI Coding Agent (`ai`/`devai`), Git Manager (`git`), Eval, Exec (Sandbox Read-Only), File Manager (`data/storage/doc`), Broadcast, Mode, Prefix, Whitelist |
| **Sistem** | Plugin hot reload, Rate limiting, Auto-backup database harian, `npm run check` verification |

## Persyaratan

- **Node.js** v20+ (direkomendasikan v22 LTS)
- **Git**
- **FFmpeg** (otomatis tersedia via `@ffmpeg-installer/ffmpeg` untuk konversi media & `yt-dlp`)

## Cara Instalasi

### 1. Clone & Install

```bash
git clone https://github.com/Yenvys/Cevl-wa.git
cd Cevl-wa
npm install --omit=dev --no-audit --no-fund
```

### 2. Konfigurasi Environment

```bash
cp .env.example .env
```

Edit `.env` sesuai kebutuhan:

```env
OWNER_NUMBERS=628...
PAIRING_NUMBER=628...
PREFIX=.
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

*(Kredensial opsional seperti token DeepSeek, cookie Claude, dan `GITHUB_TOKEN` juga bisa diatur langsung dari WA lewat command masing-masing atau `.git settoken`.)*

### 3. Jalankan & Verifikasi Bot

```bash
# Cek syntax, import plugin, duplikasi command, & schema DB
npm run check

# Development (auto-restart)
npm run dev

# Production
npm start
```

Saat pertama kali berjalan tanpa sesi, pilih metode login:
1. **Pairing Code** — Masukkan nomor WA, lalu input kode di WhatsApp > Tautkan Perangkat
2. **QR Code** — Scan QR code dari terminal

## Struktur Folder

```
├── main.js              # Entry point
├── plugins/             # Semua command/fitur bot
│   ├── ai/              # Claude, DeepSeek, Gemini, Summarize
│   ├── class/           # Manajemen PR & Alert jadwal
│   ├── downloader/      # YouTube, AutoDL, Sosmed & Filehost
│   ├── general/         # Menu (Cevl Menu), info, ping
│   ├── group/           # Moderasi, automasi & profil grup
│   ├── owner/           # AI Agent, Git manager, Eval/Exec, System
│   ├── rpg/             # Sistem game RPG
│   ├── search/          # Search & streaming engines
│   └── tools/           # Reminder, Note, Sticker, Media & AI tools
├── scripts/             # Skrip verifikasi (ci-check.mjs)
├── src/                 # Core library
│   ├── paths.js         # Pusat path folder data/ & auto-migrasi
│   ├── config.js        # Konfigurasi bot (prefix, mode, owner)
│   ├── handler.js       # Plugin loader, hot-reload & message router
│   ├── client.js        # Baileys socket & reconnect
│   ├── serialize.js     # Message serializer
│   ├── database.js      # SQLite database & auto-backup
│   ├── helper.js        # Media processing & message store
│   ├── button.js        # Interactive button builder
│   ├── defender.js      # Group protection / anti-raid
│   ├── omdown.js        # Multi-platform media downloader client
│   ├── logger.js        # Console logger
│   ├── response.js      # Standardized response templates
│   ├── utils.js         # Utility functions & persona WhatsApp
│   ├── lib/             # WebP, Sticker.ly, StickerPack, Blacklist helpers
│   ├── rpg/             # RPG core & schema SQLite
│   └── scrape/          # Claude, DeepSeek, YTMusic, yt-dlp, RemoveBG scrapers
└── data/                # Runtime data (gitignored, auto-managed via src/paths.js)
    ├── config/          # settings, defense, token & cookie AI/GitHub
    ├── core/            # session_*/ WA, database.db (+ backups), store.json
    ├── storage/         # history/, notes_media/, tugas/, doc/
    └── cache/           # tmp/, bin/ (binary yt-dlp)
```

## Keamanan & Stabilitas

- **Sandboxed AI Agent (`ai` / `devai`)** — Boleh baca struktur bot (`src/`, `main.js`), diblokir dari `.env`/`data/`, dan hanya boleh menulis plugin fitur non-owner (`plugins/<kategori>/<nama>.js`) dengan verifikasi `npm run check` + rollback otomatis jika gagal
- **Sandboxed Exec (`$`)** — Terminal owner mode read-only allowlist tanpa shell interpreter
- **Isolated File Manager (`fm`)** — Akses file dibatasi ke `data/storage/doc/`
- **Rate Limiting** — Cooldown 3 detik per user non-owner
- **Auto-Backup** — Database SQLite otomatis di-backup setiap 24 jam (maks 7 backup terakhir)

## License

MIT © [Yenvys](https://github.com/Yenvys)
