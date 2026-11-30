import axios from "axios";

export const KYZZZ_BASE = "https://api.kyzzz.xyz";
export const KYZZZ_API_KEY = process.env.KYZZZ_API_KEY || "kyuuimp";

/**
 * Membangun URL ke API Kyzzz dengan query params dan otomatis menyertakan apikey jika belum ada
 * @param {string} endpoint - Path API (contoh: '/api/streaming/lk21/search')
 * @param {object} params - Query parameters
 * @returns {string} Full URL
 */
export function getKyzzzUrl(endpoint, params = {}) {
  const base = endpoint.startsWith("http") ? endpoint : `${KYZZZ_BASE}${endpoint.startsWith("/") ? "" : "/"}${endpoint}`;
  const url = new URL(base);
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null) {
      url.searchParams.set(key, String(val));
    }
  }
  if (!url.searchParams.has("apikey")) {
    url.searchParams.set("apikey", KYZZZ_API_KEY);
  }
  return url.toString();
}

/**
 * Melakukan GET request ke API Kyzzz
 */
export async function kyzzzGet(endpoint, params = {}, options = {}) {
  const url = getKyzzzUrl(endpoint, params);
  const res = await axios.get(url, { timeout: 30000, ...options });
  return res.data;
}

/**
 * Melakukan POST request ke API Kyzzz
 */
export async function kyzzzPost(endpoint, data, params = {}, options = {}) {
  const url = getKyzzzUrl(endpoint, params);
  const res = await axios.post(url, data, { timeout: 60000, ...options });
  return res.data;
}

export default {
  KYZZZ_BASE,
  KYZZZ_API_KEY,
  getKyzzzUrl,
  kyzzzGet,
  kyzzzPost,
};
