import { getGroupSettings, updateGroupSettings } from "../../src/database.js";
import { res } from "../../src/response.js";

export default {
  cmd: ["antidelete", "antitarik"],
  category: "group",
  desc: "Mengaktifkan atau menonaktifkan fitur pelacak pesan terhapus/ditarik",
  exec: async (m, { args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const isEnable = (args[0] || "").toLowerCase();
    const group = getGroupSettings(m.from);
    const current = Boolean(group.antidelete);

    if (isEnable === "on" || isEnable === "enable" || isEnable === "1") {
      if (current) return m.reply(res.warn("Fitur *Anti-Delete* sudah aktif di grup ini sebelumnya."));
      updateGroupSettings(m.from, "antidelete", 1);
      return m.reply(
        res.success(
          "Fitur *Anti-Delete* berhasil diaktifkan.\n> Pesan yang ditarik oleh member akan otomatis dikirim ulang oleh bot."
        )
      );
    }

    if (isEnable === "off" || isEnable === "disable" || isEnable === "0") {
      if (!current) return m.reply(res.warn("Fitur *Anti-Delete* sudah nonaktif di grup ini sebelumnya."));
      updateGroupSettings(m.from, "antidelete", 0);
      return m.reply(res.success("Fitur *Anti-Delete* berhasil dinonaktifkan."));
    }

    return m.reply(
      res.format(
        m.prefix,
        command,
        ["on", "off"],
        `Status saat ini: *${current ? "AKTIF" : "NONAKTIF"}*`,
        "Sistem proteksi dan pemulihan pesan yang ditarik/dihapus member grup"
      )
    );
  },
};
