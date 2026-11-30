import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

export default {
  cmd: ["whois", "whoislookup", "cekdomain"],
  category: "tools",
  desc: "Melihat informasi kepemilikan, registrar, dan masa aktif domain web",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "google.com",
          "Ketik nama domain yang ingin diperiksa.",
          "WHOIS Domain Lookup"
        )
      );
    }

    const domain = text.trim().replace(/^https?:\/\//i, "").split("/")[0];
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const apiUrl = getKyzzzUrl("/api/tools/whois", { domain });
      const { data } = await axios.get(apiUrl, { timeout: 35000 });

      const result = data.result || data.data || data;
      if (!result || !result.domain) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(`❌ Informasi WHOIS untuk domain *"${domain}"* tidak ditemukan.`);
      }

      let out = `🌐 *WHOIS DOMAIN INFORMATION*\n\n`;
      out += `• *Domain:* ${result.domain || result.queried_domain}\n`;
      out += `• *Registrar:* ${result.registrar || "-"}\n`;
      out += `• *Tanggal Dibuat:* ${result.created || "-"}\n`;
      out += `• *Tanggal Kedaluwarsa:* ${result.expires || "-"}\n`;
      out += `• *Update Terakhir:* ${result.updated || "-"}\n`;
      out += `• *Status:* ${Array.isArray(result.status) ? result.status.slice(0, 2).join(", ") : result.status || "-"}\n`;

      const ns = result.nameservers || result.name_servers;
      if (Array.isArray(ns) && ns.length > 0) {
        out += `• *Nameservers:*\n  ${ns.slice(0, 4).join("\n  ")}\n`;
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(out.trim());
    } catch (e) {
      console.error("[WHOIS ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengambil data WHOIS: ${e.response?.data?.message || e.message}`));
    }
  },
};
