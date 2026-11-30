import axios from "axios";
import * as cheerio from "cheerio";
import { res } from "../../src/response.js";

const EXT_MIME_MAP = {
  zip: "application/zip",
  rar: "application/x-rar-compressed",
  "7z": "application/x-7z-compressed",
  tar: "application/x-tar",
  gz: "application/gzip",
  pdf: "application/pdf",
  apk: "application/vnd.android.package-archive",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  txt: "text/plain",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export default {
  cmd: ["mediafire", "mf"],
  category: "downloader",
  desc: "Mengunduh file berkas langsung dari tautan MediaFire",
  exec: async (m, { sock, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.description || m.quoted.msg?.caption || m.quoted.msg?.text || ""
      : "";
    const rawInput = (text || quotedText || "").trim();
    const urlMatch = rawInput.match(/https?:\/\/(?:www\.)?mediafire\.com\/[^\s]+/i) || rawInput.match(/https?:\/\/[^\s]+/i);
    const targetUrl = urlMatch ? urlMatch[0] : rawInput;

    if (!targetUrl || !targetUrl.includes("mediafire.com")) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://www.mediafire.com/file/xxxx/file.zip/file",
          "Kirim atau reply link MediaFire yang ingin diunduh.",
          "MediaFire File Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const response = await axios.get(targetUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        },
        timeout: 25000,
      });

      const $ = cheerio.load(response.data);
      const downloadLink =
        $("#downloadButton").attr("href") ||
        $("a#download_link").attr("href") ||
        $("a.inputpops").attr("href") ||
        $('a[aria-label="Download file"]').attr("href");

      if (!downloadLink) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mengekstrak tombol unduh dari link MediaFire tersebut."));
      }

      const fileName =
        $(".dl-btn-label").attr("title") ||
        $("div.filename").text().trim() ||
        $(".dl-info .filename").text().trim() ||
        "mediafire_file";

      const sizeMatch =
        $("#downloadButton").text().match(/\((.*?)\)/) ||
        $(".dl-info .filesize span").text().trim() ||
        "";
      const fileSize = Array.isArray(sizeMatch) ? sizeMatch[1] : sizeMatch || "-";

      const extMatch = fileName.match(/\.([a-zA-Z0-9]+)$/);
      const ext = extMatch ? extMatch[1].toLowerCase() : "";
      const mimetype = EXT_MIME_MAP[ext] || "application/octet-stream";

      const caption =
        `📁 *MEDIAFIRE DOWNLOADER*\n\n` +
        `• 📄 *Nama:* ${fileName}\n` +
        `• 📦 *Ukuran:* ${fileSize}\n\n` +
        `⏳ Mengirim berkas...`;

      await m.reply(caption);

      await sock.sendMessage(
        m.from,
        {
          document: { url: downloadLink },
          fileName,
          mimetype,
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[MEDIAFIRE ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh berkas MediaFire: ${e.message}`));
    }
  },
};
