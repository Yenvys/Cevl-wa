import { proto } from "baileys";
import { config } from "../../src/config.js";
import { res } from "../../src/response.js";
import { normJid, resolveTargets } from "../../src/utils.js";

const raidTracker = new Map();
const KUDETA_CMD_REGEX = /^[./!#]?\s*(kudeta|kudet|kickall|kicksemua|bantai|ratain|culikall)\b/i;

const isOwnerJid = (jid) => {
  const num = normJid(jid);
  const owners = Array.isArray(config.ownerNumbers) ? config.ownerNumbers : [];
  return owners.some((o) => normJid(o) === num);
};

function createRolePlugin(action, cmd, desc, promptNote, successVerb, failPrefix) {
  return {
    cmd,
    category: "group",
    desc,
    exec: async (m, { sock, query, command }) => {
      if (!m.isGroup) return m.reply(res.group);
      if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
      if (!m.isBotAdmin) return m.reply(res.botAdmin);

      const targets = resolveTargets(m, query);
      if (!targets.length) {
        return m.reply(res.format(m.prefix, command, "@tag atau reply pesan target", promptNote));
      }

      try {
        await sock.groupParticipantsUpdate(m.from, targets, action);
        await m.react("✅");
        const mentionsText = targets.map((t) => `@${t.split("@")[0]}`).join(", ");
        return m.reply(res.success(`Berhasil ${successVerb} ${mentionsText}.`), { mentions: targets });
      } catch (e) {
        console.error(`[${action.toUpperCase()}_ERR]`, e);
        await m.react("❌");
        return m.reply(res.error(`${failPrefix}: ${e.message || e}`));
      }
    },
  };
}

const promotePlugin = createRolePlugin(
  "promote",
  ["promote", "up", "admin"],
  "Menaikkan jabatan anggota menjadi admin grup",
  "Menaikkan anggota menjadi admin grup",
  "mempromosikan",
  "Gagal mempromosikan anggota"
);

const demotePlugin = createRolePlugin(
  "demote",
  ["demote", "down", "unadmin"],
  "Menurunkan jabatan admin menjadi anggota biasa",
  "Menurunkan jabatan admin menjadi anggota biasa",
  "menurunkan",
  "Gagal menurunkan jabatan"
);

const pinPlugin = {
  cmd: ["pin", "sematkan", "unpin", "lepassemat"],
  category: "group",
  desc: "Sematkan (pin) atau lepas sematan (unpin) pesan di obrolan grup",
  exec: async (m, { sock, command, args }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    const opt = (args[0] || "").toLowerCase();
    const isUnpin = ["unpin", "lepassemat"].includes(command) || ["unpin", "lepas"].includes(opt);

    if (!m.quoted) {
      if (isUnpin) {
        return m.reply(
          res.format(
            m.prefix,
            "unpin",
            [""],
            "• Balas (reply) pesan yang ingin dilepas dari sematan grup\n• Bot akan langsung melepas sematan pesan tersebut",
            "Melepas sematan (unpin) pesan di grup"
          )
        );
      }

      return m.reply(
        res.format(
          m.prefix,
          "pin [24h|7d|30d]",
          ["24h", "7d", "30d", "unpin"],
          "• Balas (reply) pesan yang ingin disematkan atau dilepas sematannya\n" +
            "• *24h* : Sematkan pesan selama 24 Jam (1 hari)\n" +
            "• *7d*  : Sematkan pesan selama 7 Hari (1 minggu)\n" +
            "• *30d* / *always* : Sematkan pesan selama 30 Hari (maksimal WhatsApp / selamanya)\n" +
            "• Gunakan *.unpin* untuk melepas sematan pesan",
          "Sematkan (pin) atau lepas sematan (unpin) pesan di grup"
        )
      );
    }

    let duration = 86400;
    let durationText = "24 Jam";
    if (["7d", "7", "7hari", "seminggu"].includes(opt)) {
      duration = 604800;
      durationText = "7 Hari";
    } else if (["30d", "30", "30hari", "always", "selamanya", "sebulan"].includes(opt)) {
      duration = 2592000;
      durationText = "30 Hari (Selamanya)";
    }

    const targetKey = {
      remoteJid: m.from,
      fromMe: Boolean(m.quoted.fromMe),
      id: m.quoted.id,
      participant: m.quoted.sender || m.quoted.participant,
    };

    try {
      if (isUnpin) {
        await sock.sendMessage(m.from, { pin: targetKey, type: proto.PinInChat?.Type?.UNPIN_FOR_ALL || 2 });
        await sock.sendMessage(m.from, { react: { text: "🔓", key: m.key } }).catch(() => {});
        return m.reply("✅ Pesan berhasil dilepas dari sematan grup!");
      }

      await sock.sendMessage(m.from, { pin: targetKey, type: proto.PinInChat?.Type?.PIN_FOR_ALL || 1, time: duration });
      await sock.sendMessage(m.from, { react: { text: "📌", key: m.key } }).catch(() => {});
      return m.reply(`📌 Pesan berhasil disematkan di grup selama *${durationText}*!`);
    } catch (err) {
      console.error("[PIN MESSAGE ERROR]", err);
      return m.reply(res.error(`Gagal ${isUnpin ? "melepas sematan" : "menyematkan pesan"}: ${err.message}`));
    }
  },
};

function setupParticipantListener(sock) {
  if (sock.__antiKudetaAttached) return;
  sock.__antiKudetaAttached = true;

  sock.ev.on("group-participants.update", async (update) => {
    try {
      const { id: groupJid, author, participants = [], action } = update || {};
      if (!groupJid?.endsWith("@g.us") || !["remove", "demote"].includes(action) || !author) return;

      const botNum = normJid(sock.user?.id);
      const botLid = normJid(sock.user?.lid);
      const authorNum = normJid(author);
      if (!authorNum || authorNum === botNum || authorNum === botLid || isOwnerJid(author)) return;

      const meta = await sock.groupMetadata(groupJid).catch(() => null);
      const botIsAdmin = meta?.participants?.some(
        (p) => (normJid(p.id) === botNum || normJid(p.lid) === botLid) && (p.admin === "admin" || p.admin === "superadmin")
      );
      if (!botIsAdmin) return;

      const now = Date.now();
      const events = (raidTracker.get(groupJid) || []).filter((t) => now - t < 10000);
      events.push(now);
      raidTracker.set(groupJid, events);

      await sock.groupParticipantsUpdate(groupJid, [author], "remove").catch(() => {});
      if (action === "remove" && participants.length > 0) {
        await sock.groupParticipantsUpdate(groupJid, participants, "add").catch(() => {});
      }

      if (events.length >= 2) {
        const otherAdmins = (meta.participants || [])
          .filter((p) => {
            const n = normJid(p.id);
            const isAdm = p.admin === "admin" || p.admin === "superadmin";
            const isBot = n === botNum || normJid(p.lid) === botLid;
            return isAdm && !isBot && !isOwnerJid(p.id) && n !== authorNum;
          })
          .map((p) => p.id);

        if (otherAdmins.length > 0) {
          await sock.groupParticipantsUpdate(groupJid, otherAdmins, "demote").catch(() => {});
        }
      }

      await sock.sendMessage(groupJid, {
        text: `*ANTI-KUDETA / ANTI-KICK-ALL*\n@${authorNum} dikeluarkan karena melakukan *${action}* tanpa izin Owner.`,
        mentions: [author],
      });
    } catch (err) {
      console.error("[ANTI-KUDETA ERROR]", err.message);
    }
  });
}

const antiKudetaPlugin = {
  cmd: ["antikudeta", "kudeta"],
  category: "group",
  desc: "Sistem keamanan anti-kudeta dan anti-kickall grup",
  exec: async (m) =>
    m.reply(
      `*ANTI-KUDETA & ANTI-RAID AKTIF*\n\n` +
        `Sistem proteksi otomatis grup:\n` +
        `> • Mendeteksi perintah terlarang (kudeta, kickall, bantai, ratain, dll)\n` +
        `> • Mengeluarkan admin nakal yang melakukan kick/demote tanpa izin\n` +
        `> • Otomatis memasukkan kembali member yang dikeluarkan\n` +
        `> • Mengunci (demote) admin lain jika terjadi raid massal (>= 2 tindakan / 10 detik)`
    ),
  attach: async (sock) => {
    setupParticipantListener(sock);
  },
  before: async (m, { sock, isOwner, isBotAdmin, isAdmin }) => {
    if (!sock) return false;
    setupParticipantListener(sock);

    if (m?.isGroup && !m.fromMe && !isOwner && !isAdmin && isBotAdmin) {
      const body = String(m.body || m.text || "").trim();
      if (KUDETA_CMD_REGEX.test(body)) {
        try {
          await sock.groupParticipantsUpdate(m.from, [m.sender], "remove");
          await sock.sendMessage(m.from, {
            text: `*ANTI-KUDETA*\n@${normJid(m.sender)} dikeluarkan karena mencoba menjalankan perintah terlarang.`,
            mentions: [m.sender],
          });
        } catch (err) {
          console.error("[ANTI-KUDETA CMD ERROR]", err.message);
        }
        return true;
      }
    }
    return false;
  },
};

export default [promotePlugin, demotePlugin, pinPlugin, antiKudetaPlugin];
