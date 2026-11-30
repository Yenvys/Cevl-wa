import { OmDownloader } from "../../src/omdown.js";
import { res } from "../../src/response.js";

const omDownloader = new OmDownloader();

export default {
  cmd: ["twitter", "twit", "x", "xdl"],
  category: "downloader",
  desc: "Mengunduh media video atau gambar dari postingan Twitter / X",
  exec: async (m, { sock, query, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.description || m.quoted.msg?.caption || m.quoted.msg?.text || ""
      : "";
    const rawInput = (query || text || quotedText || "").trim();
    const urlMatch = rawInput.match(/https?:\/\/(?:www\.)?(?:twitter\.com|x\.com)\/[^\s]+/i) || rawInput.match(/https?:\/\/[^\s]+/i);
    const targetUrl = urlMatch ? urlMatch[0] : rawInput;

    if (!targetUrl || !targetUrl.match(/(?:twitter\.com|x\.com)/i)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://x.com/user/status/123456789",
          "Kirim atau reply tautan postingan Twitter/X yang ingin diunduh.",
          "Twitter / X Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const data = await omDownloader.parse(targetUrl);
      const rawFormats = data.formats || [];

      const videos = rawFormats.filter((f) => f.kind === "video" || (f.dl && !f.id.includes("audio")));
      const photos = (data.slides || []).map((s) => s.downloadUrl || s.imageUrl);

      const title = data.title || "Twitter / X Media";
      const author = data.author ? `@${data.author}` : "X User";
      const caption = `*TWITTER / X*\n\n> *Penulis:* ${author}\n> *Konten:* ${title}`.trim();

      // Jika ada video
      if (videos.length > 0) {
        const bestVideo = videos[0];
        const videoBuffer = await omDownloader.downloadBuffer(bestVideo.dl || bestVideo.downloadUrl, {
          cookies: data.sessionCookies,
        });

        await sock.sendMessage(m.from, { video: videoBuffer, caption }, { quoted: m });
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return;
      }

      // Jika ada foto
      if (photos.length > 0) {
        for (const photoUrl of photos.slice(0, 5)) {
          await sock.sendMessage(m.from, { image: { url: photoUrl }, caption }, { quoted: m });
        }
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return;
      }

      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.empty("Tidak ditemukan media video atau foto pada tautan Twitter tersebut."));
    } catch (e) {
      console.error("[TWITTER ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh media Twitter: ${e.message}`));
    }
  },
};
