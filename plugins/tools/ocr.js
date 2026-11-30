import axios from "axios";
import FormData from "form-data";
import { downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

const MIME_MAP = {
  "image/jpeg": "image/jpeg",
  "image/png": "image/png",
  "image/webp": "image/webp",
  "image/bmp": "image/bmp",
  "image/tiff": "image/tiff",
  "application/pdf": "application/pdf",
};

async function ocrSpace(buffer, mime, lang = "eng", engine = 5) {
  try {
    const { data } = await axios.post(
      "https://api.rifkyshre.biz.id/ocr/space",
      {
        base64: `data:${mime};base64,${buffer.toString("base64")}`,
        language: lang,
        ocrEngine: engine,
      },
      { timeout: 60000, headers: { "Content-Type": "application/json" } }
    );
    return data;
  } catch (e) {
    return { status: false, error: e.message };
  }
}

async function ocrKyzzz(buffer) {
  try {
    const form = new FormData();
    form.append("file", buffer, { filename: "ocr.jpg", contentType: "image/jpeg" });
    const apiUrl = getKyzzzUrl("/api/tools/ocr");
    const { data } = await axios.post(apiUrl, form, {
      headers: { ...form.getHeaders() },
      timeout: 45000,
    });
    const textResult = data.text || data.result || data.data;
    if (textResult) {
      return { status: true, text: typeof textResult === "string" ? textResult.trim() : JSON.stringify(textResult, null, 2) };
    }
    return { status: false, error: "Teks tidak terdeteksi" };
  } catch (e) {
    return { status: false, error: e.message };
  }
}

export default {
  cmd: ["ocr", "scantext", "baca-gambar", "imagetotext"],
  category: "tools",
  desc: "Mengekstrak teks di dalam gambar atau dokumen PDF",

  exec: async (m, { sock, args, command }) => {
    const quoted = m.quoted || m;
    const mimeType = (quoted.msg || quoted).mimetype || "";

    if (!mimeType) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "ind",
          "Kirim atau reply gambar/PDF. Opsi bahasa: ind (Indonesia), eng (Inggris)",
          "Ekstrak Teks Gambar / OCR"
        )
      );
    }

    const targetMime = MIME_MAP[mimeType] || (/image/.test(mimeType) ? "image/jpeg" : null);
    if (!targetMime) {
      return m.reply(res.warn("Format tidak didukung! Format diterima: JPG, JPEG, PNG, WEBP, BMP, TIF, PDF."));
    }

    const lang = args[0]?.toLowerCase() || "eng";
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const mediaBuffer =
        (await quoted.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: quoted.message || quoted },
          "buffer"
        ).catch(() => null));

      if (!mediaBuffer) throw new Error("Gagal mengambil media dari server.");

      let text = "";
      const spaceRes = await ocrSpace(mediaBuffer, targetMime, lang, 5);
      if (spaceRes?.status && spaceRes?.data?.text?.trim()) {
        text = spaceRes.data.text.trim();
      } else {
        const kyzzzRes = await ocrKyzzz(mediaBuffer);
        if (kyzzzRes.status && kyzzzRes.text) {
          text = kyzzzRes.text;
        }
      }

      if (!text) {
        await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } });
        return m.reply(res.empty("Media berhasil dipindai, tetapi tidak ada karakter teks yang terdeteksi."));
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(`📝 *HASIL OCR TEKS:*\n\n${text}`);
    } catch (err) {
      console.error("[OCR_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(err.message || "Gagal memproses OCR."));
    }
  },
};
