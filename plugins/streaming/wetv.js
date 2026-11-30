import axios from "axios";
import { res } from "../../src/response.js";

export default {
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
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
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
          items.push({
            id,
            title,
            subtitle,
            url: `https://wetv.vip/id/play/${id}`,
          });
        }
      }

      if (items.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.empty(`Serial "*${query}*" tidak ditemukan di WeTV.`),
          edit: waitMsg.key,
        });
      }

      let out = `*HASIL PENCARIAN WETV*\n\n`;
      out += `> *Kata Kunci:* ${query}\n\n`;
      items.slice(0, 6).forEach((item, idx) => {
        out += `*${idx + 1}. ${item.title}*\n`;
        if (item.subtitle && item.subtitle !== item.title) {
          out += `   • Info: ${item.subtitle}\n`;
        }
        out += `   • Tautan: ${item.url}\n\n`;
      });

      out += `_Buka tautan untuk menonton langsung di WeTV._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return sock.sendMessage(m.from, {
        text: out.trim(),
        edit: waitMsg.key,
      });
    } catch (e) {
      console.error("[WETV ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Gagal mencari di WeTV: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};
