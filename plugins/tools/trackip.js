import axios from "axios";
import { res } from "../../src/response.js";

export default {
  cmd: ["trackip", "lacakip"],
  category: "tools",
  desc: "Melacak lokasi geografis dan data teknis alamat IP dari berbagai server",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "103.217.224.106",
          "Ketik alamat IP yang ingin dilacak.",
          "Track IP Geolocation"
        )
      );
    }

    const ipTarget = text.trim();
    const isIP = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(ipTarget);
    if (!isIP) return m.reply(res.warn("Format IP tidak valid! Masukkan IPv4 standar (contoh: 8.8.8.8)"));

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    await m.reply("⏳ Melacak IP dari server geolokasi...");

    try {
      const [ipwho, ipapi, ipapi2] = await Promise.allSettled([
        axios.get(`https://ipwho.is/${ipTarget}`, { timeout: 8000 }),
        axios.get(`https://ipapi.co/${ipTarget}/json`, { timeout: 8000 }),
        axios.get(`http://ip-api.com/json/${ipTarget}`, { timeout: 8000 }),
      ]);

      const d1 = ipwho.status === "fulfilled" ? ipwho.value.data : {};
      const d2 = ipapi.status === "fulfilled" ? ipapi.value.data : {};
      const d3 = ipapi2.status === "fulfilled" ? ipapi2.value.data : {};

      const result = {
        ip: d1.ip || d2.ip || d3.query || ipTarget,
        country: d1.country || d2.country_name || d3.country || "-",
        city: d1.city || d2.city || d3.city || "-",
        region: d1.region || d2.region || d3.regionName || "-",
        latitude: d1.latitude || d2.latitude || d3.lat || "-",
        longitude: d1.longitude || d2.longitude || d3.lon || "-",
        isp: d1.connection?.isp || d2.org || d3.isp || "-",
        org: d1.connection?.org || d2.org || d3.org || "-",
        timezone: d1.timezone?.id || d2.timezone || d3.timezone || "-",
        postal: d1.postal || d2.postal || d3.zip || "-",
      };

      const mapLink = `https://www.openstreetmap.org/?mlat=${result.latitude}&mlon=${result.longitude}&zoom=12`;

      const caption = [
        "🌐 *HASIL TRACK IP GEOLOCATION*",
        "",
        `• *IP:* \`${result.ip}\``,
        `• *Negara:* ${result.country}`,
        `• *Wilayah:* ${result.region}`,
        `• *Kota:* ${result.city} (${result.postal})`,
        `• *Koordinat:* Lat ${result.latitude}, Lon ${result.longitude}`,
        `• *ISP / Org:* ${result.isp} / ${result.org}`,
        `• *Zona Waktu:* ${result.timezone}`,
        `• *Peta:* ${mapLink}`,
      ].join("\n");

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(caption);
    } catch (err) {
      console.error("[TRACK IP ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal melacak IP: ${err.message}`));
    }
  },
};
