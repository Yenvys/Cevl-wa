import axios from "axios";
import FormData from "form-data";
import { downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

export default {
  cmd: ["removebg", "nobg", "hapusbg"],
  category: "tools",
  desc: "Menghapus background (latar belakang) foto secara otomatis",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || "";

    if (!/image/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Kirim atau balas (reply) foto yang ingin dihapus background-nya.",
          "Hapus Background Foto Otomatis"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    await m.reply(res.wait("Sedang menghapus background foto..."));

    try {
      const buffer =
        (await q.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
          "buffer"
        ).catch(() => null));

      if (!buffer) throw new Error("Gagal mengunduh gambar.");

      const form = new FormData();
      form.append("image", buffer, { filename: "image.png", contentType: mime });

      const apiUrl = getKyzzzUrl("/api/tools/remove-bg");
      const resp = await axios.post(apiUrl, form, {
        headers: form.getHeaders(),
        responseType: "arraybuffer",
        timeout: 50000,
      });

      await sock.sendMessage(
        m.from,
        {
          image: Buffer.from(resp.data),
          caption: "🪄 *Background Berhasil Dihapus!* ✨",
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[REMOVE BG ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal menghapus background: ${e.response?.data?.message || e.message}`));
    }
  },
};
