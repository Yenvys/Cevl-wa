import { res } from "../../src/response.js";
import { kyzzzGet } from "../../src/kyzzz.js";

export default {
  cmd: ["iqiyi", "iq"],
  category: "streaming",
  desc: "Cari drama, anime, atau film di platform iQIYI",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "love between fairy and devil",
          "Ketik judul drama atau anime yang ingin dicari di iQIYI.",
          "iQIYI Asian Drama & Anime Search"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const data = await kyzzzGet("/api/streaming/iq-search", {
        query: text.trim(),
        type: "all",
        limit: 8,
      });

      const list = data.hasil || data.result || data.data || [];
      if (!Array.isArray(list) || list.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(`❌ Konten "*${text}*" tidak ditemukan di iQIYI.`);
      }

      let out = `🟢 *HASIL PENCARIAN iQIYI: ${text.toUpperCase()}* 🎬\n\n`;
      list.slice(0, 7).forEach((item, idx) => {
        out += `*${idx + 1}. ${item.title || item.name}*\n`;
        if (item.tag || item.type) out += `   📁 Tipe: ${item.tag || item.type}\n`;
        if (item.score || item.rating) out += `   ⭐ Rating: ${item.score || item.rating}\n`;
        if (item.url || item.playUrl) out += `   🔗 Link: ${item.url || item.playUrl}\n\n`;
      });

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(out.trim());
    } catch (e) {
      console.error("[IQIYI SEARCH ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mencari di iQIYI: ${e.message}`));
    }
  },
};
