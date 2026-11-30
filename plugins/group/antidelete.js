import { getGroupSettings, updateGroupSettings } from "../../src/database.js";
import { res } from "../../src/response.js";
import { config } from "../../config.js";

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
    const botName = config.botName || "Cevl";

    if (isEnable === "on" || isEnable === "enable" || isEnable === "1") {
      if (current) return m.reply("Fitur *Anti Delete* sudah aktif di grup ini sebelumnya.");
      updateGroupSettings(m.from, "antidelete", 1);
      return m.reply([
        "╭─── ୨୧ ANTI DELETE PESAN ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა lacak pesan yang ditarik!",
        "╰───────────────────────────────╯",
        "",
        "✅ Fitur *Anti Delete* berhasil *DIAKTIFKAN*.",
        "Pesan yang ditarik/dihapus oleh member lain akan otomatis dikirim ulang oleh bot.",
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    }

    if (isEnable === "off" || isEnable === "disable" || isEnable === "0") {
      if (!current) return m.reply("Fitur *Anti Delete* sudah nonaktif di grup ini sebelumnya.");
      updateGroupSettings(m.from, "antidelete", 0);
      return m.reply([
        "╭─── ୨୧ ANTI DELETE PESAN ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა pelacakan dinonaktifkan!",
        "╰───────────────────────────────╯",
        "",
        "❌ Fitur *Anti Delete* berhasil *DINONAKTIFKAN*.",
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    }

    return m.reply([
      "╭─── ୨୧ ANTI DELETE PESAN ୨୧ ───╮",
      "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა status & panduan fitur!",
      "╰───────────────────────────────╯",
      "",
      `• Status Saat Ini : *${current ? "🟢 AKTIF" : "🔴 NONAKTIF"}*`,
      `• Perintah Aktifkan : *${m.prefix + command} on*`,
      `• Perintah Matikan  : *${m.prefix + command} off*`,
      "",
      "──────── ୨୧ ────────",
      `© ${botName}`,
    ].join("\n"));
  },
};
