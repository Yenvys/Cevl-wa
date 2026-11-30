import { res } from "../../src/response.js";
import { kyzzzGet } from "../../src/kyzzz.js";

export default {
  cmd: ["lk21", "layarkaca21"],
  category: "streaming",
  desc: "Cari film, cek detail, dan ambil link streaming dari LK21",
  exec: async (m, { sock, args, text, command }) => {
    const sub = (args[0] || "").toLowerCase();

    if (!text) {
      return m.reply(
        `🍿 *LAYARKACA21 (LK21) MOVIE STREAMING* 🎬\n\n` +
        `*Commands yang tersedia:*\n` +
        `• *${m.prefix + command} <judul film>* — Cari film di LK21\n` +
        `• *${m.prefix + command} detail <url>* — Cek detail film\n` +
        `• *${m.prefix + command} stream <url>* — Dapatkan link streaming\n\n` +
        `*Contoh:* \`${m.prefix + command} avatar the way of water\``
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    if (sub === "detail" || (text.startsWith("http") && !sub.includes("stream"))) {
      const targetUrl = sub === "detail" ? args.slice(1).join(" ").trim() : text.trim();
      try {
        const data = await kyzzzGet("/api/streaming/lk21/detail", { url: targetUrl });
        const result = data.result || data.data || data;

        let out = `🎬 *DETAIL FILM: ${(result.title || "LK21 Film").toUpperCase()}* 🍿\n\n`;
        if (result.rating) out += `• ⭐ *Rating:* ${result.rating}\n`;
        if (result.duration) out += `• ⏱️ *Durasi:* ${result.duration}\n`;
        if (result.genre) out += `• 🎭 *Genre:* ${result.genre}\n`;
        if (result.synopsis || result.sinopsis) {
          out += `• 📝 *Sinopsis:* ${(result.synopsis || result.sinopsis).slice(0, 300)}...\n\n`;
        }
        out += `_Stream film ini dengan: \`${m.prefix + command} stream ${targetUrl}\`_`;

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(out.trim());
      } catch (e) {
        console.error("[LK21 DETAIL ERROR]", e.message);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal memuat detail film LK21: ${e.message}`));
      }
    }

    if (sub === "stream") {
      const targetUrl = args.slice(1).join(" ").trim();
      if (!targetUrl) {
        await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } });
        return m.reply(`Format: \`${m.prefix + command} stream <url_film>\``);
      }

      try {
        const data = await kyzzzGet("/api/streaming/lk21/stream", { url: targetUrl });
        const result = data.result || data.data || data;
        const streamUrl = result.streamUrl || result.url || result.stream || result.directUrl;

        if (!streamUrl) {
          await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
          return m.reply(res.error("Gagal mengekstrak player streaming LK21."));
        }

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(
          `🍿 *LINK STREAMING LK21 READY* 🎬\n\n` +
          `• 🔗 *Play URL:* ${streamUrl}\n\n` +
          `_Buka link di browser untuk menonton secara langsung!_`
        );
      } catch (e) {
        console.error("[LK21 STREAM ERROR]", e.message);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal mendapatkan link streaming: ${e.message}`));
      }
    }

    // Default: Search Movies
    try {
      const data = await kyzzzGet("/api/streaming/lk21/search", { query: text.trim(), page: 1 });
      const list = data.items || data.result || data.data || [];
      if (!Array.isArray(list) || list.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(`❌ Film "*${text}*" tidak ditemukan di LK21.`);
      }

      let out = `🍿 *HASIL PENCARIAN LK21: ${text.toUpperCase()}* 🎬\n\n`;
      list.slice(0, 7).forEach((item, idx) => {
        out += `*${idx + 1}. ${item.title || item.name}*\n`;
        if (item.rating) out += `   ⭐ Rating: ${item.rating}\n`;
        if (item.duration) out += `   ⏱️ Durasi: ${item.duration}\n`;
        if (item.url || item.link) out += `   🔗 Link: ${item.url || item.link}\n\n`;
      });

      out += `_Gunakan \`${m.prefix + command} detail <url>\` atau \`${m.prefix + command} stream <url>\` untuk memutar._`;
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(out.trim());
    } catch (e) {
      console.error("[LK21 SEARCH ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mencari di LK21: ${e.message}`));
    }
  },
};
