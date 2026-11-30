import { res } from "../../src/response.js";

export default {
  cmd: ["open", "buka"],
  category: "group",
  desc: "Membuka grup agar semua peserta dapat mengirim pesan",
  exec: async (m, { sock }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    try {
      await sock.groupSettingUpdate(m.from, "not_announcement");
      await m.react("🔓");
      return m.reply(res.success("Obrolan grup dibuka. Semua peserta sekarang dapat mengirim pesan."));
    } catch (e) {
      console.error("[OPEN_GC_ERR]", e);
      await m.react("❌");
      return m.reply(res.error(`Gagal membuka grup: ${e.message || e}`));
    }
  },
};
