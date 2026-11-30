import { res } from "../../src/response.js";

export default {
  cmd: ["groupsetting", "setgc", "editinfo"],
  category: "group",
  desc: "Mengatur izin edit info grup (nama, deskripsi, foto grup)",
  exec: async (m, { sock, args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    const action = (args[0] || "").toLowerCase();
    const validActions = {
      locked: "locked",
      kunci: "locked",
      unlocked: "unlocked",
      buka: "unlocked",
      bukakunci: "unlocked",
    };

    const selected = validActions[action];

    if (!selected) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          ["locked", "unlocked"],
          "• locked / kunci: Hanya admin yang dapat mengedit info grup\n• unlocked / buka: Semua peserta dapat mengedit info grup",
          "Pengaturan Izin Edit Info Grup"
        )
      );
    }

    try {
      await sock.groupSettingUpdate(m.from, selected);
      await m.react("✅");
      const desc = selected === "locked" ? "Hanya admin yang dapat mengedit info grup." : "Semua peserta dapat mengedit info grup.";
      return m.reply(res.success(`Setelan edit info grup berhasil diubah:\n> ${desc}`));
    } catch (e) {
      console.error("[GROUPSETTING_ERR]", e);
      await m.react("❌");
      return m.reply(res.error(`Gagal mengubah setelan grup: ${e.message || e}`));
    }
  },
};
