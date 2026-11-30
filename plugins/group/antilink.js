import { getGroupSettings, updateGroupSettings } from "../../src/database.js";
import { res } from "../../src/response.js";
import { config } from "../../config.js";

export default {
  cmd: ["antilink", "antilinkwa"],
  category: "group",
  desc: "Mengaktifkan atau menonaktifkan proteksi link WhatsApp di grup",
  exec: async (m, { args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const isEnable = (args[0] || "").toLowerCase();
    const group = getGroupSettings(m.from);
    const current = Boolean(group.antilink);
    const botName = config.botName || "Cevl";

    if (isEnable === "on" || isEnable === "enable" || isEnable === "1") {
      if (current) return m.reply("Fitur *Anti Link WhatsApp* sudah aktif di grup ini sebelumnya.");
      updateGroupSettings(m.from, "antilink", 1);
      return m.reply([
        "╭─── ୨୧ ANTI LINK WHATSAPP ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა proteksi link grup aktif!",
        "╰────────────────────────────────╯",
        "",
        "✅ Fitur *Anti Link WhatsApp* berhasil *DIAKTIFKAN*.",
        "Setiap tautan grup WhatsApp selain grup ini yang dikirim oleh non-admin akan otomatis dihapus.",
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    }

    if (isEnable === "off" || isEnable === "disable" || isEnable === "0") {
      if (!current) return m.reply("Fitur *Anti Link WhatsApp* sudah nonaktif di grup ini sebelumnya.");
      updateGroupSettings(m.from, "antilink", 0);
      return m.reply([
        "╭─── ୨୧ ANTI LINK WHATSAPP ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა proteksi dinonaktifkan!",
        "╰────────────────────────────────╯",
        "",
        "❌ Fitur *Anti Link WhatsApp* berhasil *DINONAKTIFKAN*.",
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    }

    return m.reply([
      "╭─── ୨୧ ANTI LINK WHATSAPP ୨୧ ───╮",
      "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა status & panduan fitur!",
      "╰────────────────────────────────╯",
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
    if (!settings.antilink) return;
    if (isAdmin || isOwner) return;

    const rawText = m.text.trim();
    const waLinkRegex = /chat\.whatsapp\.com\/([A-Za-z0-9]+)/i;
    const match = rawText.match(waLinkRegex);
    if (!match) return;

    try {
      const inviteCode = await sock.groupInviteCode(m.from).catch(() => null);
      if (match[1] === inviteCode) return; // Ignore link ke grup ini sendiri
    } catch {}

    const senderNum = (m.sender || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");
    const botName = config.botName || "Cevl";

    if (isBotAdmin) {
      try {
        await sock.sendMessage(m.from, { delete: m.key });
      } catch {}
    }

    const warningMsg = [
      "╭─── ୨୧ PERINGATAN ANTI LINK ୨୧ ───╮",
      "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა pelanggaran link terdeteksi!",
      "╰──────────────────────────────────╯",
      "",
      `⚠️ Peringatan untuk @${senderNum}!`,
      "Dilarang mengirim link grup WhatsApp di dalam grup ini!",
      isBotAdmin ? "Pesan kamu telah otomatis dihapus oleh sistem." : "Jadikan bot admin agar dapat menghapus link otomatis.",
      "",
      "──────── ୨୧ ────────",
      `© ${botName}`,
    ].join("\n");

    await m.reply(warningMsg, { mentions: [m.sender] });
    return true; // Stop further commands
  },
};
