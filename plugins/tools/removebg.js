import { downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";
import { removeBackground } from "../../src/scrape/backgroundremover.js";

export default {
  cmd: ["removebg", "nobg", "hapusbg"],
  category: "tools",
  desc: "Menghapus background (latar belakang) foto secara otomatis (u2net / backgroundremover)",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

    if (!/image/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Kirim atau balas (reply) foto yang ingin dihapus latar belakangnya.",
          "Hapus Background Foto Otomatis (nadermx/backgroundremover)"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    const sentLoading = await sock.sendMessage(
      m.from,
      { text: "_Sedang menghapus latar belakang gambar..._" },
      { quoted: m }
    );

    try {
      const buffer =
        (await q.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
          "buffer"
        ).catch(() => null));

      if (!buffer?.length) throw new Error("Gagal mengunduh gambar.");

      const result = await removeBackground(buffer, mime);

      await sock.sendMessage(
        m.from,
        {
          image: result.buffer,
          caption:
            `*BACKGROUND REMOVER*\n\n` +
            `> *Engine:* ${result.engine}\n\n` +
            `_Latar belakang foto berhasil dihapus._`,
          mimetype: "image/png",
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return await sock.sendMessage(m.from, { delete: sentLoading.key }).catch(() => {});
    } catch (e) {
      console.error("[REMOVE BG ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Gagal menghapus background: ${e.message || e}`),
        edit: sentLoading.key,
      });
    }
  },
};
