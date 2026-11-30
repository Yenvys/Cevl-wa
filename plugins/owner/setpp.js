import { getMedia } from "../../src/helper.js";
import { res } from "../../src/response.js";

export default {
  cmd: ["setpp", "setppbot", "setppfull", "setpppanjang"],
  category: "owner",
  desc: "Ganti foto profil bot lewat gambar/reply gambar (mendukung full / persegi)",
  exec: async (m, { sock, args, command }) => {
    if (!m.isOwner) return m.reply(res.owner);
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || "";
    if (!/image/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          "setpp",
          ["", "full"],
          "Kirim atau reply gambar. Gunakan 'full' agar foto tidak terpotong (persegi penuh).",
          "Mengganti foto profil akun WhatsApp bot",
        ),
      );
    }

    try {
      const { buffer } = await getMedia(m, sock);
      const isFull = args[0] === "full" || command === "setppfull" || command === "setpppanjang";

      if (isFull) {
        const sharp = (await import("sharp")).default;
        const meta = await sharp(buffer).metadata();
        const max = Math.max(meta.width || 720, meta.height || 720);

        const finalBuffer = await sharp(buffer)
          .resize(max, max, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .jpeg({ quality: 90 })
          .toBuffer();

        await sock.query({
          tag: "iq",
          attrs: { to: sock.user.id, type: "set", xmlns: "w:profile:picture" },
          content: [{ tag: "picture", attrs: { type: "image" }, content: finalBuffer }],
        });
      } else {
        await sock.updateProfilePicture(sock.user.id, buffer);
      }
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(res.success(`Foto profil bot berhasil diperbarui (${isFull ? "Full Size" : "Standard"}).`));
    } catch (e) {
      console.error(e);
      return m.reply(res.error(e.message));
    }
  },
};
