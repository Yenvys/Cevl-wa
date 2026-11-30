import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

export default {
  cmd: ["krakenfiles", "kraken", "krakendl"],
  category: "downloader",
  desc: "Mengunduh file dokumen / berkas dari Krakenfiles",
  exec: async (m, { sock, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.description || m.quoted.msg?.caption || m.quoted.msg?.text || ""
      : "";
    const rawInput = (text || quotedText || "").trim();
    const urlMatch = rawInput.match(/https?:\/\/(?:www\.)?krakenfiles\.com\/[^\s]+/i) || rawInput.match(/https?:\/\/[^\s]+/i);
    const targetUrl = urlMatch ? urlMatch[0] : rawInput;

    if (!targetUrl || !targetUrl.includes("krakenfiles.com")) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://krakenfiles.com/view/xxxx/file.html",
          "Kirim atau reply tautan Krakenfiles yang ingin diunduh.",
          "Krakenfiles Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const apiUrl = getKyzzzUrl("/api/download/krakenfiles", { url: targetUrl.trim() });
      const { data } = await axios.get(apiUrl, { timeout: 25000 });

      if (!data.status) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(data.error || "Terjadi kesalahan saat memproses URL Krakenfiles."));
      }

      const directUrl =
        data.directUrl || data.url || data.downloadUrl || data.result?.directUrl || data.result?.url || data.result?.downloadUrl;
      const fileName = data.fileName || data.title || data.result?.fileName || data.result?.title || "kraken_file";
      const fileSize = data.fileSize || data.size || data.result?.fileSize || data.result?.size || "-";
      const mimeType = data.mimeType || data.result?.mimeType || "application/octet-stream";

      if (!directUrl) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mendapatkan link download dari Krakenfiles."));
      }

      const caption =
        `📁 *KRAKENFILES DOWNLOADER*\n\n` +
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
      console.error("[KRAKENFILES ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh berkas Krakenfiles: ${e.message}`));
    }
  },
};
