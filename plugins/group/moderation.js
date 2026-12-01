import { config } from "../../src/config.js";
import { res } from "../../src/response.js";
import { normJid, resolveTargets } from "../../src/utils.js";

const isOwnerJid = (jid) => {
  const num = normJid(jid);
  const owners = Array.isArray(config.ownerNumbers) ? config.ownerNumbers : [];
  return owners.some((o) => normJid(o) === num);
};

function createChatAccessPlugin(mode, cmd, emoji, desc, successText, failPrefix) {
  return {
    cmd,
    category: "group",
    desc,
    exec: async (m, { sock }) => {
      if (!m.isGroup) return m.reply(res.group);
      if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
      if (!m.isBotAdmin) return m.reply(res.botAdmin);

      try {
        await sock.groupSettingUpdate(m.from, mode);
        await m.react(emoji);
        return m.reply(res.success(successText));
      } catch (e) {
        console.error(`[${mode.toUpperCase()}_ERR]`, e);
        await m.react("❌");
        return m.reply(res.error(`${failPrefix}: ${e.message || e}`));
      }
    },
  };
}

const openPlugin = createChatAccessPlugin(
  "not_announcement",
  ["open", "buka"],
  "🔓",
  "Membuka grup agar semua peserta dapat mengirim pesan",
  "Obrolan grup dibuka. Semua peserta sekarang dapat mengirim pesan.",
  "Gagal membuka grup"
);

const closePlugin = createChatAccessPlugin(
  "announcement",
  ["close", "tutup"],
  "🔒",
  "Menutup grup agar hanya admin yang dapat mengirim pesan",
  "Obrolan grup ditutup. Hanya admin yang dapat mengirim pesan.",
  "Gagal menutup grup"
);

const kickPlugin = {
  cmd: ["kick", "tendang", "kickall", "kicksemua", "ratain"],
  category: "group",
  desc: "Mengeluarkan member atau semua member non-admin dari grup",
  exec: async (m, { sock, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    const isAll = ["kickall", "kicksemua", "ratain"].includes(command) || m.query?.trim()?.toLowerCase() === "all";

    if (isAll) {
      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
      let waitMsg = null;

      try {
        const meta = await sock.groupMetadata(m.from).catch(() => null);
        if (!meta) throw new Error("Gagal mengambil metadata grup.");

        const botNum = normJid(sock.user?.id);
        const botLid = normJid(sock.user?.lid);

        const targets = (meta.participants || [])
          .filter((p) => {
            const num = normJid(p.id);
            const lid = normJid(p.lid);
            const isBot = (botNum && (num === botNum || lid === botNum)) || (botLid && (num === botLid || lid === botLid));
            const isGroupAdmin = p.admin === "admin" || p.admin === "superadmin";
            return !isBot && !isGroupAdmin && !isOwnerJid(p.id);
          })
          .map((p) => p.id);

        if (targets.length === 0) {
          await sock.sendMessage(m.from, { react: { text: "ℹ️", key: m.key } });
          return m.reply(res.empty("Tidak ada member non-admin yang bisa dikeluarkan."));
        }

        waitMsg = await m.reply(`_Mengeluarkan *${targets.length}* member non-admin dari grup..._`);
        await sock.groupParticipantsUpdate(m.from, targets, "remove");
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.success(`Berhasil mengeluarkan *${targets.length}* member non-admin dari grup.`),
          edit: waitMsg.key,
        });
      } catch (err) {
        console.error("[KICKALL ERROR]", err);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        if (waitMsg?.key) {
          return sock.sendMessage(m.from, { text: res.error(`Gagal mengeluarkan member: ${err.message}`), edit: waitMsg.key });
        }
        return m.reply(res.error(`Gagal mengeluarkan member: ${err.message}`));
      }
    }

    const botNum = normJid(sock.user?.id);
    const botLid = normJid(sock.user?.lid);
    const targets = resolveTargets(m, m.query);

    if (!targets.length) {
      return m.reply(
        res.format(
          m.prefix,
          `${command} [@tag/reply/all]`,
          ["@user", "all"],
          "Gunakan 'all' atau perintah 'kickall' untuk mengeluarkan semua member non-admin sekaligus.",
          "Mengeluarkan member atau semua member non-admin dari grup"
        )
      );
    }

    const validTargets = targets.filter((t) => {
      const n = normJid(t);
      return n !== botNum && n !== botLid && !isOwnerJid(t);
    });

    if (!validTargets.length) return m.reply(res.owner);

    try {
      await sock.groupParticipantsUpdate(m.from, validTargets, "remove");
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[KICK_MEMBER_ERR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(res.error);
    }
  },
};

const addPlugin = {
  cmd: ["add", "tambah"],
  category: "group",
  desc: "Menambahkan member ke grup",
  exec: async (m, { sock, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    const users = resolveTargets(m, m.query);
    if (!users.length) return m.reply(res.format(m.prefix, command, "@tag/reply pesan/nomor"));

    try {
      for (const jid of users) {
        await sock.groupParticipantsUpdate(m.from, [jid], "add");
      }
      await m.react("");
    } catch (e) {
      console.error("[ADD_MEMBER_ERR]", e);
      await m.reply(res.error);
    }
  },
};

const delPlugin = {
  cmd: ["del", "delete"],
  category: "group",
  desc: "Hapus pesan di grup (reply pesan yang ingin dihapus)",
  exec: async (m, { sock }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);
    if (!m.quoted) return m.reply(res.warn("Reply pesan yang ingin dihapus!"));

    try {
      await sock.sendMessage(m.from, {
        delete: {
          remoteJid: m.from,
          fromMe: false,
          id: m.quoted.id,
          participant: m.quoted.sender,
        },
      });
    } catch {
      m.reply(res.error("Gagal menghapus pesan. Pastikan bot adalah admin grup."));
    }
  },
};

const groupSettingPlugin = {
  cmd: ["groupsetting", "setgc", "editinfo"],
  category: "group",
  desc: "Mengatur izin edit info grup (nama, deskripsi, foto grup)",
  exec: async (m, { sock, args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    const action = (args[0] || "").toLowerCase();
    const validActions = { locked: "locked", kunci: "locked", unlocked: "unlocked", buka: "unlocked", bukakunci: "unlocked" };
    const selected = validActions[action];

    if (!selected) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          ["locked", "unlocked"],
          "• locked / kunci: Hanya admin yang dapat mengedit info grup\n• unlocked / buka: Semua peserta dapat mengedit info grup",
          "Pengaturan Izin Edit Info Grup"
        )
      );
    }

    try {
      await sock.groupSettingUpdate(m.from, selected);
      await m.react("✅");
      const desc = selected === "locked" ? "Hanya admin yang dapat mengedit info grup." : "Semua peserta dapat mengedit info grup.";
      return m.reply(res.success(`Setelan edit info grup berhasil diubah:\n> ${desc}`));
    } catch (e) {
      console.error("[GROUPSETTING_ERR]", e);
      await m.react("❌");
      return m.reply(res.error(`Gagal mengubah setelan grup: ${e.message || e}`));
    }
  },
};

export default [openPlugin, closePlugin, kickPlugin, addPlugin, delPlugin, groupSettingPlugin];
