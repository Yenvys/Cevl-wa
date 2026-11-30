import axios from "axios";
import { res } from "../../src/response.js";
import { googleImageSearch } from "../../src/scrape/googleimage.js";

export default {
  cmd: ["gimage", "googleimage", "gimg"],
  category: "search",
  desc: "Mencari gambar dari Google / Web Image beresolusi tinggi",
  exec: async (m, { sock, text, query, args, command }) => {
    const searchQuery = (query || text || args?.join(" ") || m.query || "").trim();

    if (!searchQuery) {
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
      const results = await googleImageSearch(searchQuery);

      if (!results || results.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gambar tidak ditemukan untuk pencarian "*${searchQuery}*".`));
      }

      // Pilih secara acak dari 8 gambar teratas
      const sample = results.slice(0, 8);
      const item = sample[Math.floor(Math.random() * sample.length)] || results[0];

      const caption =
        `✨ *GOOGLE IMAGE SEARCH*\n\n` +
        `🔍 *Query:* ${searchQuery}\n` +
        `🖼️ *Judul:* ${item.title || searchQuery}\n` +
        `🔗 *Direct URL:* ${item.url}`;

      // Coba unduh buffer terlebih dahulu agar pengiriman ke WhatsApp 100% andal
      let sent = false;
      try {
        const imgBuffer = await axios.get(item.url, {
          responseType: "arraybuffer",
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          },
          timeout: 15000,
        });

        await sock.sendMessage(
          m.from,
          {
            image: Buffer.from(imgBuffer.data),
            caption: caption.trim(),
          },
          { quoted: m }
        );
        sent = true;
      } catch {}

      // Fallback pengiriman lewat URL langsung jika unduh gagal
      if (!sent) {
        await sock.sendMessage(
          m.from,
          {
            image: { url: item.url },
            caption: caption.trim(),
          },
          { quoted: m }
        );
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[GIMAGE ERROR]", err.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mencari gambar: ${err.message}`));
    }
  },
};
