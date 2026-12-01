# Cevl — WhatsApp Bot

Cevl adalah bot WhatsApp multi-fitur yang ditulis dalam Node.js menggunakan library **Baileys**. Arsitektur *plugin-based* yang dinamis memungkinkan penambahan, penghapusan, dan pengeditan fitur tanpa merestart bot (**Hot Reload**).

## Fitur Utama

| Kategori | Fitur |
|----------|-------|
| **AI** | Google Gemini (`.ai`), DeepSeek, Web/Text Summarizer |
| **Downloader** | YouTube (`ytdl`, `play`), TikTok, Instagram, Threads, Facebook, Twitter/X, MediaFire, Pixeldrain, Krakenfiles, Mp4Upload |
| **Search** | Google News, Google Image, Google Scholar, Google Lens, Wikipedia, Pinterest, Spotify, Apple Music, Sticker.ly, iQIYI, WeTV, LK21, Loklok |
| **Grup** | Autoclose, Antilink, Antiraid, Welcome & Goodbye, Leaderboard, Mute/Warn |
| **Games** | Chess, Math Quiz, Tebak Gambar, Tebak Kata, Tetris, TicTacToe |
| **RPG** | Profil, Wallet & Bank, Market & Inventory, Bursa Kerja, Interview & Kerja |
| **Tools** | Sticker/StickerPack/Crop, Brat/QC/SMeme, HD Img/Vid, RemoveBG, OCR, Transcribe, TTS, Translate, Compress/Convert Media, Speedtest |
| **Owner** | Eval, Exec (Sandbox Read-Only), File Manager (`data/doc`), Broadcast, Mode, Prefix, Whitelist |
| **Sistem** | Plugin hot reload (single & multi-export), Rate limiting, Auto-backup database |

## Persyaratan

- **Node.js** v20+ (direkomendasikan v22 LTS)
- **Git**
- **FFmpeg** (diperlukan untuk fitur media — sticker, audio conversion, dll)

## Cara Instalasi

### 1. Clone & Install

```bash
git clone https://github.com/Yenvys/Cevl-wa.git
cd Cevl-wa
npm install
```

### 2. Konfigurasi Environment

```bash
cp .env.example .env
```

Edit file `.env` dan isi API keys:

```env
GEMINI_API_KEY=your_gemini_api_key    # (Required) Google AI Studio
PAIRING_NUMBER=628xxx                  # Nomor bot
PINTEREST_AUTH_COOKIE=xxx              # (Optional) Pinterest
```

### 3. Jalankan Bot

```bash
# Development (dengan auto-restart)
npm run dev

# Production
npm start
```

Saat pertama kali berjalan, pilih metode login:
1. **Pairing Code** — Masukkan nomor WA, lalu input kode di WhatsApp > Tautkan Perangkat
2. **QR Code** — Scan QR code dari terminal

## Struktur Folder

```
├── main.js              # Entry point
├── plugins/             # Semua command/fitur bot
│   ├── ai/              # AI commands
│   ├── downloader/      # Media downloader
│   ├── general/         # Menu, info, ping
│   ├── group/           # Group management
│   ├── owner/           # Owner-only commands
│   ├── rpg/             # RPG game system
│   ├── search/          # Search & streaming engines
│   ├── tools/           # Utility tools
│   └── class/           # Class-based features
├── src/                 # Core library
│   ├── config.js        # Konfigurasi bot (prefix, mode, owner)
│   ├── handler.js       # Plugin loader & message router
│   ├── client.js        # Baileys socket & reconnect
│   ├── serialize.js     # Message serializer
│   ├── database.js      # SQLite database
│   ├── helper.js        # Media processing & socket wrapper
│   ├── button.js        # Interactive button builder
│   ├── defender.js      # Group protection / anti-raid
│   ├── omdown.js        # Multi-platform media downloader client
│   ├── logger.js        # Colored console logger
│   ├── response.js      # Standardized response messages
│   ├── utils.js         # Utility functions & middleware
│   ├── lib/             # WebP, Sticker.ly, StickerPack, Blacklist helpers
│   ├── rpg/             # RPG core, jobs & database schema
│   └── scrape/          # BackgroundRemover, DeepSeek, YTMusic scrapers
└── data/                # Runtime data (auto-generated)
    ├── session_*/       # WhatsApp session
    ├── db/              # SQLite database + backups
    └── tmp/             # Temporary files
```

## Cara Menambahkan Command Baru

Buat file `.js` baru di `/plugins/` atau sub-direktorinya. Anda bisa mengekspor satu object command maupun array berisi banyak command (`export default [cmd1, cmd2]`). Bot akan otomatis memuat tanpa restart!

```javascript
export default {
    cmd: ['namacommand', 'alias1'],
    category: 'tools',
    desc: 'Deskripsi fitur',
    exec: async (m, { sock, query, command }) => {
        if (!query) {
            return m.reply(`Format salah! Contoh: .${command} <teks>`);
        }
        await m.reply(`Hasil: ${query}`);
    }
};
```

## Keamanan & Stabilitas

- **Sandboxed Exec (`$`)** — Terminal owner dijalankan dalam mode read-only allowlist tanpa shell interpreter, memblokir path sensitif (`.env`, `auth*`, `store.json`)
- **Isolated File Manager (`fm`)** — Akses file dikunci ke direktori `data/doc/`
- **Rate Limiting** — Cooldown 3 detik per user untuk mencegah spam
- **Auto-Backup** — Database otomatis di-backup setiap 24 jam (7 backup terakhir)
- **Memory Cleanup** — Pembersihan otomatis untuk mencegah memory leak
- **Reconnect** — Auto-reconnect dengan exponential backoff (max 10 retry)
- **Integrity Check** — Database dicek saat startup untuk deteksi corruption
- **Temp Cleanup** — File temporary dibersihkan otomatis saat startup

## 📄 License

MIT © [Yenvys](https://github.com/Yenvys)
