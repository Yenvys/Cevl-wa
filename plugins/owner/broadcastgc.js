import { res } from "../../src/response.js";
import { config } from "../../config.js";

export default {
  cmd: ["broadcastgc", "bcgc"],
  category: "owner",
  desc: "Siarkan pesan broadcast ke semua grup yang diikuti bot",
  exec: async (m, { sock, text, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const content = (text || m.quoted?.text || "").trim();
    if (!content) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "Halo semua, ada pembaruan fitur bot!",
          "Masukkan pesan yang ingin disiarkan ke semua grup.",
          "Broadcast Pesan ke Seluruh Grup"
        )
      );
    }

    await m.reply(res.wait("Memulai pengiriman siaran ke semua grup..."));

    try {
      const groups = await sock.groupFetchAllParticipating();
      const groupJids = Object.keys(groups || {});

      if (!groupJids.length) {
        return m.reply(res.warn("Bot belum bergabung ke dalam grup manapun."));
      }

      let success = 0;
      let failed = 0;

      const botName = config.botName || "Cevl";
      const broadcastText = [
        `📢 *PENGUMUMAN RESMI BOT [ ${botName.toUpperCase()} ]*`,
        "",
        content,
        "",
        "> Disiarkan langsung oleh Owner Bot",
      ].join("\n");

      for (const gid of groupJids) {
        try {
          await sock.sendMessage(gid, { text: broadcastText });
          success++;
          await new Promise((r) => setTimeout(r, 1000));
        } catch {
          failed++;
        }
      }

      return m.reply(
        `📊 *LAPORAN BROADCAST GRUP*\n\n` +
        `• *Total Grup:* ${groupJids.length}\n` +
        `• *Berhasil Terkirim:* ${success}\n` +
        `• *Gagal:* ${failed}`
      );
    } catch (e) {
      return m.reply(res.error(`Terjadi kesalahan saat broadcast: ${e.message || e}`));
    }
  },
};
