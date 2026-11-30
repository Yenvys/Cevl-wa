import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

export default {
  cmd: ["mp4upload", "mp4u", "mp4uploaddl"],
  category: "downloader",
  desc: "Mengunduh file video dari layanan Mp4Upload",
  exec: async (m, { sock, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.description || m.quoted.msg?.caption || m.quoted.msg?.text || ""
      : "";
    const rawInput = (text || quotedText || "").trim();
    const urlMatch = rawInput.match(/https?:\/\/(?:www\.)?mp4upload\.com\/[^\s]+/i) || rawInput.match(/https?:\/\/[^\s]+/i);
    const targetUrl = urlMatch ? urlMatch[0] : rawInput;

    if (!targetUrl || !targetUrl.includes("mp4upload.com")) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://www.mp4upload.com/xxxx",
          "Kirim atau reply link Mp4Upload yang ingin diunduh.",
          "Mp4Upload Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const apiUrl = getKyzzzUrl("/api/download/mp4upload", { url: targetUrl.trim() });
      const { data } = await axios.get(apiUrl, { timeout: 25000 });

      if (!data.status) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(data.error || "Terjadi kesalahan saat memproses URL Mp4Upload."));
      }

      const directUrl =
        data.directUrl || data.url || data.downloadUrl || data.result?.directUrl || data.result?.url || data.result?.downloadUrl;
      const fileName = data.fileName || data.title || data.result?.fileName || data.result?.title || "video.mp4";
      const fileSize = data.fileSize || data.size || data.result?.fileSize || data.result?.size || "-";
      const mimeType = data.mimeType || data.result?.mimeType || "video/mp4";

      if (!directUrl) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mendapatkan direct link file video Mp4Upload."));
      }

      const caption =
        `🎬 *MP4UPLOAD DOWNLOADER*\n\n` +
        `• 📄 *Nama:* ${fileName}\n` +
        `• 📦 *Ukuran:* ${fileSize}\n\n` +
        `⏳ Mengirim video/berkas...`;

      await m.reply(caption);

      try {
        await sock.sendMessage(
          m.from,
          {
            video: { url: directUrl },
            caption: `🎬 ${fileName}`,
            mimetype: "video/mp4",
          },
          { quoted: m }
        );
      } catch {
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
      console.error("[MP4UPLOAD ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh video Mp4Upload: ${e.message}`));
    }
  },
};
