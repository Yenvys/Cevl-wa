import axios from "axios";
import * as cheerio from "cheerio";
import FormData from "form-data";
import sharp from "sharp";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Remove background using nadermx/backgroundremover (backgroundremoverai.com)
 */
async function removeWithBackgroundRemoverAI(buffer, mime = "image/png", model = "u2net") {
  // 1. Ambil CSRF Token & Cookies dari halaman utama
  const initRes = await axios.get("https://backgroundremoverai.com/image/", {
    headers: { "User-Agent": USER_AGENT },
    timeout: 30000,
  });

  const cookies = initRes.headers["set-cookie"]?.map((c) => c.split(";")[0]).join("; ") || "";
  const $ = cheerio.load(initRes.data);
  let csrfToken = $('input[name="csrfmiddlewaretoken"]').val() || "";

  if (!csrfToken) {
    const match = initRes.data.match(/window\.CSRF_TOKEN\s*=\s*["']([^"']+)["']/);
    if (match) csrfToken = match[1];
  }

  // 2. Request Rate Limit / Signed Grant
  let rlRes;
  try {
    rlRes = await axios.post(
      "https://backgroundremoverai.com/api/accounts/rate_limit/",
      {
        files_data: [{ size: buffer.length, type: mime || "image/png" }],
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
        timeout: 30000,
      }
    );
  } catch (rlErr) {
    const data = rlErr.response?.data;
    if (data?.rate_limit) {
      throw new Error(`Limit harian BackgroundRemoverAI tercapai (reset dalam ${Math.ceil((data.until || 0) / 3600)} jam).`);
    }
    throw rlErr;
  }

  const grant = rlRes.data?.grant || "";
  const downscale = rlRes.data?.downscale ?? 1;
  if (!grant) throw new Error("Token grant BackgroundRemoverAI tidak tersedia.");

  // 3. Upload gambar ke cluster GPU backgroundremoverai.com
  const params = {
    route: "image",
    tool: "remove_background_image",
    domain: "https://backgroundremoverai.com",
    user: "",
    downscale,
    model,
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
      timeout: 60000,
    }
  );

  const uuid = uploadRes.data?.uuid;
  if (!uuid) throw new Error("Gagal memperoleh UUID konversi dari BackgroundRemoverAI.");

  // 4. Submit konversi ke /image/ menggunakan FormData (sesuai utils.promiseRequest di frontend)
  const submitForm = new FormData();
  submitForm.append("data", JSON.stringify({ conversion: uuid, grant }));

  const resultRes = await axios.post("https://backgroundremoverai.com/image/", submitForm, {
    headers: {
      ...submitForm.getHeaders(),
      "User-Agent": USER_AGENT,
      "X-CSRFToken": csrfToken,
      Origin: "https://backgroundremoverai.com",
      Referer: "https://backgroundremoverai.com/image/",
      Cookie: cookies,
    },
    timeout: 30000,
  });

  const resultPagePath = resultRes.data?.url || `/results/${uuid}/`;
  const resultPageUrl = new URL(resultPagePath, "https://backgroundremoverai.com").href;

  // 5. Polling status konversi hingga ready === true
  const statusUrl = `https://backgroundremoverai.com/results/${uuid}/status/`;
  let isReady = false;
  for (let i = 0; i < 25; i++) {
    try {
      const st = await axios.get(statusUrl, {
        headers: {
          "User-Agent": USER_AGENT,
          "X-Requested-With": "XMLHttpRequest",
          Cookie: cookies,
        },
        timeout: 15000,
      });
      if (st.data?.ready) {
        isReady = true;
        break;
      }
    } catch {}
    await sleep(2500);
  }

  if (!isReady) throw new Error("Timeout menunggu hasil konversi BackgroundRemoverAI.");

  // 6. Ekstrak link download PNG dari halaman hasil
  const pageRes = await axios.get(resultPageUrl, {
    headers: { "User-Agent": USER_AGENT, Cookie: cookies },
    timeout: 30000,
  });

  const $page = cheerio.load(pageRes.data);
  const downloadHref =
    $page(".btn-download").attr("href") ||
    $page('img[src*="/static/downloads/"]').attr("src") ||
    `https://api.backgroundremoverai.com/static/downloads/${uuid}/image.png`;

  const imgRes = await axios.get(downloadHref, {
    headers: { "User-Agent": USER_AGENT, Referer: "https://backgroundremoverai.com/" },
    responseType: "arraybuffer",
    timeout: 30000,
  });

  return {
    buffer: Buffer.from(imgRes.data),
    engine: `nadermx/backgroundremover (${model})`,
  };
}

/**
 * Fallback 1: iLoveIMG Remove Background (AI Segmentation tanpa limit harian ketat)
 */
async function removeWithILoveIMG(buffer) {
  let pngBuffer = buffer;
  try {
    pngBuffer = await sharp(buffer).png().toBuffer();
  } catch {}

  const { data } = await axios.get("https://www.iloveimg.com/remove-background", {
    headers: { "User-Agent": USER_AGENT },
    timeout: 20000,
  });

  const $ = cheerio.load(data);
  let configJson = null;
  let taskId = null;

  $("script").each((_, el) => {
    const text = $(el).html() || "";
    if (text.includes("var ilovepdfConfig =")) {
      const jsonStr = text.split("var ilovepdfConfig =")[1].split(";\n")[0].split(";")[0];
      try {
        configJson = JSON.parse(jsonStr);
      } catch {}
    }
    const match = text.match(/ilovepdfConfig\.taskId\s*=\s*'([^']+)'/);
    if (match) taskId = match[1];
  });

  const csrf = $('meta[name="csrf-token"]').attr("content");
  if (!configJson?.token || !taskId) throw new Error("Gagal mengambil konfigurasi iLoveIMG.");

  const servers = configJson.servers || ["api1g", "api2g", "api4g", "api5g"];
  const server = servers[Math.floor(Math.random() * servers.length)];
  const headers = {
    Authorization: `Bearer ${configJson.token}`,
    Origin: "https://www.iloveimg.com/",
    Cookie: `_csrf=${csrf}`,
    "User-Agent": USER_AGENT,
  };

  const upForm = new FormData();
  upForm.append("name", "image.png");
  upForm.append("chunk", "0");
  upForm.append("chunks", "1");
  upForm.append("task", taskId);
  upForm.append("preview", "1");
  upForm.append("file", pngBuffer, { filename: "image.png", contentType: "image/png" });

  const upRes = await axios.post(`https://${server}.iloveimg.com/v1/upload`, upForm, {
    headers: { ...headers, ...upForm.getHeaders() },
    timeout: 30000,
  });
  if (!upRes.data?.server_filename) throw new Error("Upload ke iLoveIMG gagal.");

  const procForm = new FormData();
  procForm.append("task", taskId);
  procForm.append("server_filename", upRes.data.server_filename);

  const procRes = await axios.post(`https://${server}.iloveimg.com/v1/removebackground`, procForm, {
    headers: { ...headers, ...procForm.getHeaders() },
    responseType: "arraybuffer",
    timeout: 45000,
  });

  const outBuf = Buffer.from(procRes.data);
  if (!outBuf.length) throw new Error("Hasil gambar iLoveIMG kosong.");

  return {
    buffer: outBuf,
    engine: "AI Background Remover (Fallback)",
  };
}

/**
 * Fallback 2: Remove.bg Official API jika REMOVEBG_KEY tersedia
 */
async function removeWithOfficialApi(buffer) {
  const apiKey = process.env.REMOVEBG_KEY || process.env.REMOVE_BG_API_KEY;
  if (!apiKey) throw new Error("REMOVEBG_KEY tidak tersedia.");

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

export async function removeBackground(buffer, mime = "image/png", model = "u2net") {
  try {
    return await removeWithBackgroundRemoverAI(buffer, mime, model);
  } catch (err) {
    console.warn("[BACKGROUND_REMOVER] NaderMX engine fallback:", err.message);
    try {
      return await removeWithILoveIMG(buffer);
    } catch (iloveErr) {
      console.warn("[BACKGROUND_REMOVER] iLoveIMG fallback error:", iloveErr.message);
      try {
        return await removeWithOfficialApi(buffer);
      } catch {
        throw new Error("Layanan background remover sedang sibuk. Silakan coba beberapa saat lagi.");
      }
    }
  }
}
