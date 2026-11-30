import { getGroupSettings, updateGroupSettings } from "../../src/database.js";
import { res } from "../../src/response.js";

export default {
  cmd: ["welcome"],
  category: "group",
  desc: "Mengatur notifikasi pesan sambutan member baru di grup",
  exec: async (m, { args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const sub = (args[0] || "").toLowerCase();
    const current = getGroupSettings(m.from) || {};

    if (sub === "on" || sub === "off") {
      updateGroupSettings(m.from, "welcome", sub === "on" ? 1 : 0);
      await m.react("✅");
      return m.reply(res.success(`Notifikasi pesan *WELCOME* grup telah diubah menjadi: *${sub.toUpperCase()}*`));
    }

    if (sub === "set") {
      const textTemplate = args.slice(1).join(" ");
      if (!textTemplate) {
        return m.reply(
          res.format(
            m.prefix,
            `${command} set <template>`,
            "Selamat Datang @pushname di grup @gcname!",
            "Variabel tersedia: @pushname, @gcname, @desc",
            "Atur Pesan Sambutan Member Baru"
          )
        );
      }
      updateGroupSettings(m.from, "welcomeText", textTemplate);
      await m.react("✅");
      return m.reply(res.success(`Template pesan *WELCOME* berhasil diperbarui:\n\n> ${textTemplate}`));
    }

    return m.reply(
      res.format(
        m.prefix,
        command,
        ["on", "off", "set Selamat Datang @pushname di @gcname"],
        `Status saat ini: *${current.welcome ? "ON" : "OFF"}*\nTemplate aktif: ${current.welcomeText || "Default"}\n\nVariabel yang didukung: @pushname, @gcname, @desc`,
        "Pengaturan Notifikasi Welcome Grup"
      )
    );
  },
};
