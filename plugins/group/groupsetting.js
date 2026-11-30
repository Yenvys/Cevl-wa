import { res } from "../../src/response.js";

export default {
  cmd: ["groupsetting", "setgc", "grupedit"],
  category: "group",
  desc: "Mengatur setelan izin pesan atau edit info di grup",
  exec: async (m, { sock, args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    const action = (args[0] || "").toLowerCase();
    const validActions = {
      announce: "announcement",
      tutup: "announcement",
      close: "announcement",
      not_announce: "not_announcement",
      buka: "not_announcement",
      open: "not_announcement",
      locked: "locked",
      kunci: "locked",
      unlocked: "unlocked",
      bukakunci: "unlocked",
    };

    const selected = validActions[action];

    if (!selected) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          ["announce", "not_announce", "locked", "unlocked"],
          "• announce / tutup: Hanya admin kirim pesan\n• not_announce / buka: Semua member kirim pesan\n• locked / kunci: Hanya admin edit info grup\n• unlocked: Semua member edit info grup",
          "Pengaturan Akses dan Izin Grup"
        )
      );
    }

    try {
      if (selected === "announcement" || selected === "not_announcement") {
        await sock.groupSettingUpdate(m.from, selected);
        const desc = selected === "announcement" ? "Hanya admin yang dapat mengirim pesan." : "Semua member dapat mengirim pesan.";
        return m.reply(res.success(`Setelan obrolan grup berhasil diubah:\n> ${desc}`));
      } else {
        await sock.groupSettingUpdate(m.from, selected);
        const desc = selected === "locked" ? "Hanya admin yang dapat mengedit info grup." : "Semua member dapat mengedit info grup.";
        return m.reply(res.success(`Setelan info grup berhasil diubah:\n> ${desc}`));
      }
    } catch (e) {
      return m.reply(res.error(`Gagal mengubah setelan grup: ${e.message || e}`));
    }
  },
};
