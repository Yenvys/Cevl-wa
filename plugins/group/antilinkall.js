import { getGroupSettings, updateGroupSettings } from "../../src/database.js";
import { res } from "../../src/response.js";
import { config } from "../../config.js";

export default {
  cmd: ["antilinkall", "antilinkany"],
  category: "group",
  desc: "Mengaktifkan atau menonaktifkan proteksi semua tautan web/internet di grup",
  exec: async (m, { args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const isEnable = (args[0] || "").toLowerCase();
    const group = getGroupSettings(m.from);
    const current = Boolean(group.antilinkall);
    const botName = config.botName || "Cevl";

    if (isEnable === "on" || isEnable === "enable" || isEnable === "1") {
      if (current) return m.reply("Fitur *Anti Link All* sudah aktif di grup ini sebelumnya.");
      updateGroupSettings(m.from, "antilinkall", 1);
      return m.reply([
        "╭─── ୨୧ ANTI LINK ALL WEB ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა proteksi seluruh link web!",
        "╰───────────────────────────────╯",
        "",
        "✅ Fitur *Anti Link All* berhasil *DIAKTIFKAN*.",
        "Semua tautan web (http/https/t.me/dll) dari member non-admin akan otomatis dihapus.",
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    }

    if (isEnable === "off" || isEnable === "disable" || isEnable === "0") {
      if (!current) return m.reply("Fitur *Anti Link All* sudah nonaktif di grup ini sebelumnya.");
      updateGroupSettings(m.from, "antilinkall", 0);
      return m.reply([
        "╭─── ୨୧ ANTI LINK ALL WEB ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა proteksi dinonaktifkan!",
        "╰───────────────────────────────╯",
        "",
        "❌ Fitur *Anti Link All* berhasil *DINONAKTIFKAN*.",
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    }

    return m.reply([
      "╭─── ୨୧ ANTI LINK ALL WEB ୨୧ ───╮",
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

  before: async (m, { sock, isAdmin, isBotAdmin, isOwner }) => {
    if (!m.isGroup || m.fromMe || !m.text) return;
    const settings = getGroupSettings(m.from);
    if (!settings.antilinkall) return;
    if (isAdmin || isOwner) return;

    const rawText = m.text.trim();
    const linkRegex = /(https?:\/\/[^\s]+)|(t\.me\/[A-Za-z0-9_]+)/i;
    if (!linkRegex.test(rawText)) return;

    const senderNum = (m.sender || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");
    const botName = config.botName || "Cevl";

    if (isBotAdmin) {
      try {
        await sock.sendMessage(m.from, { delete: m.key });
      } catch {}
    }

    const warningMsg = [
      "╭─── ୨୧ PERINGATAN ANTI LINK ALL ୨୧ ───╮",
      "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა tautan web dilarang!",
      "╰──────────────────────────────────────╯",
      "",
      `⚠️ Peringatan untuk @${senderNum}!`,
      "Dilarang menyebarkan tautan web di grup ini saat proteksi Anti Link All aktif.",
      "",
      "──────── ୨୧ ────────",
      `© ${botName}`,
    ].join("\n");

    await m.reply(warningMsg, { mentions: [m.sender] });
    return true;
  },
};
