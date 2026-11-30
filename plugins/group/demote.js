import { res } from "../../src/response.js";

export default {
  cmd: ["demote", "down", "unadmin"],
  category: "group",
  desc: "Menurunkan jabatan admin menjadi anggota biasa",
  exec: async (m, { sock, query, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    let targets = m.quoted ? [m.quoted.sender] : m.mentionedJid || [];
    if (query && !targets.length) {
      const cleanNum = query.replace(/[^0-9]/g, "");
      if (cleanNum) targets.push(`${cleanNum}@s.whatsapp.net`);
    }

    if (!targets.length) {
      return m.reply(res.format(m.prefix, command, "@tag atau reply pesan admin", "Menurunkan jabatan admin menjadi anggota biasa"));
    }

    try {
      await sock.groupParticipantsUpdate(m.from, targets, "demote");
      await m.react("✅");
      const mentionsText = targets.map((t) => `@${t.split("@")[0]}`).join(", ");
      return m.reply(res.success(`Berhasil menurunkan ${mentionsText} menjadi anggota biasa.`), { mentions: targets });
    } catch (e) {
      console.error("[DEMOTE_ERR]", e);
      await m.react("❌");
      return m.reply(res.error(`Gagal menurunkan jabatan: ${e.message || e}`));
    }
  },
};
