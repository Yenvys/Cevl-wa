import axios from "axios";
import { res } from "../../src/response.js";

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

    const domain = text.trim().replace(/^https?:\/\//i, "").split("/")[0].toLowerCase();
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const { data } = await axios.get(`https://rdap.org/domain/${domain}`, { timeout: 15000 });

      if (!data || (!data.ldhName && !data.handle)) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Informasi WHOIS untuk domain *"${domain}"* tidak ditemukan.`));
      }

      const registrarObj = data.entities?.find((e) => e.roles?.includes("registrar"));
      const registrar =
        registrarObj?.vcardArray?.[1]?.find((v) => v[0] === "fn")?.[3] ||
        registrarObj?.handle ||
        "-";

      const registrationEvent = data.events?.find((e) => e.eventAction === "registration")?.eventDate;
      const expirationEvent = data.events?.find((e) => e.eventAction === "expiration")?.eventDate;
      const lastChangedEvent = data.events?.find((e) => e.eventAction === "last changed")?.eventDate;

      const created = registrationEvent ? new Date(registrationEvent).toLocaleDateString("id-ID") : "-";
      const expires = expirationEvent ? new Date(expirationEvent).toLocaleDateString("id-ID") : "-";
      const updated = lastChangedEvent ? new Date(lastChangedEvent).toLocaleDateString("id-ID") : "-";

      const nameservers = data.nameservers?.map((ns) => ns.ldhName) || [];
      const statusList = Array.isArray(data.status) ? data.status.slice(0, 3).join(", ") : "-";

      let out = `🌐 *WHOIS DOMAIN INFORMATION*\n\n`;
      out += `• *Domain:* ${data.ldhName || domain}\n`;
      out += `• *Registrar:* ${registrar}\n`;
      out += `• *Tanggal Dibuat:* ${created}\n`;
      out += `• *Kedaluwarsa:* ${expires}\n`;
      out += `• *Update Terakhir:* ${updated}\n`;
      out += `• *Status:* ${statusList}\n`;

      if (nameservers.length > 0) {
        out += `• *Nameservers:*\n  ${nameservers.slice(0, 4).join("\n  ")}\n`;
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(out.trim());
    } catch (e) {
      console.error("[WHOIS ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mendapatkan informasi domain: ${e.message}`));
    }
  },
};
