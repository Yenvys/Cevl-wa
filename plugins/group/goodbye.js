import { getGroupSettings, updateGroupSettings } from "../../src/database.js";
import { res } from "../../src/response.js";

export default {
  cmd: ["goodbye", "leave"],
  category: "group",
  desc: "Mengatur notifikasi pesan perpisahan member keluar di grup",
  exec: async (m, { args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const sub = (args[0] || "").toLowerCase();
    const current = getGroupSettings(m.from) || {};

    if (sub === "on" || sub === "off") {
      updateGroupSettings(m.from, "goodbye", sub === "on" ? 1 : 0);
      await m.react("✅");
      return m.reply(res.success(`Notifikasi pesan *GOODBYE* grup telah diubah menjadi: *${sub.toUpperCase()}*`));
    }

    if (sub === "set") {
      const textTemplate = args.slice(1).join(" ");
      if (!textTemplate) {
        return m.reply(
          res.format(
            m.prefix,
            `${command} set <template>`,
            "Sampai jumpa @pushname, terima kasih telah bergabung di @gcname!",
            "Variabel tersedia: @pushname, @gcname",
            "Atur Pesan Perpisahan Member Keluar"
          )
        );
      }
      updateGroupSettings(m.from, "goodbyeText", textTemplate);
      await m.react("✅");
      return m.reply(res.success(`Template pesan *GOODBYE* berhasil diperbarui:\n\n> ${textTemplate}`));
    }

    return m.reply(
      res.format(
        m.prefix,
        command,
        ["on", "off", "set Sampai jumpa @pushname dari @gcname"],
        `Status saat ini: *${current.goodbye ? "ON" : "OFF"}*\nTemplate aktif: ${current.goodbyeText || "Default"}\n\nVariabel yang didukung: @pushname, @gcname`,
        "Pengaturan Notifikasi Goodbye Grup"
      )
    );
  },
};
