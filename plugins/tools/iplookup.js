import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

export default {
  cmd: ["iplookup", "cekip", "ipinfo", "whoisip"],
  category: "tools",
  desc: "Mengecek informasi detail lokasi dan provider alamat IP",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "1.1.1.1",
          "Ketik alamat IP publik yang ingin dicek.",
          "IP Lookup & Info Geolocation"
        )
      );
    }

    const ip = text.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const apiUrl = getKyzzzUrl("/api/tools/ip-lookup", { ip });
      const { data: resp } = await axios.get(apiUrl, { timeout: 20000 });

      if (!resp || !resp.status || !resp.result) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(`❌ Informasi IP *"${ip}"* tidak ditemukan.`);
      }

      const data = resp.result;
      let caption = `🌐 *HASIL IP LOOKUP*\n\n`;
      caption += `• *IP Address:* ${data.ip || ip}\n`;
      caption += `• *Negara:* ${data.country || "-"} (${data.country_code || "-"})\n`;
      caption += `• *Wilayah:* ${data.region || "-"}\n`;
      caption += `• *Kota:* ${data.city || "-"}\n`;
      caption += `• *Kode Pos:* ${data.zip || "-"}\n`;
      caption += `• *Koordinat:* Lat ${data.latitude ?? "-"}, Lon ${data.longitude ?? "-"}\n`;
      caption += `• *Zona Waktu:* ${data.timezone || "-"}\n`;
      caption += `• *ISP:* ${data.isp || "-"}\n`;
      caption += `• *Organisasi:* ${data.org || "-"}\n`;
      caption += `• *AS:* ${data.as || "-"}\n\n`;
      caption += `_Pemeriksaan IP selesai!_`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(caption.trim());
    } catch (e) {
      console.error("[IP LOOKUP ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal memeriksa IP: ${e.response?.data?.message || e.message}`));
    }
  },
};
