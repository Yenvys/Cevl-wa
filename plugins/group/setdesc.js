import { res } from "../../src/response.js";

export default {
  cmd: ["setdesc", "setdesk", "setdescription"],
  category: "group",
  desc: "Mengubah deskripsi grup WhatsApp",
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
          "Selamat datang di grup kami, harap patuhi peraturan dan jaga ketertiban!",
          "Ketik deskripsi baru untuk grup.",
          "Ubah Deskripsi Grup"
        )
      );
    }

    try {
      await sock.groupUpdateDescription(m.from, input);
      return m.reply(res.success("Deskripsi grup berhasil diperbarui."));
    } catch (e) {
      return m.reply(res.error(`Gagal memperbarui deskripsi grup: ${e.message || e}`));
    }
  },
};
