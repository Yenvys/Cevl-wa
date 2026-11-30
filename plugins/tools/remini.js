import { downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";
import { reminiHD } from "../../src/scrape/remini.js";

export default {
  cmd: ["remini", "hdv2", "enhanceimg"],
  category: "tools",
  desc: "Meningkatkan ketajaman dan resolusi foto (Remini HD)",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

    if (!/image\/(jpe?g|png|webp)/i.test(mime)) {
      return m.reply(
        `🍓 *REMINI HD IMAGE ENHANCER* ✨\n\n` +
        `Kirim atau reply gambar dengan perintah: \`${m.prefix + command}\``
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const media =
        (await q.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
          "buffer"
        ).catch(() => null));

      if (!media) throw new Error("Gagal mengunduh gambar.");

      const result = await reminiHD(media);

      if (result.error || !result.output?.url) {
        throw new Error(result.error || "Gagal memproses gambar.");
      }

      const kb = (result.input.size / 1024).toFixed(1);
      const targetTag = m.sender.split("@")[0];

      const caption =
        `🍓 *HASIL REMINI HD* ✨\n\n` +
        `• 👤 *Pemilik:* @${targetTag}\n` +
        `• 📊 *Kualitas:* *${result.upscale || "4x"} HD*\n` +
        `• 📐 *Resolusi:* ${result.input.width}x${result.input.height} ➔ HD Ultra\n` +
        `• 💾 *Ukuran Awal:* ${kb} KB\n\n` +
        `_Foto sukses diperjelas dengan detail jernih!_`;

      await sock.sendMessage(
        m.from,
        {
          image: { url: result.output.url },
          caption,
          mentions: [m.sender],
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[REMINI ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal memproses Remini: ${e.message}`));
    }
  },
};
