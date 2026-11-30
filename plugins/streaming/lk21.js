import axios from "axios";
import { res } from "../../src/response.js";

const CINEMETA_URL = "https://v3-cinemeta.strem.io";

export default {
  cmd: ["lk21", "layarkaca21"],
  category: "streaming",
  desc: "Cari film, cek detail sinopsis, dan ambil link player streaming",
  exec: async (m, { sock, args, text, command }) => {
    const sub = (args[0] || "").toLowerCase();

    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "avatar the way of water",
          `Opsi lanjutan:\n• ${m.prefix + command} detail <id_film> (Cek sinopsis & rating)\n• ${m.prefix + command} stream <id_film> (Ambil link streaming)`,
          "LayarKaca21 (LK21) Movie Explorer"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    // 1. DETAIL FILM
    if (sub === "detail") {
      const rawTarget = args.slice(1).join(" ").trim();
      const idMatch = rawTarget.match(/tt\d+/i) || [rawTarget];
      const targetId = idMatch[0];

      if (!targetId) {
        await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } });
        return m.reply(res.warn(`Format: \`${m.prefix + command} detail <id_film>\` (contoh: tt0499549)`));
      }

      try {
        const { data } = await axios.get(`${CINEMETA_URL}/meta/movie/${targetId}.json`, { timeout: 15000 });
        const meta = data?.meta;

        if (!meta || !meta.name) {
          await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
          return m.reply(res.error(`Detail film dengan ID \`${targetId}\` tidak ditemukan.`));
        }

        const genres = Array.isArray(meta.genres) ? meta.genres.join(", ") : meta.genres || "-";
        const cast = Array.isArray(meta.cast) ? meta.cast.slice(0, 4).join(", ") : "-";
        const director = Array.isArray(meta.director) ? meta.director.join(", ") : meta.director || "-";

        let caption = `🎬 *DETAIL FILM: ${meta.name.toUpperCase()}*\n\n`;
        if (meta.releaseInfo || meta.year) caption += `• 📅 *Rilis:* ${meta.releaseInfo || meta.year}\n`;
        if (meta.imdbRating) caption += `• ⭐ *Rating:* ${meta.imdbRating} / 10\n`;
        if (meta.runtime) caption += `• ⏱️ *Durasi:* ${meta.runtime}\n`;
        caption += `• 🎭 *Genre:* ${genres}\n`;
        if (director !== "-") caption += `• 🎥 *Sutradara:* ${director}\n`;
        if (cast !== "-") caption += `• 👥 *Pemeran:* ${cast}\n`;
        if (meta.description) caption += `\n📝 *Sinopsis:*\n${meta.description}\n`;

        caption += `\n🔗 *Stream Film Ini:*\n\`${m.prefix + command} stream ${targetId}\``;

        if (meta.poster) {
          await sock.sendMessage(
            m.from,
            {
              image: { url: meta.poster },
              caption: caption.trim(),
            },
            { quoted: m }
          );
        } else {
          await m.reply(caption.trim());
        }

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return;
      } catch (e) {
        console.error("[LK21 DETAIL ERROR]", e.message);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal memuat detail film: ${e.message}`));
      }
    }

    // 2. STREAM FILM
    if (sub === "stream") {
      const rawTarget = args.slice(1).join(" ").trim();
      const idMatch = rawTarget.match(/tt\d+/i) || [rawTarget];
      const targetId = idMatch[0];

      if (!targetId) {
        await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } });
        return m.reply(res.warn(`Format: \`${m.prefix + command} stream <id_film>\` (contoh: tt0499549)`));
      }

      try {
        const streamIndo = `https://www.nontongo.win/embed/movie/${targetId}`;
        const streamBackup = `https://vidsrc.cc/v2/embed/movie/${targetId}`;

        let out = `🍿 *LINK STREAMING LK21 READY* 🎬\n\n`;
        out += `• 🆔 *IMDb ID:* \`${targetId}\`\n\n`;
        out += `*Pilihan Server Streaming:*\n`;
        out += `1️⃣ *Server Utama (Sub Indo):*\n${streamIndo}\n\n`;
        out += `2️⃣ *Server Cadangan (HD):*\n${streamBackup}\n\n`;
        out += `_Buka link di browser ponsel atau laptop untuk menonton secara langsung!_`;

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(out.trim());
      } catch (e) {
        console.error("[LK21 STREAM ERROR]", e.message);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal mendapatkan link streaming: ${e.message}`));
      }
    }

    // 3. SEARCH MOVIES (DEFAULT)
    try {
      const searchQuery = text.trim();
      const { data } = await axios.get(
        `${CINEMETA_URL}/catalog/movie/top/search=${encodeURIComponent(searchQuery)}.json`,
        { timeout: 15000 }
      );

      const items = data?.metas || [];
      if (!Array.isArray(items) || items.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Film "*${searchQuery}*" tidak ditemukan.`));
      }

      let out = `🍿 *HASIL PENCARIAN FILM: ${searchQuery.toUpperCase()}* 🎬\n\n`;
      items.slice(0, 8).forEach((item, idx) => {
        out += `*${idx + 1}. ${item.name}* (${item.releaseInfo || item.year || "-"})\n`;
        out += `   🆔 ID: \`${item.id || item.imdb_id}\`\n\n`;
      });

      out += `_Ketik \`${m.prefix + command} detail <id>\` untuk sinopsis lengkap atau \`${m.prefix + command} stream <id>\` untuk langsung menonton._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(out.trim());
    } catch (e) {
      console.error("[LK21 SEARCH ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mencari film: ${e.message}`));
    }
  },
};
