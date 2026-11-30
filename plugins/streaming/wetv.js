import { res } from "../../src/response.js";
import { kyzzzGet } from "../../src/kyzzz.js";

export default {
  cmd: ["wetv"],
  category: "streaming",
  desc: "Cari serial drama dan konten di WeTV",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "layangan putus",
          "Ketik judul drama atau serial WeTV yang ingin dicari.",
          "WeTV Series & Drama Explorer"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const data = await kyzzzGet("/api/streaming/wetv/search", { query: text.trim() });
      const list = data.result || data.data || [];
      if (!Array.isArray(list) || list.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(`❌ Konten "*${text}*" tidak ditemukan di WeTV.`);
      }

      let out = `📺 *HASIL PENCARIAN WETV: ${text.toUpperCase()}* 🍿\n\n`;
      list.slice(0, 7).forEach((item, idx) => {
        out += `*${idx + 1}. ${item.title || item.name}*\n`;
        if (item.cid || item.id) out += `   🆔 CID: \`\`\`${item.cid || item.id}\`\`\`\n`;
        if (item.desc) out += `   📝 ${item.desc.slice(0, 100)}...\n\n`;
      });

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(out.trim());
    } catch (e) {
      console.error("[WETV SEARCH ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mencari di WeTV: ${e.message}`));
    }
  },
};
