import axios from "axios";
import { res } from "../../src/response.js";

export default {
  cmd: ["trackipv2", "trackip2", "lacakip2"],
  category: "tools",
  desc: "Melacak detail keamanan dan ASN alamat IP (Engine v2)",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "8.8.8.8",
          "Ketik alamat IP publik yang ingin dicek via Engine v2.",
          "Track IP v2 (Security & ASN)"
        )
      );
    }

    const ipTarget = text.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const { data } = await axios.get(`https://ipwhois.app/json/${ipTarget}`, { timeout: 10000 });

      if (data.success === false) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal: ${data.message || "IP tidak valid"}`));
      }

      const textOutput = [
        "🛡️ *DETAIL IP LOOKUP V2 (SECURITY & ASN)*",
        "",
        `• *IP:* \`${data.ip || ipTarget}\``,
        `• *Tipe:* ${data.type || "IPv4"}`,
        `• *Negara:* ${data.country || "-"} (${data.country_code || "-"})`,
        `• *Ibukota:* ${data.country_capital || "-"}`,
        `• *Provinsi / Kota:* ${data.region || "-"} / ${data.city || "-"}`,
        `• *Koordinat:* Lat ${data.latitude}, Lon ${data.longitude}`,
        `• *ISP:* ${data.isp || "-"}`,
        `• *Organisasi:* ${data.org || "-"}`,
        `• *ASN:* ${data.asn || "-"}`,
        `• *Mata Uang:* ${data.currency || "-"} (${data.currency_symbol || ""})`,
        `• *Maps:* https://www.google.com/maps?q=${data.latitude},${data.longitude}`,
      ].join("\n");

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(textOutput);
    } catch (err) {
      console.error("[TRACK IP V2 ERROR]", err.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Terjadi kesalahan: ${err.message}`));
    }
  },
};
