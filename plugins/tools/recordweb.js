import axios from "axios";
import { res } from "../../src/response.js";

export default {
  cmd: ["recordweb", "rekamweb", "screencastweb"],
  category: "tools",
  desc: "Merekam media atau tampilan halaman website",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://github.com",
          "Ketik URL website yang ingin direkam.",
          "Record Webpage Tool"
        )
      );
    }

    let targetUrl = text.trim();
    if (!/^https?:\/\//i.test(targetUrl)) targetUrl = "https://" + targetUrl;

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      // 1. Coba ambil video render dari Microlink
      const { data } = await axios.get(
        `https://api.microlink.io/?url=${encodeURIComponent(targetUrl)}&video=true&screenshot=true`,
        { timeout: 25000 }
      );

      const vidUrl = data?.data?.video?.url;
      const screenshotUrl = data?.data?.screenshot?.url;

      if (vidUrl) {
        await sock.sendMessage(
          m.from,
          {
            video: { url: vidUrl },
            caption: `🎥 *Rekaman Website:*\n${targetUrl}`,
          },
          { quoted: m }
        );
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return;
      }

      if (screenshotUrl) {
        await sock.sendMessage(
          m.from,
          {
            image: { url: screenshotUrl },
            caption: `🌐 *Tangkapan Layar Website:*\n${targetUrl}\n\n_Catatan: Halaman ini berupa dokumen statis sehingga ditampilkan sebagai tangkapan layar._`,
          },
          { quoted: m }
        );
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return;
      }

      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error("Tidak dapat merekam tampilan halaman website tersebut."));
    } catch (e) {
      console.error("[RECORD WEB ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal merekam website: ${e.message}`));
    }
  },
};
