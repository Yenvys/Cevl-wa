import { res } from "../../src/response.js";

export default {
  cmd: ["setnamegc", "setnamagc", "setsubject"],
  category: "group",
  desc: "Mengubah subjek / nama grup WhatsApp",
  exec: async (m, { sock, text, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    const input = (text || "").trim();

    if (!input) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "Komunitas Cevl Official",
          "Ketik nama atau subjek baru untuk grup.",
          "Ubah Nama / Subjek Grup"
        )
      );
    }

    if (input.length > 100) {
      return m.reply(res.warn("Nama grup maksimal 100 karakter!"));
    }

    try {
      await sock.groupUpdateSubject(m.from, input);
      return m.reply(res.success(`Nama grup berhasil diperbarui menjadi:\n> *${input}*`));
    } catch (e) {
      return m.reply(res.error(`Gagal mengubah nama grup: ${e.message || e}`));
    }
  },
};
