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

    const waitMsg = await m.reply("_Sedang mencari di Google..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const searchRes = await GoogleSearch(queryText);

      if (!searchRes.status || !searchRes.results || searchRes.results.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.empty(`Tidak ditemukan hasil untuk "*${queryText}*".`),
          edit: waitMsg.key,
        });
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });

      const items = searchRes.results.slice(0, 8);
      let caption = `*HASIL PENCARIAN GOOGLE*\n\n`;
      caption += `> *Kata Kunci:* ${queryText}\n`;
      caption += `> *Ditemukan:* ${searchRes.results.length} hasil\n\n`;

      items.forEach((item, idx) => {
        caption += `*${idx + 1}. ${item.resource_title}*\n`;
        if (item.origin_node) caption += `   • Sumber: ${item.origin_node}\n`;
        if (item.temporal_stamp) caption += `   • Waktu: ${item.temporal_stamp}\n`;
        caption += `   • Link: ${item.resolved_endpoint}\n\n`;
      });

      return sock.sendMessage(m.from, {
        text: caption.trim(),
        edit: waitMsg.key,
      });
    } catch (e) {
      console.error("[GOOGLE ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Terjadi kesalahan saat mencari di Google: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};
