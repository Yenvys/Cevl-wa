import axios from "axios";
import * as cheerio from "cheerio";
import { res } from "../../src/response.js";

export default {
  cmd: ["krakenfiles", "kraken", "krakendl"],
  category: "downloader",
  desc: "Mengunduh file berkas langsung dari tautan Krakenfiles",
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
      const pageRes = await axios.get(targetUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        },
        timeout: 15000,
      });

      const $ = cheerio.load(pageRes.data);
      const form = $("#dl-form");
      const token = form.find('input[name="token"]').val();
      const action = form.attr("action");
      const fileName = $(".coin-name, .filename, h5").first().text().trim() || "kraken_file";
      const fileSize = $(".size, .file-size").first().text().trim() || "-";

      if (!token || !action) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mengekstrak form unduhan dari link Krakenfiles tersebut."));
      }

      const downloadEndpoint = action.startsWith("http") ? action : `https://krakenfiles.com${action}`;
      const postRes = await axios.post(downloadEndpoint, new URLSearchParams({ token }).toString(), {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-Requested-With": "XMLHttpRequest",
          Referer: targetUrl,
        },
        timeout: 20000,
      });

      const directUrl = postRes.data?.url;
      if (!directUrl) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mendapatkan link download langsung dari Krakenfiles."));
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
          mimetype: "application/octet-stream",
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[KRAKENFILES ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh dari Krakenfiles: ${e.message}`));
    }
  },
};
