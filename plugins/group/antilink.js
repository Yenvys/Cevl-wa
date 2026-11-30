import { getGroupSettings, updateGroupSettings } from "../../src/database.js";
import { res } from "../../src/response.js";

export default {
  cmd: ["antilink", "antilinkwa", "antilinkall"],
  category: "group",
  desc: "Sistem proteksi pencegahan tautan di grup (mendukung flag khusus WhatsApp atau semua link web)",
  exec: async (m, { args, query, text, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const fullArgs = (query || text || args?.join(" ") || "").toLowerCase();
    const isAllFlag = fullArgs.includes("--all") || fullArgs.includes("-all") || fullArgs.includes("all") || command === "antilinkall";

    const group = getGroupSettings(m.from);
    const waCurrent = Boolean(group.antilink);
    const allCurrent = Boolean(group.antilinkall);

    // Deteksi aksi on/off
    let action = "";
    if (fullArgs.includes("on") || fullArgs.includes("enable") || fullArgs.includes("1")) {
      action = "on";
    } else if (fullArgs.includes("off") || fullArgs.includes("disable") || fullArgs.includes("0")) {
      action = "off";
    }

    // 1. SETTING ANTI-LINK ALL (Seluruh tautan website)
    if (isAllFlag && action) {
      if (action === "on") {
        if (allCurrent) return m.reply(res.warn("Proteksi *Anti-Link All (Semua Link Web)* sudah aktif di grup ini."));
        updateGroupSettings(m.from, "antilinkall", 1);
        return m.reply(
          res.success(
            "Proteksi *Anti-Link All* berhasil diaktifkan.\n> Seluruh tautan internet (http, https, t.me, dll) akan otomatis dihapus jika dikirim member."
          )
        );
      } else {
        if (!allCurrent) return m.reply(res.warn("Proteksi *Anti-Link All* sudah nonaktif di grup ini."));
        updateGroupSettings(m.from, "antilinkall", 0);
        return m.reply(res.success("Proteksi *Anti-Link All* berhasil dinonaktifkan."));
      }
    }

    // 2. SETTING ANTI-LINK WHATSAPP (Hanya tautan grup WA)
    if (!isAllFlag && action) {
      if (action === "on") {
        if (waCurrent) return m.reply(res.warn("Proteksi *Anti-Link WhatsApp* sudah aktif di grup ini."));
        updateGroupSettings(m.from, "antilink", 1);
        return m.reply(
          res.success(
            "Proteksi *Anti-Link WhatsApp* berhasil diaktifkan.\n> Tautan grup WhatsApp selain grup ini akan otomatis dihapus jika dikirim member."
          )
        );
      } else {
        if (!waCurrent) return m.reply(res.warn("Proteksi *Anti-Link WhatsApp* sudah nonaktif di grup ini."));
        updateGroupSettings(m.from, "antilink", 0);
        return m.reply(res.success("Proteksi *Anti-Link WhatsApp* berhasil dinonaktifkan."));
      }
    }

    // 3. TAMPILKAN STATUS & PANDUAN PENGGUNAAN
    const statusText = [
      `• *Anti-Link WhatsApp:* ${waCurrent ? "✅ AKTIF" : "❌ NONAKTIF"}`,
      `• *Anti-Link All (Semua Web):* ${allCurrent ? "✅ AKTIF" : "❌ NONAKTIF"}`,
      "",
      "*Perintah Penggunaan:*",
      `• \`${m.prefix}antilink on / off\` (Atur proteksi tautan grup WhatsApp)`,
      `• \`${m.prefix}antilink all on / off\` (Atur proteksi seluruh tautan web/internet)`,
      `• Atau gunakan flag: \`${m.prefix}antilink on --all\``,
    ].join("\n");

    return m.reply(
      res.format(
        m.prefix,
        command,
        ["on", "off", "all on", "all off"],
        statusText,
        "Sistem Proteksi Anti-Link Grup"
      )
    );
  },

  before: async (m, { sock, isAdmin, isBotAdmin, isOwner }) => {
    if (!m.isGroup || m.fromMe || !m.text) return;
    const settings = getGroupSettings(m.from);
    if (!settings.antilink && !settings.antilinkall) return;
    if (isAdmin || isOwner) return;

    const rawText = m.text.trim();
    const senderNum = (m.sender || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");

    // 1. Cek Anti-Link All terlebih dahulu jika aktif
    if (settings.antilinkall) {
      const anyLinkRegex = /(https?:\/\/[^\s]+)|(t\.me\/[A-Za-z0-9_]+)/i;
      if (anyLinkRegex.test(rawText)) {
        if (isBotAdmin) {
          try {
            await sock.sendMessage(m.from, { delete: m.key });
          } catch {}
        }

        const warnAllMsg = [
          "⚠️ *PERINGATAN ANTI-LINK ALL*",
          `> Terdeteksi tautan web/internet dari @${senderNum}.`,
          "",
          isBotAdmin
            ? "Tautan telah dihapus otomatis oleh sistem proteksi grup."
            : "Jadikan bot sebagai admin grup agar tautan dapat dihapus otomatis.",
        ].join("\n");

        await m.reply(warnAllMsg, { mentions: [m.sender] });
        return true;
      }
    }

    // 2. Cek Anti-Link WhatsApp
    if (settings.antilink) {
      const waLinkRegex = /chat\.whatsapp\.com\/([A-Za-z0-9]+)/i;
      const match = rawText.match(waLinkRegex);
      if (match) {
        try {
          const inviteCode = await sock.groupInviteCode(m.from).catch(() => null);
          if (match[1] === inviteCode) return; // Link grup sendiri diperbolehkan
        } catch {}

        if (isBotAdmin) {
          try {
            await sock.sendMessage(m.from, { delete: m.key });
          } catch {}
        }

        const warnWaMsg = [
          "⚠️ *PERINGATAN ANTI-LINK WHATSAPP*",
          `> Terdeteksi tautan grup WhatsApp lain dari @${senderNum}.`,
          "",
          isBotAdmin
            ? "Tautan telah dihapus otomatis oleh sistem proteksi grup."
            : "Jadikan bot sebagai admin grup agar tautan dapat dihapus otomatis.",
        ].join("\n");

        await m.reply(warnWaMsg, { mentions: [m.sender] });
        return true;
      }
    }
  },
};
