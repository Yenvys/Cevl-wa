import { res } from "../../src/response.js";

export default {
  cmd: ["setbio", "setstatus", "setstatusbot", "setbiobot"],
  category: "owner",
  desc: "Mengubah status / bio profil WhatsApp bot",
  exec: async (m, { sock, text, query, args, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const input = (query || text || args?.join(" ") || m.query || (m.quoted ? m.quoted.text : "") || "").trim();
    if (!input) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "Bot WhatsApp Multi-Device Aktif 24/7",
          "Masukkan teks bio / status baru untuk profil bot.",
          "Ubah Bio / Status Profil Bot"
        )
      );
    }

    try {
      await sock.updateProfileStatus(input);
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(res.success(`Bio / Status WhatsApp bot berhasil diubah menjadi:\n> "${input}"`));
    } catch (e) {
      console.error("[SETBIO ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengubah bio bot: ${e.message || e}`));
    }
  },
};
