import axios from "axios";
import crypto from "node:crypto";
import { exec } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import yts from "yt-search";
import { res } from "../../src/response.js";
import { sendButton } from "../../src/button.js";
import { OmDownloader } from "../../src/omdown.js";
import ytMusic from "../../src/scrape/ytmusic.js";
import { ytDlpDownload, ytDlpInfo, ytDlpSearch } from "../../src/scrape/ytdlp.js";

const omDownloader = new OmDownloader();
const ffmpegPath = ffmpegInstaller.path || "ffmpeg";

const YT_HEADERS = {
  "content-type": "application/json",
  "x-youtube-client-name": "1",
  "x-youtube-client-version": "2.20260521.00.00",
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/148.0.0.0 Safari/537.36",
};

const YT_URL_REGEX = /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i;
const SESSION_TIMEOUT_MS = 3 * 60 * 1000; // Batas waktu sesi 3 menit

async function downloadToFile(url, dest, cookies) {
  const writer = fs.createWriteStream(dest);
  const headers = cookies
    ? {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Referer: "https://www.omdown.site/id",
        Cookie: cookies,
      }
    : { "User-Agent": "Mozilla/5.0" };

  const response = await axios.get(url, { responseType: "stream", headers, maxRedirects: 5, timeout: 45000 });
  response.data.pipe(writer);
  return new Promise((resolve, reject) => {
    writer.on("finish", resolve);
    writer.on("error", reject);
  });
}

async function searchYoutube(query) {
  try {
    const { data } = await axios.post(
      "https://www.youtube.com/youtubei/v1/search?prettyPrint=false",
      { context: { client: { hl: "en", gl: "ID", clientName: "WEB", clientVersion: "2.20260521.00.00", platform: "DESKTOP" } }, query },
      { headers: YT_HEADERS, timeout: 15000 }
    );

    const contents = data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const results = contents.flatMap((s) => s.itemSectionRenderer?.contents || [])
      .map((item) => item.videoRenderer)
      .filter(Boolean)
      .map((v) => ({
        videoId: v.videoId,
        title: v.title?.runs?.map((x) => x.text)?.join("") || null,
        channel: v.ownerText?.runs?.[0]?.text || null,
        duration: v.lengthText?.simpleText || null,
        url: `https://youtube.com/watch?v=${v.videoId}`,
      }));

    if (results.length) return results;
  } catch {}

  try {
    const fallbackSearch = await yts(query);
    const items = (fallbackSearch.videos || []).map((v) => ({
      videoId: v.videoId,
      title: v.title,
      channel: v.author?.name || "YouTube",
      duration: v.timestamp || "0:00",
      url: v.url,
    }));
    if (items.length) return items;
  } catch (ytsErr) {
    console.warn("[YT_SEARCH] yt-search backup error:", ytsErr.message);
  }

  return await ytDlpSearch(query, 5);
}

async function fetchVideoDetail(videoId, cleanUrl) {
  try {
    const detail = await yts({ videoId });
    if (detail?.title) {
      return {
        title: detail.title,
        channel: detail.author?.name || "YouTube Channel",
        duration: detail.timestamp || "0:00",
        views: detail.views ? Number(detail.views).toLocaleString("id-ID") : "-",
        thumbnail: detail.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };
    }
  } catch (err) {
    console.warn("[YT_INFO] yt-search failed, trying yt-dlp backup:", err.message);
  }

  const info = await ytDlpInfo(cleanUrl);
  return {
    title: info.title || "YouTube Video",
    channel: info.channel || "YouTube Channel",
    duration: info.duration || "0:00",
    views: info.views ? Number(info.views).toLocaleString("id-ID") : "-",
    thumbnail: info.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

async function fetchDownloadUrl(youtubeUrl, targetType = "mp3") {
  // Engine 1: OmDownloader
  try {
    const omRes = await omDownloader.resolve(youtubeUrl);
    const kind = targetType === "mp3" ? "audio" : "video";
    const fmt = omRes.formats?.find((f) => f.kind === kind && f.dl);
    if (fmt?.dl) {
      return {
        type: kind,
        title: omRes.title || "YouTube Media",
        fileUrl: fmt.dl,
        cookies: omRes.sessionCookies,
      };
    }
  } catch (err) {
    console.warn("[YT] OmDownloader fallback error:", err.message);
  }

  // Backup 3 (Audio MP3): YouTube Music Innertube
  if (targetType === "mp3") {
    try {
      const ytm = await ytMusic.download(youtubeUrl, { format: "m4a" });
      if (ytm?.downloadUrl) {
        return {
          type: "audio",
          title: ytm.title || "YouTube Audio",
          fileUrl: ytm.downloadUrl,
        };
      }
    } catch (err) {
      console.warn("[YT] YouTube Music backup error:", err.message);
    }
  }

  throw new Error("Gagal mengambil media YouTube dari server.");
}

async function sendResolvedYoutubeMedia(sock, m, videoUrl, targetType = "mp3") {
  const isAudio = targetType === "mp3";

  // Engine 1: yt-dlp (utama)
  try {
    const dl = await ytDlpDownload(videoUrl, targetType);
    try {
      const payload = isAudio
        ? {
            audio: fs.readFileSync(dl.filePath),
            mimetype: "audio/mpeg",
            ptt: false,
            fileName: `${dl.title || "YouTube_Audio"}.mp3`,
          }
        : {
            video: fs.readFileSync(dl.filePath),
            caption: `🎬 *${dl.title || "YouTube Video"}*`,
            mimetype: "video/mp4",
          };
      await sock.sendMessage(m.from, payload, { quoted: m });
      return dl.title || "YouTube Media";
    } finally {
      dl.cleanup();
    }
  } catch (ytdlpErr) {
    console.warn("[YT] yt-dlp failed, switching to OmDownloader/yt-search backup:", ytdlpErr.message);
  }

  // Backup 1 & 2: OmDownloader / YouTube Music
  const fileData = await fetchDownloadUrl(videoUrl, targetType);

  if (isAudio) {
    const randomId = crypto.randomBytes(4).toString("hex");
    const rawFile = path.join(tmpdir(), `yt_raw_${randomId}.mp3`);
    const readyFile = path.join(tmpdir(), `yt_ready_${randomId}.mp3`);

    await downloadToFile(fileData.fileUrl, rawFile, fileData.cookies);

    await new Promise((resolve) => {
      exec(`"${ffmpegPath}" -i "${rawFile}" -b:a 128k -map a "${readyFile}" -y`, async (err) => {
        const sendPath = err || !fs.existsSync(readyFile) ? rawFile : readyFile;
        try {
          await sock.sendMessage(
            m.from,
            {
              audio: fs.readFileSync(sendPath),
              mimetype: "audio/mpeg",
              ptt: false,
              fileName: `${fileData.title || "YouTube_Audio"}.mp3`,
            },
            { quoted: m }
          );
        } finally {
          if (fs.existsSync(rawFile)) fs.unlinkSync(rawFile);
          if (fs.existsSync(readyFile)) fs.unlinkSync(readyFile);
          resolve();
        }
      });
    });
    return fileData.title || "YouTube Audio";
  }

  if (fileData.cookies) {
    const randomId = crypto.randomBytes(4).toString("hex");
    const videoFile = path.join(tmpdir(), `yt_vid_${randomId}.mp4`);
    await downloadToFile(fileData.fileUrl, videoFile, fileData.cookies);
    try {
      await sock.sendMessage(
        m.from,
        { video: fs.readFileSync(videoFile), caption: `🎬 *${fileData.title}*`, mimetype: "video/mp4" },
        { quoted: m }
      );
    } finally {
      if (fs.existsSync(videoFile)) fs.unlinkSync(videoFile);
    }
  } else {
    await sock.sendMessage(
      m.from,
      { video: { url: fileData.fileUrl }, caption: `🎬 *${fileData.title}*`, mimetype: "video/mp4" },
      { quoted: m }
    );
  }
  return fileData.title || "YouTube Video";
}

export async function downloadAndSendYoutubeMp4(sock, m, videoUrl) {
  await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
  try {
    await sendResolvedYoutubeMedia(sock, m, videoUrl, "mp4");
    await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    return true;
  } catch (err) {
    console.error("[YT_AUTODL_ERR]", err);
    await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
    return false;
  }
}

async function handleDownload(sock, m, videoUrl, targetType = "mp3", previewKey = null) {
  await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

  const isAudio = targetType === "mp3";
  let statusKey = null;

  // Edit pesan preview jika tersedia, agar tidak menambah pesan baru yang harus didelete
  if (previewKey) {
    try {
      await sock.sendMessage(m.from, {
        text: `_Sedang mengunduh ${isAudio ? "Audio (MP3)" : "Video (MP4)"} dari YouTube..._`,
        edit: previewKey,
      });
      statusKey = previewKey;
    } catch {
      statusKey = null;
    }
  }

  // Jika tidak ada previewKey atau gagal diedit, kirim pesan status baru yang nantinya akan DIEDIT (bukan didelete)
  if (!statusKey) {
    statusKey = await sock.sendMessage(
      m.from,
      { text: `_Sedang mengunduh ${isAudio ? "Audio (MP3)" : "Video (MP4)"} dari YouTube..._` },
      { quoted: m }
    );
  }

  try {
    const title = await sendResolvedYoutubeMedia(sock, m, videoUrl, targetType);

    await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });

    // Edit teks status menjadi selesai (tanpa mengirim pesan baru atau delete message)
    if (statusKey) {
      await sock.sendMessage(m.from, {
        text: `_✅ Selesai mengunduh ${isAudio ? "Audio (MP3)" : "Video (MP4)"}: *${title}*_`,
        edit: statusKey.key || statusKey,
      }).catch(() => {});
    }
  } catch (err) {
    console.error("[YT_DOWNLOAD_ERR]", err);
    await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
    if (statusKey) {
      await sock.sendMessage(m.from, {
        text: res.error(`Download Gagal: ${err.message || err}`),
        edit: statusKey.key || statusKey,
      }).catch(() => {});
    }
  }
}

export default {
  cmd: ["ytdl", "ytsearch", "yt"],
  category: "downloader",
  desc: "Download video atau audio YouTube (via link dengan tombol / search)",
  exec: async (m, { sock, query, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.description || m.quoted.msg?.caption || m.quoted.msg?.text || ""
      : "";
    const rawInput = (query || text || quotedText || "").trim();

    if (!rawInput) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          [
            "https://youtu.be/kJQP7kiw5Fk (Download via Link)",
            "Vivarium (Cari & pilih nomor)",
          ],
          "Dapat digunakan dengan 2 cara:\n1. Masukkan / balas link YouTube untuk memilih format MP3/MP4.\n2. Ketik judul video untuk mencari daftar lagu/video.",
          "YouTube Downloader (Search & Direct Link)"
        )
      );
    }

    // ==========================================
    // CARA 2: LINK YOUTUBE
    // ==========================================
    const linkMatch = rawInput.match(YT_URL_REGEX);
    if (linkMatch) {
      const videoId = linkMatch[1];
      const cleanUrl = `https://www.youtube.com/watch?v=${videoId}`;

      // Cek apakah user langsung menentukan format di parameter (misal: .ytdl <link> -mp3 / -mp4)
      const isDirectMp3 = /-mp3|mp3|audio/i.test(rawInput.replace(linkMatch[0], ""));
      const isDirectMp4 = /-mp4|mp4|video/i.test(rawInput.replace(linkMatch[0], ""));

      if (isDirectMp3 || isDirectMp4) {
        const linkSession = sock.ytdlLinkSession?.[m.sender];
        let previewKey = null;

        if (linkSession) {
          // Validasi batas waktu 3 menit
          if (Date.now() > linkSession.expired) {
            delete sock.ytdlLinkSession[m.sender];
            return m.reply(res.warn("Sesi unduhan telah kedaluwarsa (batas waktu 3 menit). Silakan kirim tautan YouTube kembali."));
          }
          // Validasi sesi 1x pakai
          if (linkSession.isUsed) {
            delete sock.ytdlLinkSession[m.sender];
            return m.reply(res.warn("Sesi unduhan ini sudah tidak valid karena telah digunakan sebelumnya. Silakan kirim tautan baru."));
          }

          linkSession.isUsed = true;
          previewKey = linkSession.previewKey;
          delete sock.ytdlLinkSession[m.sender]; // Langsung hapus sesi setelah 1x digunakan
        }

        const targetFormat = isDirectMp3 ? "mp3" : "mp4";
        return await handleDownload(sock, m, cleanUrl, targetFormat, previewKey);
      }

      // Tampilkan Preview & 1 Tombol Menu Single Select MP3 / MP4
      await sock.sendMessage(m.from, { react: { text: "🔍", key: m.key } });

      try {
        const { title, channel, duration, views, thumbnail } = await fetchVideoDetail(videoId, cleanUrl);

        const bodyText =
          `> *Judul:* ${title}\n` +
          `> *Channel:* ${channel}\n` +
          `> *Durasi:* ${duration}\n` +
          `> *Penonton:* ${views}\n` +
          `> *Tautan:* ${cleanUrl}\n\n` +
          `_Silakan pilih format unduhan melalui tombol di bawah:_`;

        const listButtons = [
          {
            name: "single_select",
            displayText: "Pilih Format Unduhan",
            sections: [
              {
                title: "Format Media",
                rows: [
                  {
                    header: "Audio",
                    title: "Download Audio (MP3)",
                    description: "Kualitas audio jernih 128 kbps",
                    id: `${m.prefix}ytdl ${cleanUrl} -mp3`,
                  },
                  {
                    header: "Video",
                    title: "Download Video (MP4)",
                    description: "Kualitas video jernih hingga 720p/1080p",
                    id: `${m.prefix}ytdl ${cleanUrl} -mp4`,
                  },
                ],
              },
            ],
          },
        ];

        const msgId = await sendButton(
          sock,
          m.from,
          "*YOUTUBE DOWNLOADER*",
          bodyText,
          "Ketik 'mp3' atau 'mp4' untuk download langsung",
          listButtons,
          {
            media: { image: { url: thumbnail } },
            quoted: m,
          }
        );

        // Simpan sesi link 1x pakai dengan batas waktu 3 menit
        if (!sock.ytdlLinkSession) sock.ytdlLinkSession = {};
        sock.ytdlLinkSession[m.sender] = {
          url: cleanUrl,
          title,
          previewKey: msgId ? { id: msgId, remoteJid: m.from, fromMe: true } : null,
          expired: Date.now() + SESSION_TIMEOUT_MS,
          isUsed: false,
        };

        return await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      } catch (metaErr) {
        console.error("[YT_PREVIEW_ERR]", metaErr);
        // Fallback jika preview metadata gagal, langsung download
        return await handleDownload(sock, m, cleanUrl, "mp3");
      }
    }

    // ==========================================
    // CARA 1: SEARCH YOUTUBE
    // ==========================================
    const start = Date.now();
    await sock.sendMessage(m.from, { react: { text: "🔍", key: m.key } });

    try {
      const results = await searchYoutube(rawInput);
      const tracks = results.slice(0, 5);
      if (!tracks.length) return m.reply(res.empty(`Video "${rawInput}" tidak ditemukan.`));

      const speed = ((Date.now() - start) / 1000).toFixed(2);
      let txt = `*YOUTUBE SEARCH*\n> _Pencarian: "${rawInput}"_\n> Kecepatan: ${speed}s | Total: ${tracks.length}\n\n`;
      tracks.forEach((t, i) => {
        txt += `*${i + 1}. ${t.title} (${t.duration || "Live"})*\n> 👤 *Channel:* ${t.channel}\n`;
      });
      txt += `\n_📌 *Cara Download:*_\n> Balas *[nomor] -mp3* untuk format *MP3*\n> Balas *[nomor] -mp4* untuk format *MP4*`;

      if (!sock.ytdlSession) sock.ytdlSession = {};
      sock.ytdlSession[m.sender] = { tracks, expired: Date.now() + SESSION_TIMEOUT_MS, isDone: false };

      await sock.sendMessage(m.from, { text: txt }, { quoted: m });
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[YT_SEARCH_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(res.error);
    }
  },

  async after(m, { sock }) {
    const input = (m.text || m.body || "").toLowerCase().trim();
    if (!input) return;

    // 1. Cek Sesi Link YouTube (.ytdl <link> lalu balas 'mp3' / 'mp4')
    const linkSession = sock.ytdlLinkSession?.[m.sender];
    if (linkSession) {
      // Validasi waktu kedaluwarsa 3 menit
      if (Date.now() > linkSession.expired) {
        delete sock.ytdlLinkSession[m.sender];
        return m.reply(res.warn("Sesi unduhan telah kedaluwarsa (batas waktu 3 menit). Silakan kirim tautan YouTube kembali."));
      }
      // Validasi sesi 1x pakai
      if (linkSession.isUsed) {
        delete sock.ytdlLinkSession[m.sender];
        return m.reply(res.warn("Sesi unduhan ini sudah tidak valid karena telah digunakan sebelumnya. Silakan kirim tautan baru."));
      }

      if (["mp3", "-mp3", "audio", "1"].includes(input)) {
        linkSession.isUsed = true;
        const url = linkSession.url;
        const previewKey = linkSession.previewKey;
        delete sock.ytdlLinkSession[m.sender]; // Sesi langsung hangus setelah dipilih
        return await handleDownload(sock, m, url, "mp3", previewKey);
      } else if (["mp4", "-mp4", "video", "2"].includes(input)) {
        linkSession.isUsed = true;
        const url = linkSession.url;
        const previewKey = linkSession.previewKey;
        delete sock.ytdlLinkSession[m.sender]; // Sesi langsung hangus setelah dipilih
        return await handleDownload(sock, m, url, "mp4", previewKey);
      }
    }

    // 2. Cek Sesi Search YouTube (.ytdl <query> lalu balas '[nomor] -mp3' / '[nomor] -mp4')
    const searchSession = sock.ytdlSession?.[m.sender];
    if (!searchSession || searchSession.isDone) return;

    if (Date.now() > searchSession.expired) {
      delete sock.ytdlSession[m.sender];
      return;
    }

    const args = input.split(" ");
    const index = parseInt(args[0], 10) - 1;
    const downloadType = args.includes("-mp4") || args.includes("mp4") ? "mp4" : "mp3";

    if (!isNaN(index) && index >= 0 && index < searchSession.tracks.length) {
      const targetTrack = searchSession.tracks[index];
      searchSession.isDone = true;
      delete sock.ytdlSession[m.sender]; // 1x pakai, langsung dihapus

      return await handleDownload(sock, m, targetTrack.url, downloadType);
    }
  },
};
