import { res } from "../../src/response.js";

export default {
  cmd: ["close", "tutup"],
  category: "group",
  desc: "Menutup grup agar hanya admin yang dapat mengirim pesan",
  exec: async (m, { sock }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    try {
      await sock.groupSettingUpdate(m.from, "announcement");
      await m.react("🔒");
      return m.reply(res.success("Obrolan grup ditutup. Hanya admin yang dapat mengirim pesan."));
    } catch (e) {
      console.error("[CLOSE_GC_ERR]", e);
      await m.react("❌");
      return m.reply(res.error(`Gagal menutup grup: ${e.message || e}`));
    }
  },
};
