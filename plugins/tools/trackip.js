import axios from "axios";
import { res } from "../../src/response.js";

export default {
  cmd: ["trackip", "lacakip"],
  category: "tools",
  desc: "Melacak lokasi geografis dan data teknis alamat IP",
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

    const ipTarget = text.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const { data } = await axios.get(`https://ipwho.is/${ipTarget}`, { timeout: 10000 });

      if (data.success === false) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(data.message || "Alamat IP tidak valid atau tidak ditemukan."));
      }

      const out = [
        "🌐 *PELACAKAN GEOLOKASI IP*",
        "",
        `• *IP:* \`${data.ip || ipTarget}\``,
        `• *Tipe:* ${data.type || "IPv4"}`,
        `• *Negara:* ${data.country || "-"} (${data.country_code || "-"})`,
        `• *Wilayah:* ${data.region || "-"}`,
        `• *Kota:* ${data.city || "-"}`,
        `• *Kode Pos:* ${data.postal || "-"}`,
        `• *Koordinat:* Lat ${data.latitude}, Lon ${data.longitude}`,
        `• *ISP:* ${data.connection?.isp || "-"}`,
        `• *Organisasi:* ${data.connection?.org || "-"}`,
        `• *ASN:* AS${data.connection?.asn || "-"}`,
        `• *Zona Waktu:* ${data.timezone?.id || "-"} (${data.timezone?.utc || ""})`,
        `• *Google Maps:* https://www.google.com/maps?q=${data.latitude},${data.longitude}`,
      ].join("\n");

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(out);
    } catch (err) {
      console.error("[TRACK IP ERROR]", err.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal melacak IP: ${err.message}`));
    }
  },
};
