import { res } from "../../src/response.js";
import { kyzzzGet } from "../../src/kyzzz.js";

export default {
  cmd: ["loklok"],
  category: "streaming",
  desc: "Cari film, serial dan episode di platform Loklok",
  exec: async (m, { sock, args, text, command }) => {
    const sub = (args[0] || "").toLowerCase();

    if (!text) {
      return m.reply(
        `🍿 *LOKLOK MOVIE & SERIES EXPLORER* 🎬\n\n` +
        `• Cari film/series: \`${m.prefix + command} <judul>\`\n` +
        `• Cek episode: \`${m.prefix + command} ep <id>\`\n\n` +
        `*Contoh:* \`${m.prefix + command} solo leveling\``
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    if (sub === "ep" || sub === "episode") {
      const id = args[1];
      if (!id) {
        await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } });
        return m.reply(`Format: \`${m.prefix + command} ep <id>\``);
      }

      try {
        const data = await kyzzzGet("/api/streaming/loklok/episodes", { id });
        const list = data.episodes || data.result || [];
        if (!Array.isArray(list) || list.length === 0) {
          await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
          return m.reply("❌ Daftar episode tidak ditemukan.");
        }

        let out = `📺 *DAFTAR EPISODE LOKLOK (ID: ${id})* 🍿\n\n`;
        list.slice(0, 10).forEach((ep, idx) => {
          out += `*${idx + 1}. ${ep.title || `Episode ${idx + 1}`}*\n   🆔 VID: \`\`\`${ep.vid || ep.id || "-"}\`\`\`\n\n`;
        });

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(out.trim());
      } catch (e) {
        console.error("[LOKLOK EPISODES ERROR]", e.message);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal memuat episode Loklok: ${e.message}`));
      }
    }

    // Default: Search Loklok
    try {
      const data = await kyzzzGet("/api/streaming/loklok/search", { query: text.trim() });
      const list = data.results || data.result || [];
      if (!Array.isArray(list) || list.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(`❌ Film/Series "*${text}*" tidak ditemukan di Loklok.`);
      }

      let out = `🎬 *HASIL PENCARIAN LOKLOK: ${text.toUpperCase()}* 🍿\n\n`;
      list.slice(0, 7).forEach((item, idx) => {
        out += `*${idx + 1}. ${item.title || item.name}*\n`;
        if (item.id) out += `   🆔 ID: \`\`\`${item.id}\`\`\`\n`;
        if (item.domainType) out += `   📁 Tipe: ${item.domainType}\n`;
        if (item.releaseDate) out += `   📅 Rilis: ${item.releaseDate}\n\n`;
      });

      out += `_Gunakan \`${m.prefix + command} ep <id>\` untuk melihat episodenya._`;
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(out.trim());
    } catch (e) {
      console.error("[LOKLOK SEARCH ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mencari di Loklok: ${e.message}`));
    }
  },
};
