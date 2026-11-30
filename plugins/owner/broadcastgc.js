import fs from "node:fs";
import path from "node:path";
import { downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";
import { config } from "../../config.js";

const SETTINGS_FILE = path.join(process.cwd(), "data", "broadcast_gc.json");

function getSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      return JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf-8"));
    }
  } catch {}
  return { excluded: [] };
}

function saveSettings(data) {
  try {
    const dir = path.dirname(SETTINGS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("[BROADCAST SETTINGS SAVE ERROR]", err.message);
  }
}

export default {
  cmd: ["broadcastgc", "bcgc"],
  category: "owner",
  desc: "Siarkan pesan/media ke seluruh grup bot beserta pengaturan daftar grup",
  exec: async (m, { sock, text, query, args, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const sub = (args?.[0] || "").toLowerCase();
    const settings = getSettings();

    // 1. LIHAT DAFTAR GRUP (LIST)
    if (sub === "list" || sub === "--list") {
      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
      try {
        const groups = await sock.groupFetchAllParticipating();
        const groupList = Object.values(groups || {});

        if (!groupList.length) {
          await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } });
          return m.reply(res.warn("Bot belum bergabung ke grup manapun."));
        }

        let out = `📋 *DAFTAR GRUP AKTIF BOT (${groupList.length} Grup)*\n\n`;
        groupList.forEach((g, idx) => {
          const isExcluded = settings.excluded.includes(g.id);
          const status = isExcluded ? "❌ [Dikecualikan]" : "✅ [Aktif Siaran]";
          const memberCount = g.participants?.length || 0;
          out += `*${idx + 1}. ${g.subject || "Tanpa Nama"}*\n`;
          out += `   🆔 JID: \`${g.id}\`\n`;
          out += `   👥 Member: ${memberCount} | Status: ${status}\n\n`;
        });

        out += `_Gunakan \`${m.prefix + command} toggle <nomor/JID>\` untuk mengaktifkan/mengecualikan grup dari siaran._`;

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(out.trim());
      } catch (e) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal memuat daftar grup: ${e.message}`));
      }
    }

    // 2. TOGGLE KECUALIKAN GRUP (EXCLUDE / TOGGLE)
    if (sub === "toggle" || sub === "exclude") {
      const targetInput = args[1];
      if (!targetInput) {
        return m.reply(
          res.format(
            m.prefix,
            `${command} toggle <nomor_urut_list atau JID_grup>`,
            "1",
            "Gunakan nomor grup dari perintah list untuk mengecualikan grup.",
            "Pengaturan Daftar Grup Siaran"
          )
        );
      }

      try {
        const groups = await sock.groupFetchAllParticipating();
        const groupList = Object.values(groups || {});
        let targetJid = "";
        let targetName = "";

        if (/^\d+$/.test(targetInput)) {
          const idx = parseInt(targetInput, 10) - 1;
          if (idx >= 0 && idx < groupList.length) {
            targetJid = groupList[idx].id;
            targetName = groupList[idx].subject;
          }
        } else if (targetInput.includes("@g.us")) {
          targetJid = targetInput;
          targetName = groups[targetInput]?.subject || targetInput;
        }

        if (!targetJid) {
          return m.reply(res.warn(`Grup dengan target "${targetInput}" tidak ditemukan dalam daftar grup bot.`));
        }

        const isCurrentlyExcluded = settings.excluded.includes(targetJid);
        if (isCurrentlyExcluded) {
          settings.excluded = settings.excluded.filter((id) => id !== targetJid);
          saveSettings(settings);
          return m.reply(res.success(`Grup *${targetName}* kini diaktifkan kembali untuk menerima siaran broadcast.`));
        } else {
          settings.excluded.push(targetJid);
          saveSettings(settings);
          return m.reply(res.success(`Grup *${targetName}* kini dikecualikan (tidak akan menerima broadcast).`));
        }
      } catch (e) {
        return m.reply(res.error(`Gagal mengubah pengaturan grup: ${e.message}`));
      }
    }

    // 3. KIRIM BROADCAST
    const rawContent = (query || text || args?.join(" ") || m.query || m.quoted?.text || "").trim();

    const q = m.quoted;
    const mime = (q?.msg || q)?.mimetype || "";
    const isMedia = /image|video|audio/.test(mime);

    if (!rawContent && !isMedia) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "Halo semua, bot update fitur terbaru!",
          `Opsi pengaturan grup:\n• \`${m.prefix + command} list\` (Lihat daftar grup & status)\n• \`${m.prefix + command} toggle <no/JID>\` (Kecualikan/aktifkan grup tertentu)\n• Kirim atau reply media untuk broadcast dengan gambar/video.`,
          "Broadcast Pesan ke Grup"
        )
      );
    }

    await m.reply(res.wait("Memulai pengiriman siaran ke grup yang aktif..."));

    try {
      const groups = await sock.groupFetchAllParticipating();
      const groupList = Object.values(groups || {});

      if (!groupList.length) {
        return m.reply(res.warn("Bot belum bergabung ke grup manapun."));
      }

      // Filter grup yang tidak dikecualikan
      const eligibleGroups = groupList.filter((g) => !settings.excluded.includes(g.id));

      if (!eligibleGroups.length) {
        return m.reply(res.warn("Semua grup sedang dalam status dikecualikan pada daftar pengaturan."));
      }

      let success = 0;
      let failed = 0;

      const botName = config.botName || "Cevl";
      const broadcastCaption = [
        `📢 *PENGUMUMAN RESMI [ ${botName.toUpperCase()} ]*`,
        "",
        rawContent,
        "",
        "> Disiarkan langsung oleh Owner Bot",
      ].join("\n");

      let mediaBuffer = null;
      let mediaType = "";
      if (isMedia && q) {
        mediaBuffer = await downloadMediaMessage(
          { key: { id: q.id, remoteJid: m.from }, message: q.message || q },
          "buffer"
        ).catch(() => null);

        if (/image/.test(mime)) mediaType = "image";
        else if (/video/.test(mime)) mediaType = "video";
        else if (/audio/.test(mime)) mediaType = "audio";
      }

      for (const g of eligibleGroups) {
        try {
          if (mediaBuffer && mediaType === "image") {
            await sock.sendMessage(g.id, { image: mediaBuffer, caption: broadcastCaption });
          } else if (mediaBuffer && mediaType === "video") {
            await sock.sendMessage(g.id, { video: mediaBuffer, caption: broadcastCaption });
          } else if (mediaBuffer && mediaType === "audio") {
            await sock.sendMessage(g.id, { audio: mediaBuffer, mimetype: mime, ptt: false });
            if (rawContent) await sock.sendMessage(g.id, { text: broadcastCaption });
          } else {
            await sock.sendMessage(g.id, { text: broadcastCaption });
          }
          success++;
          await new Promise((r) => setTimeout(r, 900));
        } catch {
          failed++;
        }
      }

      const report =
        `📊 *LAPORAN BROADCAST GRUP*\n\n` +
        `• *Total Grup Terdaftar:* ${groupList.length}\n` +
        `• *Grup Dituju (Aktif):* ${eligibleGroups.length}\n` +
        `• *Dikecualikan:* ${settings.excluded.length}\n` +
        `• *Berhasil Terkirim:* ${success}\n` +
        `• *Gagal:* ${failed}`;

      return m.reply(report);
    } catch (e) {
      console.error("[BROADCAST GC ERROR]", e);
      return m.reply(res.error(`Terjadi kesalahan saat broadcast: ${e.message}`));
    }
  },
};
