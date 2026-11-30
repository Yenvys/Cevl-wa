import { res } from "../../src/response.js";
import { GoogleSearch } from "../../src/scrape/google.js";

export default {
  cmd: ["google", "googlesearch", "gsearch", "gnews"],
  category: "search",
  desc: "Pencarian informasi dan berita Google",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "Berita teknologi terbaru",
          "Ketik kata kunci yang ingin dicari di Google.",
          "Pencarian Google & Berita"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const searchRes = await GoogleSearch(text.trim());

      if (!searchRes.status || !searchRes.results || searchRes.results.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(`❌ Tidak ditemukan hasil untuk *"${text}"*.`);
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });

      const items = searchRes.results.slice(0, 10);
      let caption = `🌐 *GOOGLE SEARCH RESULTS*\n\n`;
      caption += `🔎 *Query:* ${text}\n`;
      caption += `📊 *Ditemukan:* ${searchRes.results.length} hasil\n\n`;
      caption += `──────────────────\n\n`;

      items.forEach((item, idx) => {
        caption += `*${idx + 1}. ${item.resource_title}*\n`;
        if (item.origin_node) caption += `   🏢 Sumber: *${item.origin_node}*\n`;
        if (item.temporal_stamp) caption += `   🕒 Waktu: ${item.temporal_stamp}\n`;
        caption += `   🔗 Link: ${item.resolved_endpoint}\n\n`;
      });

      return m.reply(caption.trim());
    } catch (e) {
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Terjadi kesalahan saat mencari di Google: ${e.message || String(e)}`));
    }
  },
};
