import axios from "axios";
import * as cheerio from "cheerio";
import FormData from "form-data";

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/**
 * Remove background using nadermx/backgroundremover (backgroundremoverai.com)
 */
async function removeWithBackgroundRemoverAI(buffer, mime = "image/jpeg") {
  // 1. Dapatkan CSRF Token & Cookies
  const initRes = await axios.get("https://backgroundremoverai.com/image/", {
    headers: { "User-Agent": USER_AGENT },
    timeout: 15000,
  });

  const cookies = initRes.headers["set-cookie"]?.map((c) => c.split(";")[0]).join("; ") || "";
  const $ = cheerio.load(initRes.data);
  let csrfToken = $('input[name="csrfmiddlewaretoken"]').val() || "";

  if (!csrfToken) {
    const match = initRes.data.match(/window\.CSRF_TOKEN\s*=\s*["']([^"']+)["']/);
    if (match) csrfToken = match[1];
  }

  // 2. Request Rate Limit / Signed Grant
  const rlRes = await axios.post(
    "https://backgroundremoverai.com/api/accounts/rate_limit/",
    {
      files_data: [
        {
          size: buffer.length,
          type: mime || "image/jpeg",
        },
      ],
    },
    {
      headers: {
        "User-Agent": USER_AGENT,
        "X-CSRFToken": csrfToken,
        Origin: "https://backgroundremoverai.com",
        Referer: "https://backgroundremoverai.com/image/",
        Cookie: cookies,
        "Content-Type": "application/json",
      },
      timeout: 15000,
    }
  );

  const grant = rlRes.data?.grant || "";
  const downscale = rlRes.data?.downscale ?? 1;

  // 3. Upload ke BackgroundRemover GPU cluster
  const params = {
    route: "image",
    tool: "remove_background_image",
    domain: "https://backgroundremoverai.com",
    user: "",
    downscale,
    model: "u2net",
    grant,
    alpha_matting: true,
    alpha_fg: 240,
    alpha_bg: 10,
    alpha_erode: 10,
    alpha_base_size: 1000,
    only_mask: false,
    bg_type: "transparent",
  };

  const uploadForm = new FormData();
  uploadForm.append("files", buffer, {
    filename: "image.png",
    contentType: mime || "image/png",
  });
  uploadForm.append("data", JSON.stringify(params));

  const uploadRes = await axios.post(
    "https://api.backgroundremoverai.com/conversions/upload-image-removebackground/",
    uploadForm,
    {
      headers: {
        ...uploadForm.getHeaders(),
        "User-Agent": USER_AGENT,
        Origin: "https://backgroundremoverai.com",
        Referer: "https://backgroundremoverai.com/image/",
        "X-CSRFToken": csrfToken,
        Cookie: cookies,
      },
      timeout: 45000,
    }
  );

  const uuid = uploadRes.data?.uuid;
  if (!uuid) throw new Error("Gagal memperoleh ID konversi dari BackgroundRemover AI.");

  // 4. Ambil URL Hasil Gambar
  const resultRes = await axios.post(
    "https://backgroundremoverai.com/image/",
    {
      conversion: uuid,
      grant,
    },
    {
      headers: {
        "User-Agent": USER_AGENT,
        "X-CSRFToken": csrfToken,
        Origin: "https://backgroundremoverai.com",
        Referer: "https://backgroundremoverai.com/image/",
        Cookie: cookies,
        "Content-Type": "application/json",
      },
      timeout: 25000,
    }
  );

  const resultUrl = resultRes.data?.url;
  if (!resultUrl) throw new Error("URL hasil gambar tidak ditemukan.");

  // 5. Unduh buffer gambar transparan
  const imgRes = await axios.get(resultUrl, {
    headers: { "User-Agent": USER_AGENT, Referer: "https://backgroundremoverai.com/" },
    responseType: "arraybuffer",
    timeout: 30000,
  });

  return {
    buffer: Buffer.from(imgRes.data),
    engine: "nadermx/backgroundremover (u2net)",
  };
}

/**
 * Fallback AI Remove Background Service
 */
async function removeWithAIFallback(buffer) {
  // Coba API removebg berbasis AI gratis
  try {
    const form = new FormData();
    form.append("image", buffer, { filename: "image.png", contentType: "image/png" });
    const res = await axios.post("https://api.vreden.my.id/api/removebg", form, {
      headers: { ...form.getHeaders() },
      timeout: 35000,
    });
    if (res.data?.result?.url) {
      const img = await axios.get(res.data.result.url, { responseType: "arraybuffer", timeout: 20000 });
      return {
        buffer: Buffer.from(img.data),
        engine: "AI RemBG Fallback",
      };
    }
  } catch {}

  // Jika user mengonfigurasi REMOVEBG_KEY
  const apiKey = process.env.REMOVEBG_KEY || process.env.REMOVE_BG_API_KEY;
  if (apiKey) {
    const form = new FormData();
    form.append("image_file", buffer, { filename: "image.png", contentType: "image/png" });
    form.append("size", "auto");
    const resp = await axios.post("https://api.remove.bg/v1.0/removebg", form, {
      headers: { ...form.getHeaders(), "X-Api-Key": apiKey },
      responseType: "arraybuffer",
      timeout: 30000,
    });
    return {
      buffer: Buffer.from(resp.data),
      engine: "Remove.bg Official API",
    };
  }

  throw new Error("Layanan background remover sedang sibuk. Silakan coba beberapa saat lagi.");
}

export async function removeBackground(buffer, mime = "image/png") {
  try {
    return await removeWithBackgroundRemoverAI(buffer, mime);
  } catch (err) {
    console.warn("[BACKGROUND_REMOVER] NaderMX engine fallback:", err.message);
    return await removeWithAIFallback(buffer);
  }
}
