import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

export default {
  cmd: ["twitter", "twit", "x", "xdl"],
  category: "downloader",
  desc: "Mengunduh media video atau gambar dari postingan Twitter / X",
  exec: async (m, { sock, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.description || m.quoted.msg?.caption || m.quoted.msg?.text || ""
      : "";
    const rawInput = (text || quotedText || "").trim();
    const urlMatch = rawInput.match(/https?:\/\/(?:www\.)?(?:twitter\.com|x\.com)\/[^\s]+/i) || rawInput.match(/https?:\/\/[^\s]+/i);
    const targetUrl = urlMatch ? urlMatch[0] : rawInput;

    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://x.com/user/status/123456789",
          "Kirim atau reply tautan postingan Twitter/X yang ingin diunduh.",
          "Twitter / X Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const apiUrl = getKyzzzUrl("/api/download/twitter", { url: targetUrl });
      const { data } = await axios.get(apiUrl, { timeout: 25000 });

      if (data && data.status && data.result) {
        const item = data.result;
        const mediaUrl = item.url || item.video || item.HD || item.SD;
        if (mediaUrl) {
          const caption = `🐦 *Twitter/X Media*\n\n${item.caption || ""}`.trim();
          if (mediaUrl.includes(".mp4") || item.type === "video") {
            await sock.sendMessage(m.from, { video: { url: mediaUrl }, caption }, { quoted: m });
          } else {
            await sock.sendMessage(m.from, { image: { url: mediaUrl }, caption }, { quoted: m });
          }
          await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
          return;
        }
      }

      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error("Gagal mengambil media dari link Twitter/X tersebut."));
    } catch (e) {
      console.error("[TWITTER ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Terjadi kesalahan saat mengunduh dari Twitter/X: ${e.message}`));
    }
  },
};
