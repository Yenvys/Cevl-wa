import { res } from "../../src/response.js";
import { GoogleSearch } from "../../src/scrape/google.js";

export default {
  cmd: ["google", "googlesearch", "gsearch", "gnews"],
  category: "search",
  desc: "Pencarian informasi dan berita Google",
  exec: async (m, { sock, text, query, args, command }) => {
    const queryText = (query || text || args?.join(" ") || m.query || "").trim();

    if (!queryText) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "teknologi AI terbaru",
          "Ketik kata kunci yang ingin dicari di Google.",
          "Pencarian Google & Berita"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const searchRes = await GoogleSearch(queryText);

      if (!searchRes.status || !searchRes.results || searchRes.results.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Tidak ditemukan hasil untuk "*${queryText}*".`));
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });

      const items = searchRes.results.slice(0, 8);
      let caption = `🌐 *GOOGLE SEARCH RESULTS*\n\n`;
      caption += `🔎 *Query:* ${queryText}\n`;
      caption += `📊 *Total Hasil:* ${searchRes.results.length} ditemukan\n\n`;

      items.forEach((item, idx) => {
        caption += `*${idx + 1}. ${item.resource_title}*\n`;
        if (item.origin_node) caption += `   🏢 Sumber: *${item.origin_node}*\n`;
        if (item.temporal_stamp) caption += `   🕒 Waktu: ${item.temporal_stamp}\n`;
        caption += `   🔗 Link: ${item.resolved_endpoint}\n\n`;
      });

      return m.reply(caption.trim());
    } catch (e) {
      console.error("[GOOGLE ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Terjadi kesalahan saat mencari di Google: ${e.message}`));
    }
  },
};
