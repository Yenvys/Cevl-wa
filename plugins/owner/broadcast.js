import { res } from "../../src/response.js";
import { config } from "../../config.js";

export default {
  cmd: ["broadcast", "bc"],
  category: "owner",
  desc: "Siarkan pesan broadcast ke kontak / chat aktif bot",
  exec: async (m, { sock, text, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const content = (text || m.quoted?.text || "").trim();
    if (!content) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "Halo semua!",
          "Masukkan pesan yang ingin disiarkan ke chat/kontak.",
          "Broadcast Pesan"
        )
      );
    }

    await m.reply(res.wait("Memulai pengiriman broadcast..."));

    try {
      const groups = await sock.groupFetchAllParticipating().catch(() => ({}));
      const targets = Object.keys(groups || {});
      const botName = config.botName || "Cevl";

      let sent = 0;
      const broadcastMsg = `📢 *[ ${botName.toUpperCase()} BROADCAST ]*\n\n${content}\n\n> Pesan siaran resmi developer.`;

      for (const jid of targets) {
        try {
          await sock.sendMessage(jid, { text: broadcastMsg });
          sent++;
          await new Promise((r) => setTimeout(r, 600));
        } catch {}
      }

      return m.reply(res.success(`Broadcast berhasil terkirim ke *${sent}* obrolan.`));
    } catch (e) {
      return m.reply(res.error(`Terjadi kesalahan: ${e.message || e}`));
    }
  },
};
