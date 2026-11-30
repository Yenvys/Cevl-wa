import { res } from "../../src/response.js";
import { googleImageSearch } from "../../src/scrape/googleimage.js";
import { kyzzzGet } from "../../src/kyzzz.js";

export default {
  cmd: ["gimage", "googleimage", "gimg"],
  category: "search",
  desc: "Mencari gambar dari Google Image",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "kucing anggora lucu",
          "Ketik kata kunci gambar yang ingin dicari di Google.",
          "Google Image Search"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      let results = await googleImageSearch(text.trim());

      if (!results || results.length === 0) {
        try {
          const kyzzzRes = await kyzzzGet("/api/search/google-image", { query: text.trim() });
          const items = kyzzzRes.result || kyzzzRes.data || [];
          if (Array.isArray(items) && items.length > 0) {
            results = items.map((x) => (typeof x === "string" ? { url: x, title: text } : x));
          }
        } catch {}
      }

      if (!results || results.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(`❌ Gambar tidak ditemukan untuk pencarian *"${text}"*.`);
      }

      const item = results[Math.floor(Math.random() * Math.min(results.length, 5))] || results[0];

      await sock.sendMessage(
        m.from,
        {
          image: { url: item.url },
          caption:
            `✨ *GOOGLE IMAGE SEARCH*\n\n` +
            `🔍 *Query:* ${text}\n` +
            `🖼️ *Judul:* ${item.title || text}\n` +
            (item.source ? `🌐 *Sumber:* ${item.source}\n` : "") +
            `🔗 *Direct URL:* ${item.url}`,
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[GIMAGE ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mencari gambar: ${err.message}`));
    }
  },
};
