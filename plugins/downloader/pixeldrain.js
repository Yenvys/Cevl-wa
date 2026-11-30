import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

export default {
  cmd: ["pixeldrain", "pxl", "pxldl"],
  category: "downloader",
  desc: "Mengunduh file atau video dari tautan Pixeldrain",
  exec: async (m, { sock, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.description || m.quoted.msg?.caption || m.quoted.msg?.text || ""
      : "";
    const rawInput = (text || quotedText || "").trim();
    const urlMatch = rawInput.match(/https?:\/\/(?:www\.)?pixeldrain\.com\/[^\s]+/i) || rawInput.match(/https?:\/\/[^\s]+/i);
    const targetUrl = urlMatch ? urlMatch[0] : rawInput;

    if (!targetUrl || !targetUrl.includes("pixeldrain.com")) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://pixeldrain.com/u/xxxx",
          "Kirim atau reply tautan Pixeldrain yang ingin diunduh.",
          "Pixeldrain Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const apiUrl = getKyzzzUrl("/api/download/pixeldrain", { url: targetUrl.trim() });
      const { data } = await axios.get(apiUrl, { timeout: 25000 });

      if (!data.status) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(data.error || "Gagal memproses URL Pixeldrain."));
      }

      const directUrl =
        data.directUrl || data.url || data.downloadUrl || data.result?.directUrl || data.result?.url || data.result?.downloadUrl;
      const fileName = data.fileName || data.title || data.result?.fileName || data.result?.title || "pixeldrain_file";
      const fileSize = data.fileSize || data.size || data.result?.fileSize || data.result?.size || "-";
      const mimeType = data.mimeType || data.result?.mimeType || "application/octet-stream";

      if (!directUrl) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mendapatkan link download langsung Pixeldrain."));
      }

      const caption =
        `📁 *PIXELDRAIN DOWNLOADER*\n\n` +
        `• 📄 *Nama:* ${fileName}\n` +
        `• 📦 *Ukuran:* ${fileSize}\n\n` +
        `⏳ Mengirim berkas...`;

      await m.reply(caption);

      await sock.sendMessage(
        m.from,
        {
          document: { url: directUrl },
          fileName,
          mimetype: mimeType,
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[PIXELDRAIN ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh file Pixeldrain: ${e.message}`));
    }
  },
};
