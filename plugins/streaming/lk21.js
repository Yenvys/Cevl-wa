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

    // 1. DETAIL FILM
    if (sub === "detail") {
      const rawTarget = args.slice(1).join(" ").trim();
      const idMatch = rawTarget.match(/tt\d+/i) || [rawTarget];
      const targetId = idMatch[0];

      if (!targetId) {
        return m.reply(res.warn(`Format: \`${m.prefix + command} detail <id_film>\` (contoh: tt0499549)`));
      }

      const waitMsg = await m.reply("_Memuat detail informasi film..._");
      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

      try {
        const { data } = await axios.get(`${CINEMETA_URL}/meta/movie/${targetId}.json`, { timeout: 15000 });
        const meta = data?.meta;

        if (!meta || !meta.name) {
          await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
          return sock.sendMessage(m.from, {
            text: res.error(`Detail film dengan ID \`${targetId}\` tidak ditemukan.`),
            edit: waitMsg.key,
          });
        }

        const genres = Array.isArray(meta.genres) ? meta.genres.join(", ") : meta.genres || "-";
        const cast = Array.isArray(meta.cast) ? meta.cast.slice(0, 4).join(", ") : "-";
        const director = Array.isArray(meta.director) ? meta.director.join(", ") : meta.director || "-";

        let caption = `*DETAIL FILM: ${meta.name.toUpperCase()}*\n\n`;
        if (meta.releaseInfo || meta.year) caption += `> *Rilis:* ${meta.releaseInfo || meta.year}\n`;
        if (meta.imdbRating) caption += `> *Rating:* ${meta.imdbRating} / 10\n`;
        if (meta.runtime) caption += `> *Durasi:* ${meta.runtime}\n`;
        caption += `> *Genre:* ${genres}\n`;
        if (director !== "-") caption += `> *Sutradara:* ${director}\n`;
        if (cast !== "-") caption += `> *Pemeran:* ${cast}\n`;
        if (meta.description) caption += `\n*Sinopsis:*\n${meta.description}\n`;

        caption += `\n*Stream Film Ini:*\n\`${m.prefix + command} stream ${targetId}\``;

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });

        if (meta.poster) {
          await sock.sendMessage(
            m.from,
            {
              image: { url: meta.poster },
              caption: caption.trim(),
            },
            { quoted: m }
          );
          await sock.sendMessage(m.from, { delete: waitMsg.key }).catch(() => {});
        } else {
          await sock.sendMessage(m.from, {
            text: caption.trim(),
            edit: waitMsg.key,
          });
        }
        return;
      } catch (e) {
        console.error("[LK21 DETAIL ERROR]", e.message);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.error(`Gagal memuat detail film: ${e.message}`),
          edit: waitMsg.key,
        });
      }
    }

    // 2. STREAM FILM
    if (sub === "stream") {
      const rawTarget = args.slice(1).join(" ").trim();
      const idMatch = rawTarget.match(/tt\d+/i) || [rawTarget];
      const targetId = idMatch[0];

      if (!targetId) {
        return m.reply(res.warn(`Format: \`${m.prefix + command} stream <id_film>\` (contoh: tt0499549)`));
      }

      const waitMsg = await m.reply("_Menyiapkan server streaming..._");
      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

      try {
        const streamIndo = `https://www.nontongo.win/embed/movie/${targetId}`;
        const streamBackup = `https://vidsrc.cc/v2/embed/movie/${targetId}`;

        let out = `*LINK STREAMING FILM*\n\n`;
        out += `> *IMDb ID:* \`${targetId}\`\n\n`;
        out += `*Pilihan Server Streaming:*\n`;
        out += `• *Server Utama (Sub Indo):*\n${streamIndo}\n\n`;
        out += `• *Server Cadangan (HD):*\n${streamBackup}\n\n`;
        out += `_Buka tautan di browser untuk menonton._`;

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return sock.sendMessage(m.from, {
          text: out.trim(),
          edit: waitMsg.key,
        });
      } catch (e) {
        console.error("[LK21 STREAM ERROR]", e.message);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.error(`Gagal mendapatkan link streaming: ${e.message}`),
          edit: waitMsg.key,
        });
      }
    }

    // 3. SEARCH MOVIES (DEFAULT)
    const searchQuery = text.trim();
    const waitMsg = await m.reply("_Sedang mencari film..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const { data } = await axios.get(
        `${CINEMETA_URL}/catalog/movie/top/search=${encodeURIComponent(searchQuery)}.json`,
        { timeout: 15000 }
      );

      const items = data?.metas || [];
      if (!Array.isArray(items) || items.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.empty(`Film "*${searchQuery}*" tidak ditemukan.`),
          edit: waitMsg.key,
        });
      }

      let out = `*HASIL PENCARIAN FILM*\n\n`;
      out += `> *Kata Kunci:* ${searchQuery}\n\n`;
      items.slice(0, 8).forEach((item, idx) => {
        out += `*${idx + 1}. ${item.name}* (${item.releaseInfo || item.year || "-"})\n`;
        out += `   • ID: \`${item.id || item.imdb_id}\`\n\n`;
      });

      out += `_Ketik \`${m.prefix + command} detail <id>\` untuk sinopsis atau \`${m.prefix + command} stream <id>\` untuk menonton._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return sock.sendMessage(m.from, {
        text: out.trim(),
        edit: waitMsg.key,
      });
    } catch (e) {
      console.error("[LK21 SEARCH ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Gagal mencari film: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};
