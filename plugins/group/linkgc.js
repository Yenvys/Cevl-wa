import { res } from "../../src/response.js";

export default {
  cmd: ["linkgc", "linkgrup", "linkgroup", "link"],
  category: "group",
  desc: "Mengambil tautan undangan grup WhatsApp saat ini",
  exec: async (m, { sock }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isBotAdmin) return m.reply(res.botAdmin);

    try {
      const code = await sock.groupInviteCode(m.from);
      const link = `https://chat.whatsapp.com/${code}`;
      return m.reply(`*LINK GRUP*\n\n${link}`);
    } catch (err) {
      return m.reply(res.error(`Gagal mengambil link grup: ${err.message || err}`));
    }
  },
};
