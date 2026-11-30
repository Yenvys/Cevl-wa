import axios from "axios";
import * as cheerio from "cheerio";
import { res } from "../../src/response.js";

export default {
  cmd: ["mp4upload", "mp4u", "mp4uploaddl"],
  category: "downloader",
  desc: "Mengunduh file video langsung dari layanan Mp4Upload",
  exec: async (m, { sock, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.description || m.quoted.msg?.caption || m.quoted.msg?.text || ""
      : "";
    const rawInput = (text || quotedText || "").trim();
    const urlMatch = rawInput.match(/https?:\/\/(?:www\.)?mp4upload\.com\/([a-zA-Z0-9]+)/i);

    if (!urlMatch || !urlMatch[1]) {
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

    const targetUrl = urlMatch[0];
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
      const form = $('form[name="F1"]') || $("form");
      const action = form.attr("action") || targetUrl;

      const postData = {};
      form.find("input").each((i, el) => {
        const name = $(el).attr("name");
        const val = $(el).attr("value");
        if (name && val !== undefined) {
          postData[name] = val;
        }
      });

      let directUrl = "";
      if (Object.keys(postData).length > 0) {
        const postRes = await axios.post(action, new URLSearchParams(postData).toString(), {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Content-Type": "application/x-www-form-urlencoded",
            Referer: targetUrl,
          },
          timeout: 20000,
        });

        const $post = cheerio.load(postRes.data);
        directUrl =
          $post('a[href*=".mp4"]').attr("href") ||
          $post("a.btn-download").attr("href") ||
          $post("video source").attr("src") ||
          "";
      }

      // Fallback regex search on direct player src
      if (!directUrl) {
        const srcMatch = pageRes.data.match(/src:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i);
        if (srcMatch) directUrl = srcMatch[1];
      }

      if (!directUrl) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mendapatkan link download langsung dari Mp4Upload."));
      }

      const fileName = postData.fname || "video.mp4";
      const caption =
        `📁 *MP4UPLOAD DOWNLOADER*\n\n` +
        `• 📄 *Nama:* ${fileName}\n` +
        `• 🏷️ *Tipe:* Video MP4\n\n` +
        `⏳ Mengirim video...`;

      await m.reply(caption);

      await sock.sendMessage(
        m.from,
        {
          video: { url: directUrl },
          caption: `🎥 *${fileName}*`,
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[MP4UPLOAD ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh dari Mp4Upload: ${e.message}`));
    }
  },
};
