import { res } from "../../src/response.js";

export default {
  cmd: ["promote", "up", "admin"],
  category: "group",
  desc: "Menaikkan jabatan anggota menjadi admin grup",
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
      return m.reply(res.format(m.prefix, command, "@tag atau reply pesan anggota", "Menaikkan anggota menjadi admin grup"));
    }

    try {
      await sock.groupParticipantsUpdate(m.from, targets, "promote");
      await m.react("✅");
      const mentionsText = targets.map((t) => `@${t.split("@")[0]}`).join(", ");
      return m.reply(res.success(`Berhasil mempromosikan ${mentionsText} sebagai admin grup.`), { mentions: targets });
    } catch (e) {
      console.error("[PROMOTE_ERR]", e);
      await m.react("❌");
      return m.reply(res.error(`Gagal mempromosikan anggota: ${e.message || e}`));
    }
  },
};
