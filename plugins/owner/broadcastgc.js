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

        let out = `*DAFTAR GRUP AKTIF BOT (${groupList.length} Grup)*\n\n`;
        groupList.forEach((g, idx) => {
          const isExcluded = settings.excluded.includes(g.id);
          const status = isExcluded ? "[Dikecualikan]" : "[Aktif Siaran]";
          const memberCount = g.participants?.length || 0;
          out += `*${idx + 1}. ${g.subject || "Tanpa Nama"}*\n`;
          out += `   > JID: \`${g.id}\`\n`;
          out += `   > Member: ${memberCount} | Status: ${status}\n\n`;
        });

        out += `_Gunakan \`${m.prefix + command} toggle <nomor/JID>\` untuk mengaktifkan/mengecualikan grup._`;

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(out.trim());
      } catch (err) {
        console.error("[BROADCAST GC LIST ERROR]", err);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal memuat daftar grup: ${err.message}`));
      }
    }

    // 2. TOGGLE PENGECUALIAN GRUP
    if (sub === "toggle" || sub === "exclude" || sub === "include") {
      const targetParam = (args[1] || "").trim();
      if (!targetParam) {
        return m.reply(
          res.format(
            m.prefix,
            `${command} toggle`,
            "1 atau 120363xxx@g.us",
            "Ketik nomor urut dari daftar grup (.broadcastgc list) atau langsung masukkan JID grup.",
            "Toggle Pengecualian Grup Broadcast"
          )
        );
      }

      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
      try {
        const groups = await sock.groupFetchAllParticipating();
        const groupList = Object.values(groups || {});

        let targetJid = "";
        let targetSubject = "";

        if (/^\d+$/.test(targetParam)) {
          const idx = parseInt(targetParam, 10) - 1;
          if (idx >= 0 && idx < groupList.length) {
            targetJid = groupList[idx].id;
            targetSubject = groupList[idx].subject;
          }
        } else if (targetParam.endsWith("@g.us")) {
          targetJid = targetParam;
          targetSubject = groups[targetParam]?.subject || targetParam;
        }

        if (!targetJid) {
          await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
          return m.reply(res.warn(`Grup dengan target "${targetParam}" tidak ditemukan di daftar grup bot.`));
        }

        const isCurrentlyExcluded = settings.excluded.includes(targetJid);
        if (isCurrentlyExcluded) {
          settings.excluded = settings.excluded.filter((id) => id !== targetJid);
          saveSettings(settings);
          await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
          return m.reply(
            res.success(`Grup *${targetSubject}* berhasil diaktifkan kembali untuk menerima broadcast.`)
          );
        } else {
          settings.excluded.push(targetJid);
          saveSettings(settings);
          await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
          return m.reply(
            res.success(`Grup *${targetSubject}* berhasil dikecualikan dari daftar broadcast.`)
          );
        }
      } catch (err) {
        console.error("[BROADCAST GC TOGGLE ERROR]", err);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal mengubah status grup: ${err.message}`));
      }
    }

    // 3. EKSEKUSI BROADCAST KE SELURUH GRUP
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";
    const isMedia = /image|video|audio/.test(mime);
    const rawContent = (query || text || args?.join(" ") || (m.quoted ? m.quoted.text : "") || "").trim();

    if (!rawContent && !isMedia) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "Halo semuanya! Ada pengumuman penting hari ini.",
          "Opsi perintah:\n• .broadcastgc list (Melihat daftar & status grup)\n• .broadcastgc toggle <no/JID> (Kecualikan/aktifkan grup)",
          "Broadcast Pesan ke Grup"
        )
      );
    }

    const waitMsg = await m.reply("_Memulai pengiriman siaran ke grup aktif..._");

    try {
      const groups = await sock.groupFetchAllParticipating();
      const groupList = Object.values(groups || {});

      if (!groupList.length) {
        return sock.sendMessage(m.from, {
          text: res.warn("Bot belum bergabung ke grup manapun."),
          edit: waitMsg.key,
        });
      }

      // Filter grup yang tidak dikecualikan
      const eligibleGroups = groupList.filter((g) => !settings.excluded.includes(g.id));

      if (!eligibleGroups.length) {
        return sock.sendMessage(m.from, {
          text: res.warn("Semua grup sedang dalam status dikecualikan pada daftar pengaturan."),
          edit: waitMsg.key,
        });
      }

      let success = 0;
      let failed = 0;

      const botName = config.botName || "Cevl";
      const broadcastCaption = [
        `*PENGUMUMAN RESMI [ ${botName.toUpperCase()} ]*`,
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
        `*LAPORAN SIARAN GRUP*\n\n` +
        `> *Total Grup:* ${groupList.length}\n` +
        `> *Target Aktif:* ${eligibleGroups.length}\n` +
        `> *Dikecualikan:* ${settings.excluded.length}\n` +
        `> *Terkirim:* ${success}\n` +
        `> *Gagal:* ${failed}`;

      return sock.sendMessage(m.from, {
        text: report.trim(),
        edit: waitMsg.key,
      });
    } catch (e) {
      console.error("[BROADCAST GC ERROR]", e);
      return sock.sendMessage(m.from, {
        text: res.error(`Terjadi kesalahan saat broadcast: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};
