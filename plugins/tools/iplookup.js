import axios from "axios";
import { res } from "../../src/response.js";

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
      let data = null;
      try {
        const { data: resp } = await axios.get(`http://ip-api.com/json/${ip}`, { timeout: 10000 });
        if (resp && resp.status === "success") data = resp;
      } catch {}

      if (!data) {
        const { data: resp2 } = await axios.get(`https://ipwho.is/${ip}`, { timeout: 10000 });
        if (resp2 && resp2.success !== false) {
          data = {
            query: resp2.ip,
            country: resp2.country,
            countryCode: resp2.country_code,
            regionName: resp2.region,
            city: resp2.city,
            zip: resp2.postal,
            lat: resp2.latitude,
            lon: resp2.longitude,
            timezone: resp2.timezone?.id,
            isp: resp2.connection?.isp,
            org: resp2.connection?.org,
            as: resp2.connection?.asn ? `AS${resp2.connection.asn} ${resp2.connection.org || ""}` : "-",
          };
        }
      }

      if (!data) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Informasi IP *"${ip}"* tidak ditemukan atau IP tidak valid.`));
      }

      let caption = `🌐 *HASIL IP LOOKUP*\n\n`;
      caption += `• *IP Address:* \`${data.query || ip}\`\n`;
      caption += `• *Negara:* ${data.country || "-"} (${data.countryCode || "-"})\n`;
      caption += `• *Wilayah:* ${data.regionName || "-"}\n`;
      caption += `• *Kota:* ${data.city || "-"}\n`;
      caption += `• *Kode Pos:* ${data.zip || "-"}\n`;
      caption += `• *Koordinat:* Lat ${data.lat ?? "-"}, Lon ${data.lon ?? "-"}\n`;
      caption += `• *Zona Waktu:* ${data.timezone || "-"}\n`;
      caption += `• *ISP:* ${data.isp || "-"}\n`;
      caption += `• *Organisasi:* ${data.org || "-"}\n`;
      caption += `• *AS / Jaringan:* ${data.as || "-"}\n`;
      caption += `• *Maps:* https://www.google.com/maps?q=${data.lat},${data.lon}\n\n`;
      caption += `_Pemeriksaan IP selesai!_`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(caption.trim());
    } catch (e) {
      console.error("[IP LOOKUP ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal melakukan lookup IP: ${e.message}`));
    }
  },
};
