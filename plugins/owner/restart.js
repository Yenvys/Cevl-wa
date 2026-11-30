import { res } from "../../src/response.js";

export default {
  cmd: ["restart", "reboot"],
  category: "owner",
  desc: "Memulai ulang bot",
  exec: async (m, { sock }) => {
    if (!m.isOwner) return m.reply(res.owner);

    await sock.sendMessage(m.from, { react: { text: "♻️", key: m.key } });
    await m.reply("♻️ Memulai ulang bot Cevl...");

    setTimeout(() => {
      process.exit(0);
    }, 1000);
  },
};
