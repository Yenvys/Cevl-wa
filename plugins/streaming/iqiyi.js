import axios from "axios";
import * as cheerio from "cheerio";
import { res } from "../../src/response.js";

export default {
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
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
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
        return sock.sendMessage(m.from, {
          text: res.empty(`Konten "*${query}*" tidak ditemukan di iQIYI.`),
          edit: waitMsg.key,
        });
      }

      let out = `*HASIL PENCARIAN iQIYI*\n\n`;
      out += `> *Kata Kunci:* ${query}\n\n`;

      const cleanTitle = (raw) => (raw || "").replace(/<[^>]+>/g, "").trim();

      const topVideos = videos.slice(0, 6);
      topVideos.forEach((item, idx) => {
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
      return sock.sendMessage(m.from, {
        text: out.trim(),
        edit: waitMsg.key,
      });
    } catch (e) {
      console.error("[IQIYI ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Gagal mencari di iQIYI: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};
