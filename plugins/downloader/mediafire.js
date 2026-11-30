import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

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
  desc: "Mengunduh file dokumen / berkas dari tautan MediaFire",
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
      const apiUrl = getKyzzzUrl("/api/download/mediafire", { url: targetUrl });
      const { data } = await axios.get(apiUrl, { timeout: 25000 });

      if (!data.status || !data.result) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mendapatkan link download MediaFire dari server."));
      }

      const { title, size, link, mime: apiMime } = data.result;

      const fileName = title || "mediafire_file";
      const extMatch = fileName.match(/\.([a-zA-Z0-9]+)$/);
      const ext = extMatch ? extMatch[1].toLowerCase() : "";
      const mimetype = apiMime || EXT_MIME_MAP[ext] || "application/zip";

      const caption =
        `📁 *MEDIAFIRE DOWNLOADER*\n\n` +
        `• 📄 *Nama:* ${fileName}\n` +
        `• 📦 *Ukuran:* ${size || "-"}\n\n` +
        `⏳ Mengirim berkas...`;

      await m.reply(caption);

      await sock.sendMessage(
        m.from,
        {
          document: { url: link },
          fileName,
          mimetype,
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[MEDIAFIRE ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Terjadi kesalahan saat mengunduh berkas MediaFire: ${e.message}`));
    }
  },
};
