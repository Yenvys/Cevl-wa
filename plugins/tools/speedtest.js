import axios from "axios";
import { res } from "../../src/response.js";

export default {
  cmd: ["speedtest", "speed", "uji-kecepatan"],
  category: "tools",
  desc: "Menguji kecepatan unduh dan latensi koneksi internet server bot",
  exec: async (m, { sock }) => {
    const waitMsg = await m.reply("_Menguji kecepatan koneksi server..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    const pingStart = Date.now();
    try {
      // 1. Uji ping / latensi
      await axios.get("https://1.1.1.1/cdn-cgi/trace", { timeout: 5000 });
      const pingMs = Date.now() - pingStart;

      // 2. Uji download speed menggunakan 10MB chunk dari Cloudflare Speed CDN
      const dlStart = Date.now();
      const testChunk = await axios.get("https://speed.cloudflare.com/__down?bytes=10000000", {
        responseType: "arraybuffer",
        timeout: 25000,
      });
      const dlDurationSec = (Date.now() - dlStart) / 1000;
      const bytes = testChunk.data.length;
      const mbps = ((bytes * 8) / (dlDurationSec * 1024 * 1024)).toFixed(2);

      let caption = `*HASIL SPEEDTEST SERVER*\n\n`;
      caption += `> *Latensi (Ping):* ${pingMs} ms\n`;
      caption += `> *Kecepatan Unduh:* ${mbps} Mbps\n`;
      caption += `> *Ukuran Data:* ${(bytes / (1024 * 1024)).toFixed(2)} MB\n`;
      caption += `> *Durasi:* ${dlDurationSec.toFixed(2)} detik\n`;
      caption += `> *Provider:* Cloudflare CDN\n\n`;
      caption += `_Koneksi server bot beroperasi normal._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return sock.sendMessage(m.from, {
        text: caption.trim(),
        edit: waitMsg.key,
      });
    } catch (e) {
      console.error("[SPEEDTEST ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Gagal melakukan speedtest: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};
