import { res } from "../../src/response.js";
import { config } from "../../config.js";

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
    const botName = config.botName || "Cevl";

    if (!selected) {
      return m.reply([
        "╭─── ୨୧ SETTING GRUP ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა pengaturan grup!",
        "╰──────────────────────────╯",
        "",
        "Pilih pengaturan yang ingin diubah:",
        `• *${m.prefix + command} announce* (Hanya admin kirim pesan)`,
        `• *${m.prefix + command} not_announce* (Semua peserta kirim pesan)`,
        `• *${m.prefix + command} locked* (Hanya admin edit info grup)`,
        `• *${m.prefix + command} unlocked* (Semua peserta edit info grup)`,
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    }

    try {
      if (selected === "announcement" || selected === "not_announcement") {
        await sock.groupSettingUpdate(m.from, selected);
        const desc = selected === "announcement" ? "Hanya admin yang dapat mengirim pesan." : "Semua peserta dapat mengirim pesan.";
        return m.reply(`✅ Berhasil mengubah setelan chat: *${desc}*`);
      } else {
        await sock.groupSettingUpdate(m.from, selected);
        const desc = selected === "locked" ? "Hanya admin yang dapat mengedit info grup." : "Semua peserta dapat mengedit info grup.";
        return m.reply(`✅ Berhasil mengubah setelan info grup: *${desc}*`);
      }
    } catch (e) {
      return m.reply(res.error(`Gagal mengubah setelan grup: ${e.message || e}`));
    }
  },
};
