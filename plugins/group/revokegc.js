import { res } from "../../src/response.js";

const revokegcPlugin = {
  cmd: ["revokegc", "resetlinkgc", "resetlink", "revokelink", "revoke"],
  category: "group",
  desc: "Mereset tautan undangan grup (link lama tidak berlaku lagi, diganti link baru)",
  exec: async (m, { sock }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    try {
      const oldCode = await sock.groupInviteCode(m.from).catch(() => null);
      const newCode = await sock.groupRevokeInvite(m.from);
      const code = typeof newCode === "string" ? newCode : await sock.groupInviteCode(m.from);
      return m.reply(`✅ *Berhasil!*\n> *♯ LINK GRUP DIRESET*\n\n> *♯ Link Lama (mati):*\n> https://chat.whatsapp.com/${oldCode || "-"}\n> *♯ Link Baru:*\n> https://chat.whatsapp.com/${code}\n\n_Bagikan tautan baru ini ke anggota. Tautan lama sudah tidak berlaku._`);
    } catch (err) {
      return m.reply(res.error(`Gagal mereset link grup: ${err.message || err}`));
    }
  },
};

export default revokegcPlugin;
