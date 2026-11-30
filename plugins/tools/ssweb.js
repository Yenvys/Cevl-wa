import axios from "axios";
import { res } from "../../src/response.js";

export default {
  cmd: ["ssweb", "screenshotweb", "ss"],
  category: "tools",
  desc: "Mengambil tangkapan layar (screenshot) penuh dari halaman website",
  exec: async (m, { sock, args, text, command }) => {
    const rawTarget = args[0] || (m.quoted ? m.quoted.text || "" : text);

    if (!rawTarget) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://github.com",
          "Kirim URL website yang ingin diambil tangkapan layarnya.",
          "Web Screenshot Tool"
        )
      );
    }

    const match = rawTarget.match(/https?:\/\/[^\s]+/i);
    let targetUrl = match ? match[0] : rawTarget.trim();
    if (!/^https?:\/\//i.test(targetUrl)) targetUrl = "https://" + targetUrl;

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const screenshotUrl = `https://image.thum.io/get/width/1280/crop/800/${targetUrl}`;
      const response = await axios.get(screenshotUrl, {
        responseType: "arraybuffer",
        timeout: 30000,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        },
      });

      const buffer = Buffer.from(response.data);
      const caption = `🌐 *SCREENSHOT WEB*\n\n• 🔗 *URL:* ${targetUrl}\n• 🕒 *Waktu:* ${new Date().toLocaleString("id-ID")}`;

      await sock.sendMessage(
        m.from,
        {
          image: buffer,
          caption,
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[SSWEB ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengambil screenshot website: ${e.message}`));
    }
  },
};
