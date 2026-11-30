import { res } from "../../src/response.js";
import { config } from "../../config.js";

export default {
  cmd: ["setnamegc", "setnamagc", "setsubject"],
  category: "group",
  desc: "Mengubah subjek / nama grup WhatsApp",
  exec: async (m, { sock, text, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    const input = (text || "").trim();
    const botName = config.botName || "Cevl";

    if (!input) {
      return m.reply([
        "╭─── ୨୧ UBAH NAMA GRUP ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა update subjek grup!",
        "╰────────────────────────────╯",
        "",
        `• Penggunaan: *${m.prefix + command} <nama baru>*`,
        `• Contoh: *${m.prefix + command} Komunitas Bot Cevl*`,
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    }

    if (input.length > 100) {
      return m.reply(res.warn("Nama grup maksimal 100 karakter!"));
    }

    try {
      await sock.groupUpdateSubject(m.from, input);
      return m.reply([
        "╭─── ୨୧ UBAH NAMA GRUP ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა nama grup diperbarui!",
        "╰────────────────────────────╯",
        "",
        `✅ Berhasil mengubah nama grup menjadi:`,
        `*${input}*`,
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    } catch (e) {
      return m.reply(res.error(`Gagal mengubah nama grup: ${e.message || e}`));
    }
  },
};
