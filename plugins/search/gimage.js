import { res } from "../../src/response.js";
import { googleImageSearch } from "../../src/scrape/googleimage.js";

export default {
  cmd: ["gimage", "googleimage", "gimg"],
  category: "search",
  desc: "Mencari gambar dari Google / Web Image",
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
      const results = await googleImageSearch(text.trim());

      if (!results || results.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gambar tidak ditemukan untuk pencarian "*${text}*".`));
      }

      // Pilih secara acak dari 8 gambar teratas
      const sample = results.slice(0, 8);
      const item = sample[Math.floor(Math.random() * sample.length)] || results[0];

      await sock.sendMessage(
        m.from,
        {
          image: { url: item.url },
          caption:
            `✨ *GOOGLE IMAGE SEARCH*\n\n` +
            `🔍 *Query:* ${text}\n` +
            `🖼️ *Judul:* ${item.title || text}\n` +
            `🔗 *Direct URL:* ${item.url}`,
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[GIMAGE ERROR]", err.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mencari gambar: ${err.message}`));
    }
  },
};
