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
    const waitMsg = await m.reply("_Memeriksa informasi alamat IP..._");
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
        return sock.sendMessage(m.from, {
          text: res.error(`Informasi IP *"${ip}"* tidak ditemukan atau IP tidak valid.`),
          edit: waitMsg.key,
        });
      }

      let caption = `*INFORMASI ALAMAT IP*\n\n`;
      caption += `> *IP Address:* \`${data.query || ip}\`\n`;
      caption += `> *Negara:* ${data.country || "-"} (${data.countryCode || "-"})\n`;
      caption += `> *Wilayah:* ${data.regionName || "-"}\n`;
      caption += `> *Kota:* ${data.city || "-"}\n`;
      if (data.zip) caption += `> *Kode Pos:* ${data.zip}\n`;
      if (data.lat && data.lon) caption += `> *Koordinat:* ${data.lat}, ${data.lon}\n`;
      if (data.timezone) caption += `> *Zona Waktu:* ${data.timezone}\n`;
      if (data.isp) caption += `> *ISP:* ${data.isp}\n`;
      if (data.org) caption += `> *Organisasi:* ${data.org}\n`;
      if (data.as && data.as !== "-") caption += `> *ASN:* ${data.as}\n`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return sock.sendMessage(m.from, {
        text: caption.trim(),
        edit: waitMsg.key,
      });
    } catch (e) {
      console.error("[IPLOOKUP ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Gagal mengecek IP: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};
