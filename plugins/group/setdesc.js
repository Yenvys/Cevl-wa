import { res } from "../../src/response.js";
import { config } from "../../config.js";

export default {
  cmd: ["setdesc", "setdesk", "setdescription"],
  category: "group",
  desc: "Mengubah deskripsi grup WhatsApp",
  exec: async (m, { sock, text, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    const input = (text || "").trim();
    const botName = config.botName || "Cevl";

    if (!input) {
      return m.reply([
        "╭─── ୨୧ UBAH DESKRIPSI GRUP ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა update info deskripsi!",
        "╰──────────────────────────────────╯",
        "",
        `• Penggunaan: *${m.prefix + command} <deskripsi baru>*`,
        `• Contoh: *${m.prefix + command} Selamat datang di grup kami, patuhi peraturan!*`,
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    }

    try {
      await sock.groupUpdateDescription(m.from, input);
      return m.reply([
        "╭─── ୨୧ UBAH DESKRIPSI GRUP ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა deskripsi diperbarui!",
        "╰──────────────────────────────────╯",
        "",
        "✅ Berhasil memperbarui deskripsi grup!",
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    } catch (e) {
      return m.reply(res.error(`Gagal memperbarui deskripsi grup: ${e.message || e}`));
    }
  },
};
