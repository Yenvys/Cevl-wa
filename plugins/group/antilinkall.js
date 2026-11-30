import { getGroupSettings, updateGroupSettings } from "../../src/database.js";
import { res } from "../../src/response.js";

export default {
  cmd: ["antilinkall", "antilinkany"],
  category: "group",
  desc: "Mengaktifkan atau menonaktifkan proteksi seluruh tautan web/internet di grup",
  exec: async (m, { args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const isEnable = (args[0] || "").toLowerCase();
    const group = getGroupSettings(m.from);
    const current = Boolean(group.antilinkall);

    if (isEnable === "on" || isEnable === "enable" || isEnable === "1") {
      if (current) return m.reply(res.warn("Fitur *Anti-Link All* sudah aktif di grup ini sebelumnya."));
      updateGroupSettings(m.from, "antilinkall", 1);
      return m.reply(
        res.success(
          "Fitur *Anti-Link All* berhasil diaktifkan.\n> Seluruh tautan website (http, https, t.me, dll) akan otomatis dihapus jika dikirim member."
        )
      );
    }

    if (isEnable === "off" || isEnable === "disable" || isEnable === "0") {
      if (!current) return m.reply(res.warn("Fitur *Anti-Link All* sudah nonaktif di grup ini sebelumnya."));
      updateGroupSettings(m.from, "antilinkall", 0);
      return m.reply(res.success("Fitur *Anti-Link All* berhasil dinonaktifkan."));
    }

    return m.reply(
      res.format(
        m.prefix,
        command,
        ["on", "off"],
        `Status saat ini: *${current ? "AKTIF" : "NONAKTIF"}*`,
        "Sistem proteksi pencegahan penyebaran segala jenis tautan internet"
      )
    );
  },

  before: async (m, { sock, isAdmin, isBotAdmin, isOwner }) => {
    if (!m.isGroup || m.fromMe || !m.text) return;
    const settings = getGroupSettings(m.from);
    if (!settings.antilinkall) return;
    if (isAdmin || isOwner) return;

    const rawText = m.text.trim();
    const linkRegex = /(https?:\/\/[^\s]+)|(t\.me\/[A-Za-z0-9_]+)/i;
    if (!linkRegex.test(rawText)) return;

    const senderNum = (m.sender || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");

    if (isBotAdmin) {
      try {
        await sock.sendMessage(m.from, { delete: m.key });
      } catch {}
    }

    const warningMsg = [
      "⚠️ *PERINGATAN ANTI-LINK ALL*",
      `> Terdeteksi penyebaran tautan web dari @${senderNum}.`,
      "",
      isBotAdmin
        ? "Tautan telah dihapus otomatis oleh sistem proteksi grup."
        : "Jadikan bot sebagai admin grup agar tautan dapat dihapus otomatis.",
    ].join("\n");

    await m.reply(warningMsg, { mentions: [m.sender] });
    return true;
  },
};
