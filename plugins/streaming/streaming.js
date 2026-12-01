import axios from "axios";
import * as cheerio from "cheerio";
import { res } from "../../src/response.js";

const CINEMETA_URL = "https://v3-cinemeta.strem.io";
const STREAM_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const editWait = (sock, m, waitMsg, text) =>
  sock.sendMessage(m.from, { text, edit: waitMsg.key });

const iqiyi = {
  cmd: ["iqiyi", "iq"],
  category: "streaming",
  desc: "Cari drama, anime, dan film resmi di iQIYI",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "love between fairy and devil",
          "Ketik judul drama atau anime yang ingin dicari di iQIYI.",
          "iQIYI Streaming Search"
        )
      );
    }

    const waitMsg = await m.reply("_Sedang mencari di iQIYI..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const query = text.trim();
      const searchUrl = `https://www.iq.com/search?query=${encodeURIComponent(query)}`;
      const { data } = await axios.get(searchUrl, {
        headers: {
          "User-Agent": STREAM_UA,
          "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        },
        timeout: 15000,
      });

      const $ = cheerio.load(data);
      const nextDataRaw = $("#__NEXT_DATA__").html();
      let videos = [];

      if (nextDataRaw) {
        try {
          const nextJson = JSON.parse(nextDataRaw);
          videos = nextJson?.props?.initialState?.search?.result?.videos || [];
        } catch {}
      }

      if (!Array.isArray(videos) || videos.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return editWait(sock, m, waitMsg, res.empty(`Konten "*${query}*" tidak ditemukan di iQIYI.`));
      }

      let out = `*HASIL PENCARIAN iQIYI*\n\n> *Kata Kunci:* ${query}\n\n`;
      const cleanTitle = (raw) => (raw || "").replace(/<[^>]+>/g, "").trim();

      videos.slice(0, 6).forEach((item, idx) => {
        const title = cleanTitle(item.name);
        const year = item.publishYear || "-";
        const tags = item.categoryTagMap?.TypeDy?.map((t) => t.name).join(", ") || "";
        const playUrl = item.albumUrl
          ? item.albumUrl.startsWith("//")
            ? `https:${item.albumUrl}`
            : item.albumUrl
          : `https://www.iq.com/search?query=${encodeURIComponent(title)}`;

        out += `*${idx + 1}. ${title}* (${year})\n`;
        if (tags) out += `   • Genre: ${tags}\n`;
        if (item.director) out += `   • Sutradara: ${cleanTitle(item.director)}\n`;
        out += `   • Tautan: ${playUrl}\n\n`;
      });

      out += `_Buka tautan untuk menonton langsung._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return editWait(sock, m, waitMsg, out.trim());
    } catch (e) {
      console.error("[IQIYI ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return editWait(sock, m, waitMsg, res.error(`Gagal mencari di iQIYI: ${e.message}`));
    }
  },
};

const wetv = {
  cmd: ["wetv"],
  category: "streaming",
  desc: "Cari drama, serial dan film resmi di platform WeTV",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "love mechanics",
          "Ketik judul serial, drama, atau film yang ingin dicari di WeTV.",
          "WeTV Streaming Explorer"
        )
      );
    }

    const waitMsg = await m.reply("_Sedang mencari di WeTV..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const query = text.trim();
      const searchUrl = `https://wetv.vip/id/search?q=${encodeURIComponent(query)}`;
      const { data } = await axios.get(searchUrl, {
        headers: {
          "User-Agent": STREAM_UA,
          "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        },
        timeout: 15000,
      });

      const regex = /\\"id\\":\\"([a-z0-9]+)\\",\\"title\\":\\"([^"\\]+)\\"(?:,\\"subtitle\\":\\"([^"\\]*)\\")?/g;
      let match;
      const seen = new Set();
      const items = [];

      while ((match = regex.exec(data)) !== null) {
        const id = match[1];
        const title = match[2].trim();
        const subtitle = (match[3] || "").trim();

        if (!seen.has(title) && !title.startsWith("Trailer EP") && !title.startsWith("EP0") && !title.startsWith("EP1")) {
          seen.add(title);
          items.push({ id, title, subtitle, url: `https://wetv.vip/id/play/${id}` });
        }
      }

      if (items.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return editWait(sock, m, waitMsg, res.empty(`Serial "*${query}*" tidak ditemukan di WeTV.`));
      }

      let out = `*HASIL PENCARIAN WETV*\n\n> *Kata Kunci:* ${query}\n\n`;
      items.slice(0, 6).forEach((item, idx) => {
        out += `*${idx + 1}. ${item.title}*\n`;
        if (item.subtitle && item.subtitle !== item.title) {
          out += `   • Info: ${item.subtitle}\n`;
        }
        out += `   • Tautan: ${item.url}\n\n`;
      });

      out += `_Buka tautan untuk menonton langsung di WeTV._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return editWait(sock, m, waitMsg, out.trim());
    } catch (e) {
      console.error("[WETV ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return editWait(sock, m, waitMsg, res.error(`Gagal mencari di WeTV: ${e.message}`));
    }
  },
};

const lk21 = {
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

    if (sub === "detail") {
      const rawTarget = args.slice(1).join(" ").trim();
      const targetId = (rawTarget.match(/tt\d+/i) || [rawTarget])[0];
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
          return editWait(sock, m, waitMsg, res.error(`Detail film dengan ID \`${targetId}\` tidak ditemukan.`));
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
          await sock.sendMessage(m.from, { image: { url: meta.poster }, caption: caption.trim() }, { quoted: m });
          await sock.sendMessage(m.from, { delete: waitMsg.key }).catch(() => {});
        } else {
          await editWait(sock, m, waitMsg, caption.trim());
        }
        return;
      } catch (e) {
        console.error("[LK21 DETAIL ERROR]", e.message);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return editWait(sock, m, waitMsg, res.error(`Gagal memuat detail film: ${e.message}`));
      }
    }

    if (sub === "stream") {
      const rawTarget = args.slice(1).join(" ").trim();
      const targetId = (rawTarget.match(/tt\d+/i) || [rawTarget])[0];
      if (!targetId) {
        return m.reply(res.warn(`Format: \`${m.prefix + command} stream <id_film>\` (contoh: tt0499549)`));
      }

      const waitMsg = await m.reply("_Menyiapkan server streaming..._");
      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

      try {
        const streamIndo = `https://www.nontongo.win/embed/movie/${targetId}`;
        const streamBackup = `https://vidsrc.cc/v2/embed/movie/${targetId}`;

        const out =
          `*LINK STREAMING FILM*\n\n` +
          `> *IMDb ID:* \`${targetId}\`\n\n` +
          `*Pilihan Server Streaming:*\n` +
          `• *Server Utama (Sub Indo):*\n${streamIndo}\n\n` +
          `• *Server Cadangan (HD):*\n${streamBackup}\n\n` +
          `_Buka tautan di browser untuk menonton._`;

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return editWait(sock, m, waitMsg, out.trim());
      } catch (e) {
        console.error("[LK21 STREAM ERROR]", e.message);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return editWait(sock, m, waitMsg, res.error(`Gagal mendapatkan link streaming: ${e.message}`));
      }
    }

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
        return editWait(sock, m, waitMsg, res.empty(`Film "*${searchQuery}*" tidak ditemukan.`));
      }

      let out = `*HASIL PENCARIAN FILM*\n\n> *Kata Kunci:* ${searchQuery}\n\n`;
      items.slice(0, 8).forEach((item, idx) => {
        out += `*${idx + 1}. ${item.name}* (${item.releaseInfo || item.year || "-"})\n`;
        out += `   • ID: \`${item.id || item.imdb_id}\`\n\n`;
      });
      out += `_Ketik \`${m.prefix + command} detail <id>\` untuk sinopsis atau \`${m.prefix + command} stream <id>\` untuk menonton._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return editWait(sock, m, waitMsg, out.trim());
    } catch (e) {
      console.error("[LK21 SEARCH ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return editWait(sock, m, waitMsg, res.error(`Gagal mencari film: ${e.message}`));
    }
  },
};

const loklok = {
  cmd: ["loklok"],
  category: "streaming",
  desc: "Cari serial, film, dan daftar episode streaming",
  exec: async (m, { sock, args, text, command }) => {
    const sub = (args[0] || "").toLowerCase();

    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "solo leveling",
          `Opsi episode:\n• ${m.prefix + command} ep <id> (Melihat daftar episode serial)\n• ${m.prefix + command} stream <id> [season] [episode] (Ambil link stream episode)`,
          "Loklok Series & Movies Explorer"
        )
      );
    }

    if (sub === "ep" || sub === "episode") {
      const rawTarget = args[1] || "";
      const targetId = (rawTarget.match(/tt\d+/i) || [rawTarget])[0];
      if (!targetId) {
        return m.reply(res.warn(`Format: \`${m.prefix + command} ep <id_serial>\` (contoh: tt21209876)`));
      }

      const waitMsg = await m.reply("_Memuat daftar episode..._");
      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

      try {
        const { data } = await axios.get(`${CINEMETA_URL}/meta/series/${targetId}.json`, { timeout: 15000 });
        const meta = data?.meta;
        const videos = meta?.videos || [];

        if (!meta || videos.length === 0) {
          await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
          return editWait(sock, m, waitMsg, res.empty(`Daftar episode untuk serial dengan ID \`${targetId}\` tidak ditemukan.`));
        }

        let out = `*DAFTAR EPISODE: ${meta.name.toUpperCase()}*\n\n> *Total Episode:* ${videos.length}\n`;
        if (meta.imdbRating) out += `> *Rating:* ${meta.imdbRating}\n`;
        out += `\n*Daftar Episode:*\n`;

        const regularVideos = videos.filter((v) => (v.season || 0) > 0);
        const displayList = (regularVideos.length > 0 ? regularVideos : videos).slice(0, 8);

        displayList.forEach((v) => {
          const s = v.season ?? 1;
          const e = v.episode ?? v.number ?? 1;
          out += `• *S${s} E${e}:* ${v.name || `Episode ${e}`}\n`;
        });
        out += `\n_Putar episode dengan: \`${m.prefix + command} stream ${targetId} 1 1\`_`;

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return editWait(sock, m, waitMsg, out.trim());
      } catch (e) {
        console.error("[LOKLOK EPISODES ERROR]", e.message);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return editWait(sock, m, waitMsg, res.error(`Gagal memuat episode serial: ${e.message}`));
      }
    }

    if (sub === "stream") {
      const rawTarget = args[1] || "";
      const targetId = (rawTarget.match(/tt\d+/i) || [rawTarget])[0];
      const season = parseInt(args[2], 10) || 1;
      const episode = parseInt(args[3], 10) || 1;

      if (!targetId) {
        return m.reply(res.warn(`Format: \`${m.prefix + command} stream <id_serial> [season] [episode]\``));
      }

      const waitMsg = await m.reply("_Menyiapkan server streaming..._");
      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

      const streamIndo = `https://www.nontongo.win/embed/tv/${targetId}/${season}/${episode}`;
      const streamBackup = `https://vidsrc.cc/v2/embed/tv/${targetId}/${season}/${episode}`;

      const out =
        `*LINK STREAMING SERIAL*\n\n` +
        `> *IMDb ID:* \`${targetId}\`\n` +
        `> *Episode:* Season ${season} Episode ${episode}\n\n` +
        `*Pilihan Server Streaming:*\n` +
        `• *Server Utama (Sub Indo):*\n${streamIndo}\n\n` +
        `• *Server Cadangan (HD):*\n${streamBackup}\n\n` +
        `_Buka tautan di browser untuk menonton langsung._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return editWait(sock, m, waitMsg, out.trim());
    }

    const searchQuery = text.trim();
    const waitMsg = await m.reply("_Sedang mencari serial / film..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const [seriesRes, movieRes] = await Promise.allSettled([
        axios.get(`${CINEMETA_URL}/catalog/series/top/search=${encodeURIComponent(searchQuery)}.json`, { timeout: 12000 }),
        axios.get(`${CINEMETA_URL}/catalog/movie/top/search=${encodeURIComponent(searchQuery)}.json`, { timeout: 12000 }),
      ]);

      const seriesList = seriesRes.status === "fulfilled" ? seriesRes.value.data?.metas || [] : [];
      const movieList = movieRes.status === "fulfilled" ? movieRes.value.data?.metas || [] : [];
      const combined = [...seriesList, ...movieList];

      if (combined.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return editWait(sock, m, waitMsg, res.empty(`Serial/Film "*${searchQuery}*" tidak ditemukan.`));
      }

      let out = `*HASIL PENCARIAN LOKLOK*\n\n> *Kata Kunci:* ${searchQuery}\n\n`;
      combined.slice(0, 7).forEach((item, idx) => {
        const typeLabel = item.type === "series" ? "Series" : "Movie";
        out += `*${idx + 1}. ${item.name}* (${item.releaseInfo || item.year || "-"})\n`;
        out += `   • Tipe: ${typeLabel}\n`;
        out += `   • ID: \`${item.id || item.imdb_id}\`\n\n`;
      });
      out += `_Ketik \`${m.prefix + command} ep <id>\` untuk melihat episode series atau \`${m.prefix}lk21 stream <id>\` untuk film._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return editWait(sock, m, waitMsg, out.trim());
    } catch (e) {
      console.error("[LOKLOK SEARCH ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return editWait(sock, m, waitMsg, res.error(`Gagal mencari: ${e.message}`));
    }
  },
};

export default [iqiyi, wetv, lk21, loklok];
