import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

export default {
  cmd: ["recordweb", "rekamweb", "screencastweb"],
  category: "tools",
  desc: "Merekam tampilan scrolling website ke dalam format video",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://github.com",
          "Ketik URL website yang ingin direkam.",
          "Record Webpage to Video"
        )
      );
    }

    let targetUrl = text.trim();
    if (!/^https?:\/\//i.test(targetUrl)) targetUrl = "https://" + targetUrl;

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    await m.reply("⏳ Merekam tampilan website (membutuhkan waktu 15-30 detik)...");

    try {
      const apiUrl = getKyzzzUrl("/api/tools/record", { url: targetUrl, scroll: true });
      const resApi = await axios.get(apiUrl, {
        responseType: "arraybuffer",
        timeout: 90000,
      });

      const contentType = resApi.headers["content-type"] || "";
      if (contentType.includes("application/json")) {
        const json = JSON.parse(Buffer.from(resApi.data).toString("utf-8"));
        const vidUrl = json.video_url || json.url || json.result;
        if (vidUrl) {
          await sock.sendMessage(
            m.from,
            {
              video: { url: vidUrl },
              caption: `🎥 *Rekaman Website:* ${targetUrl}`,
            },
            { quoted: m }
          );
          await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
          return;
        }
        throw new Error(json.message || "Gagal merekam website.");
      }

      await sock.sendMessage(
        m.from,
        {
          video: Buffer.from(resApi.data),
          caption: `🎥 *Rekaman Website:* ${targetUrl}`,
        },
        { quoted: m }
      );
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[RECORD WEB ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal merekam web: ${e.response?.data?.message || e.message}`));
    }
  },
};
