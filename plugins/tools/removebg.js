import axios from "axios";
import FormData from "form-data";
import { downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";

export default {
  cmd: ["removebg", "nobg", "hapusbg"],
  category: "tools",
  desc: "Menghapus background (latar belakang) foto secara otomatis",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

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

    try {
      const buffer =
        (await q.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
          "buffer"
        ).catch(() => null));

      if (!buffer) throw new Error("Gagal mengunduh gambar.");

      const form = new FormData();
      form.append("image_file", buffer, { filename: "image.png", contentType: mime || "image/png" });
      form.append("size", "auto");

      const apiKey = process.env.REMOVEBG_KEY || process.env.REMOVE_BG_API_KEY;
      if (!apiKey) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Kunci API Remove.bg (REMOVEBG_KEY) belum dikonfigurasi di file .env. Dapatkan gratis di https://www.remove.bg/api"));
      }

      const resp = await axios.post("https://api.remove.bg/v1.0/removebg", form, {
        headers: {
          ...form.getHeaders(),
          "X-Api-Key": apiKey,
        },
        responseType: "arraybuffer",
        timeout: 45000,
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
      const errMsg = e.response?.data ? Buffer.from(e.response.data).toString("utf-8") : e.message;
      return m.reply(res.error(`Gagal menghapus background: ${errMsg}`));
    }
  },
};
