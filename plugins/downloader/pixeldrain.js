import axios from "axios";
import { res } from "../../src/response.js";

const formatBytes = (bytes) => {
  if (!bytes || bytes === 0) return "0 B";
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${sizes[i]}`;
};

export default {
  cmd: ["pixeldrain", "pxl", "pxldl"],
  category: "downloader",
  desc: "Mengunduh file atau video langsung dari tautan Pixeldrain",
  exec: async (m, { sock, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.description || m.quoted.msg?.caption || m.quoted.msg?.text || ""
      : "";
    const rawInput = (text || quotedText || "").trim();
    const urlMatch = rawInput.match(/https?:\/\/(?:www\.)?pixeldrain\.com\/(?:u|l)\/([a-zA-Z0-9]+)/i);

    if (!urlMatch || !urlMatch[1]) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://pixeldrain.com/u/xxxx",
          "Kirim atau reply tautan Pixeldrain yang ingin diunduh.",
          "Pixeldrain File Downloader"
        )
      );
    }

    const fileId = urlMatch[1];
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const infoUrl = `https://pixeldrain.com/api/file/${fileId}/info`;
      const { data } = await axios.get(infoUrl, { timeout: 15000 });

      if (data.value === "not_found" || data.success === false) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("File Pixeldrain tidak ditemukan atau telah dihapus."));
      }

      const fileName = data.name || `pixeldrain_${fileId}`;
      const fileSize = formatBytes(data.size);
      const mimeType = data.mime_type || "application/octet-stream";
      const directUrl = `https://pixeldrain.com/api/file/${fileId}?download`;

      // Jika file berupa video mp4 dan ukuran wajar (< 60MB), kirim sebagai video
      const isVideo = mimeType.startsWith("video/") || fileName.endsWith(".mp4");
      const caption =
        `📁 *PIXELDRAIN DOWNLOADER*\n\n` +
        `• 📄 *Nama:* ${fileName}\n` +
        `• 📦 *Ukuran:* ${fileSize}\n` +
        `• 🏷️ *Tipe:* ${mimeType}\n\n` +
        `⏳ Mengirim berkas...`;

      await m.reply(caption);

      if (isVideo && (data.size || 0) < 60 * 1024 * 1024) {
        await sock.sendMessage(
          m.from,
          {
            video: { url: directUrl },
            caption: `🎥 *${fileName}* (${fileSize})`,
          },
          { quoted: m }
        );
      } else {
        await sock.sendMessage(
          m.from,
          {
            document: { url: directUrl },
            fileName,
            mimetype: mimeType,
          },
          { quoted: m }
        );
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[PIXELDRAIN ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh berkas Pixeldrain: ${e.message}`));
    }
  },
};
