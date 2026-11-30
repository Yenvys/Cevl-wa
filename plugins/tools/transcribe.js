import FormData from "form-data";
import axios from "axios";
import { downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

export default {
  cmd: ["transcribe", "voicetotext", "suaraketeks"],
  category: "tools",
  desc: "Menerjemahkan rekaman suara (VN / Audio) menjadi teks",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || "";

    if (!/audio|video/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Kirim VN / Audio atau balas (reply) rekaman suara.",
          "Transkrip Rekaman Audio / Suara ke Teks"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    await m.reply(res.wait("Menerjemahkan rekaman suara ke teks..."));

    try {
      const buffer =
        (await q.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
          "buffer"
        ).catch(() => null));

      if (!buffer) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mengunduh audio."));
      }

      const form = new FormData();
      form.append("audio", buffer, { filename: "audio.mp3", contentType: mime });

      const apiUrl = getKyzzzUrl("/api/tools/transcribe");
      const { data } = await axios.post(apiUrl, form, {
        headers: form.getHeaders(),
        timeout: 60000,
      });

      const result = data.result || data.text || data.data || data;
      const transcriptText =
        typeof result === "string" ? result : result.text || result.transcript || JSON.stringify(result);

      if (!transcriptText || transcriptText.trim() === "") {
        await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } });
        return m.reply(res.empty("Tidak ada suara atau percakapan yang terdeteksi."));
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(`📝 *HASIL TRANSKRIP SUARA:*\n\n"${transcriptText.trim()}"`);
    } catch (e) {
      console.error("[TRANSCRIBE ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mentranskrip audio: ${e.response?.data?.message || e.message}`));
    }
  },
};
