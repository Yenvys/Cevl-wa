import { config } from "../../src/config.js";
import {
  clearGroupMutedMembers,
  getLidMapping,
  getMutedMembers,
  muteGroupMember,
  unmuteGroupMember,
} from "../../src/database.js";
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

async function resolveMemberEntries(sock, groupJid, rawTargets) {
  const meta = await sock.groupMetadata(groupJid).catch(() => null);
  const participants = meta?.participants || [];
  const entries = [];
  const seen = new Set();

  for (const raw of rawTargets) {
    const tNorm = normJid(raw);
    if (!tNorm) continue;

    const participant = participants.find(
      (p) => normJid(p.id) === tNorm || normJid(p.lid) === tNorm || normJid(p.phoneNumber) === tNorm
    );

    const mappedFromLid = raw.endsWith("@lid") ? getLidMapping(raw) : participant?.id?.endsWith("@lid") ? getLidMapping(participant.id) : null;
    const canonicalPhone =
      (participant?.phoneNumber && normJid(participant.phoneNumber)) ||
      (participant?.id?.endsWith("@s.whatsapp.net") && normJid(participant.id)) ||
      (mappedFromLid && normJid(mappedFromLid)) ||
      tNorm;

    if (!canonicalPhone || seen.has(canonicalPhone)) continue;
    seen.add(canonicalPhone);

    const mentionJid =
      (participant?.phoneNumber?.includes("@") && participant.phoneNumber) ||
      (participant?.id?.endsWith("@s.whatsapp.net") && participant.id) ||
      mappedFromLid ||
      (raw.includes("@") ? raw : `${canonicalPhone}@s.whatsapp.net`);

    const allKnownIds = [
      ...new Set([canonicalPhone, tNorm, normJid(participant?.id), normJid(participant?.lid), normJid(participant?.phoneNumber)].filter(Boolean)),
    ];

    entries.push({
      canonicalId: canonicalPhone,
      mentionJid,
      allKnownIds,
      isGroupAdmin: participant?.admin === "admin" || participant?.admin === "superadmin",
    });
  }

  return { entries, participants };
}

async function replyMutedList(m) {
  const list = getMutedMembers(m.from);
  if (!list.length) return m.reply(res.empty("Tidak ada member yang sedang di-mute di grup ini."));

  const mentions = list.map((row) => (row.user_id.includes("@") ? row.user_id : `${row.user_id}@s.whatsapp.net`));
  const lines = list.map((row, idx) => `${idx + 1}. @${row.user_id}`).join("\n");
  return m.reply(`🔇 *DAFTAR MEMBER DI-MUTE*\n\n${lines}\n\n_Total: ${list.length} member_`, { mentions });
}

const mutePlugin = {
  cmd: ["mute", "bisukan"],
  category: "group",
  desc: "Mute member grup (tidak bisa memakai bot & pesan dihapus otomatis)",
  exec: async (m, { sock, args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    if ((args[0] || "").toLowerCase() === "list") return replyMutedList(m);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    const rawTargets = resolveTargets(m, m.query);
    if (!rawTargets.length) {
      return m.reply(
        res.format(
          m.prefix,
          `${command} <@tag/reply/nomor>`,
          ["@user", "list"],
          "Member yang di-mute tidak dapat menggunakan bot dan setiap pesan yang dikirim akan dihapus otomatis.",
          "Mute Member Grup"
        )
      );
    }

    const botNum = normJid(sock.user?.id);
    const botLid = normJid(sock.user?.lid);
    const { entries } = await resolveMemberEntries(sock, m.from, rawTargets);

    const mutedNow = [];
    const skipped = [];

    for (const entry of entries) {
      const isBot = entry.allKnownIds.some((id) => id === botNum || id === botLid);
      const isOwnerTarget = entry.allKnownIds.some((id) => isOwnerJid(id));
      if (isBot || isOwnerTarget) {
        skipped.push(`@${entry.canonicalId} (bot/owner)`);
        continue;
      }
      if (entry.isGroupAdmin && !m.isOwner) {
        skipped.push(`@${entry.canonicalId} (admin grup)`);
        continue;
      }

      muteGroupMember(m.from, entry.canonicalId, normJid(m.sender));
      mutedNow.push(entry);
    }

    if (!mutedNow.length) {
      return m.reply(res.warn(`Tidak ada target yang bisa di-mute.\n> Dilewati: ${skipped.join(", ") || "-"}`), {
        mentions: entries.map((e) => e.mentionJid),
      });
    }

    await m.react("🔇");
    const tags = mutedNow.map((e) => `@${e.canonicalId}`).join(", ");
    const skipNote = skipped.length ? `\n> Dilewati: ${skipped.join(", ")}` : "";
    return m.reply(
      res.success(`${tags} telah di-mute di grup ini.\n> Akses bot diblokir dan pesan baru akan dihapus otomatis.${skipNote}`),
      { mentions: mutedNow.map((e) => e.mentionJid) }
    );
  },
};

const unmutePlugin = {
  cmd: ["unmute", "unbisukan"],
  category: "group",
  desc: "Membatalkan mute member grup agar dapat mengirim pesan dan memakai bot kembali",
  exec: async (m, { sock, args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    if ((args[0] || "").toLowerCase() === "all") {
      const count = clearGroupMutedMembers(m.from);
      if (!count) return m.reply(res.empty("Tidak ada member yang sedang di-mute di grup ini."));
      await m.react("🔊");
      return m.reply(res.success(`Berhasil meng-unmute seluruh member (*${count}* orang) di grup ini.`));
    }

    const rawTargets = resolveTargets(m, m.query);
    if (!rawTargets.length) {
      return m.reply(
        res.format(
          m.prefix,
          `${command} <@tag/reply/nomor/all>`,
          ["@user", "all"],
          "Tag, reply pesan, atau tulis nomor member yang ingin di-unmute (atau `all` untuk semua).",
          "Unmute Member Grup"
        )
      );
    }

    const { entries } = await resolveMemberEntries(sock, m.from, rawTargets);
    const unmuted = [];
    const notMuted = [];

    for (const entry of entries) {
      let removed = false;
      for (const id of entry.allKnownIds) {
        if (unmuteGroupMember(m.from, id)) removed = true;
      }
      if (removed) unmuted.push(entry);
      else notMuted.push(entry);
    }

    if (!unmuted.length) {
      const tags = notMuted.map((e) => `@${e.canonicalId}`).join(", ");
      return m.reply(res.warn(`${tags} tidak sedang dalam status mute.`), {
        mentions: notMuted.map((e) => e.mentionJid),
      });
    }

    await m.react("🔊");
    const tags = unmuted.map((e) => `@${e.canonicalId}`).join(", ");
    return m.reply(res.success(`${tags} telah di-unmute dan dapat mengirim pesan serta memakai bot kembali.`), {
      mentions: unmuted.map((e) => e.mentionJid),
    });
  },
};

const mutelistPlugin = {
  cmd: ["mutelist", "listmute"],
  category: "group",
  desc: "Lihat daftar member yang sedang di-mute di grup",
  exec: async (m) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    return replyMutedList(m);
  },
};

export default [openPlugin, closePlugin, kickPlugin, addPlugin, delPlugin, groupSettingPlugin, mutePlugin, unmutePlugin, mutelistPlugin];
