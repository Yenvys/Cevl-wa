import { getGroupSettings, updateGroupSettings } from "../../src/database.js";
import { res } from "../../src/response.js";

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

    if (isEnable === "on" || isEnable === "enable" || isEnable === "1") {
      if (current) return m.reply(res.warn("Fitur *Anti-Link WhatsApp* sudah aktif di grup ini sebelumnya."));
      updateGroupSettings(m.from, "antilink", 1);
      return m.reply(
        res.success(
          "Fitur *Anti-Link WhatsApp* berhasil diaktifkan.\n> Tautan grup WhatsApp selain grup ini akan otomatis dihapus jika dikirim member."
        )
      );
    }

    if (isEnable === "off" || isEnable === "disable" || isEnable === "0") {
      if (!current) return m.reply(res.warn("Fitur *Anti-Link WhatsApp* sudah nonaktif di grup ini sebelumnya."));
      updateGroupSettings(m.from, "antilink", 0);
      return m.reply(res.success("Fitur *Anti-Link WhatsApp* berhasil dinonaktifkan."));
    }

    return m.reply(
      res.format(
        m.prefix,
        command,
        ["on", "off"],
        `Status saat ini: *${current ? "AKTIF" : "NONAKTIF"}*`,
        "Sistem proteksi pencegahan penyebaran tautan grup WhatsApp"
      )
    );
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
      if (match[1] === inviteCode) return;
    } catch {}

    const senderNum = (m.sender || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");

    if (isBotAdmin) {
      try {
        await sock.sendMessage(m.from, { delete: m.key });
      } catch {}
    }

    const warningMsg = [
      "⚠️ *PERINGATAN ANTI-LINK*",
      `> Terdeteksi tautan grup WhatsApp dari @${senderNum}.`,
      "",
      isBotAdmin
        ? "Tautan telah dihapus otomatis oleh sistem proteksi grup."
        : "Jadikan bot sebagai admin grup agar tautan dapat dihapus otomatis.",
    ].join("\n");

    await m.reply(warningMsg, { mentions: [m.sender] });
    return true;
  },
};
