import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

export default {
  cmd: ["ssweb", "screenshotweb", "sspc", "sshp"],
  category: "tools",
  desc: "Mengambil tangkapan layar (screenshot) halaman website",
  exec: async (m, { sock, args, text, command }) => {
    let inputUrl = args[0] || (m.quoted ? m.quoted.text || "" : "");
    let device = command === "sshp" ? "mobile" : "desktop";

    if (args.length > 1) {
      const devInput = args[1].toLowerCase();
      if (["desktop", "mobile", "tablet"].includes(devInput)) {
        device = devInput;
      }
    }

    if (!inputUrl) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://github.com desktop",
          "Kirim link website yang ingin di-screenshot. Pilihan device: desktop, mobile, tablet",
          "Screenshot Tampilan Website"
        )
      );
    }

    const targetUrl = /^https?:\/\//i.test(inputUrl.trim()) ? inputUrl.trim() : `https://${inputUrl.trim()}`;

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    await m.reply("⏳ Mengambil tangkapan layar website...");

    try {
      const apiUrl = getKyzzzUrl("/api/tools/ssweb", { url: targetUrl, device });
      const { data: json } = await axios.get(apiUrl, { timeout: 35000 });

      if (!json.status || !json.result || !json.result.screenshot_url) {
        throw new Error(json.message || "Gagal mengambil screenshot dari server.");
      }

      const screenshotUrl = json.result.screenshot_url;
      const imgRes = await axios.get(screenshotUrl, { responseType: "arraybuffer", timeout: 25000 });
      const imgBuffer = Buffer.from(imgRes.data);

      const caption =
        `🌐 *SCREENSHOT WEBSITE* 📸\n\n` +
        `• 🔗 *URL:* ${json.result.target_url || targetUrl}\n` +
        `• 📱 *Device:* ${json.result.device || device}\n` +
        `• 📦 *Size:* ${json.result.size || "-"}\n\n` +
        `_Tangkapan layar berhasil dimuat!_`;

      await sock.sendMessage(
        m.from,
        {
          image: imgBuffer,
          caption,
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[SSWEB ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengambil screenshot web: ${e.response?.data?.message || e.message}`));
    }
  },
};
