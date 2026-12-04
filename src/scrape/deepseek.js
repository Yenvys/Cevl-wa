import axios from "axios";
import https from "node:https";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import DATA_PATHS from "../paths.js";

export const headers = {
  "x-client-platform": "android",
  "x-client-version": "2.10.0",
  "x-client-locale": "id",
  "x-client-bundle-id": "com.deepseek.chat",
  "x-client-timezone-offset": "25200",
  "x-device-model": "RMX3085",
  "x-rangers-id": "7928357543624075270",
  "x-device-id": "7LZ22sTjo48eR1ML81zTGzz6ezKAFqiSNrzYN6qs46E=",
  "x-shumei-device-id": "BXUdpLorzHOxzhmZ+/MYFHxvNrVSuSi1quzJxEEEvvorgg2/h8rTG9qWOV1Smfl4IV7hOzQ6nkZAxx1g+relwvw==",
  "user-agent": "DeepSeek/2.10.0 Android/33",
  accept: "application/json",
  "accept-charset": "UTF-8",
  "accept-encoding": "gzip",
};

const DATA_TOKEN_PATH = DATA_PATHS.deepseekToken;
const ROOT_TOKEN_PATH = path.join(process.cwd(), "token.txt");

let workerCache = null;
let wasmCache = null;

function download(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      })
      .on("error", reject);
  });
}

async function loadAssets() {
  if (!workerCache) workerCache = (await download("https://static.deepseek.com/chat/static/33614.25c7f8f220.js")).toString();
  if (!wasmCache) wasmCache = await download("https://static.deepseek.com/chat/static/sha3_wasm_bg.7b9ca65ddd.wasm");
  return { workerScript: workerCache, wasmBuffer: wasmCache };
}

function buildPowToken(payload, answer) {
  return Buffer.from(
    JSON.stringify({
      algorithm: payload.algorithm,
      challenge: payload.challenge,
      salt: payload.salt,
      answer,
      signature: payload.signature,
      target_path: payload.target_path,
    })
  ).toString("base64");
}

export async function solvePow(payload) {
  const cleanPayload = {
    algorithm: payload.algorithm,
    challenge: payload.challenge,
    salt: payload.salt,
    difficulty: payload.difficulty,
    signature: payload.signature,
    expireAt: payload.expire_at || payload.expireAt,
  };
  const { workerScript, wasmBuffer } = await loadAssets();

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("PoW timeout")), 60000);
    const sandbox = {
      console: { log: () => {}, warn: () => {}, error: () => {} },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      TextEncoder,
      TextDecoder,
      URL,
      Response,
      WebAssembly,
      crypto,
      location: {
        href: "https://static.deepseek.com/chat/static/33614.25c7f8f220.js",
        origin: "https://static.deepseek.com",
        toString: () => "https://static.deepseek.com/chat/static/33614.25c7f8f220.js",
      },
      fetch: async (input) => {
        if (String(input).includes("wasm")) {
          return new Response(wasmBuffer, { headers: { "content-type": "application/wasm" } });
        }
        throw new Error("Blocked " + input);
      },
      postMessage: (msg) => {
        if (msg && msg.type === "pow-answer") {
          clearTimeout(timer);
          resolve(buildPowToken(payload, msg.answer.answer));
        } else if (msg && msg.type === "pow-error") {
          clearTimeout(timer);
          reject(new Error("PoW error: " + (msg.error?.message || JSON.stringify(msg.error))));
        }
      },
    };
    sandbox.self = sandbox;
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    const ctx = vm.createContext(sandbox);

    try {
      vm.runInContext(workerScript, ctx);
      setTimeout(() => {
        const handler = sandbox.onmessage || sandbox.self?.onmessage;
        if (!handler) {
          clearTimeout(timer);
          return reject(new Error("Worker tidak memiliki onmessage"));
        }
        handler({ data: { type: "pow-challenge", challenge: cleanPayload } });
      }, 500);
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

export async function getPowToken(token, targetPath) {
  const r = await axios.post(
    "https://chat.deepseek.com/api/v0/chat/create_pow_challenge",
    { target_path: targetPath },
    {
      headers: { ...headers, authorization: `Bearer ${token}`, "content-type": "application/json" },
      timeout: 20000,
    }
  );
  const challenge = r.data?.data?.biz_data?.challenge;
  if (!challenge) {
    throw new Error(r.data?.data?.biz_msg || r.data?.msg || "Token DeepSeek tidak valid atau expired.");
  }
  return solvePow(challenge);
}

export async function createSession(token) {
  const r = await axios.post(
    "https://chat.deepseek.com/api/v0/chat_session/create",
    {},
    {
      headers: { ...headers, authorization: `Bearer ${token}`, "content-type": "application/json" },
      timeout: 20000,
    }
  );
  const biz = r.data?.data;
  if (r.data?.code !== 0 || biz?.biz_code !== 0 || !biz?.biz_data?.chat_session?.id) {
    throw new Error(biz?.biz_msg || r.data?.msg || "Gagal membuat sesi DeepSeek (cek token).");
  }
  return biz.biz_data.chat_session.id;
}

function fragmentOp(state, id, op) {
  if (!op || typeof op !== "object") return;
  const frag = state.fragments.get(id) || { id, content: "" };
  if (op.p === "content" && typeof op.v === "string") {
    frag.content = op.o === "SET" ? op.v : (frag.content || "") + op.v;
    state.fragments.set(id, frag);
  } else if (op.p === "references" && Array.isArray(op.v)) {
    frag.references = op.v;
    state.fragments.set(id, frag);
  } else if (op.p === "results" && Array.isArray(op.v)) {
    frag.results = op.v;
    state.fragments.set(id, frag);
  }
}

export function applyEvent(state, data) {
  if (typeof data === "string") {
    if (data === "[DONE]") return;
    try {
      data = JSON.parse(data);
    } catch {
      return;
    }
  }
  if (!data || typeof data !== "object") return;
  if (data.type === "error" && data.finish_reason) {
    state.error = data.content || data.finish_reason;
    state.finishReason = data.finish_reason;
    return;
  }
  if (data.v?.response) {
    const resp = data.v.response;
    if (resp.message_id) state.messageId = resp.message_id;
    for (const f of resp.fragments || []) {
      state.fragments.set(f.id, { ...f });
      state.lastId = Math.max(state.lastId, f.id);
    }
    return;
  }
  if (data.p === "response" && data.o === "BATCH" && Array.isArray(data.v)) {
    for (const item of data.v) {
      if (item.p === "fragments" && Array.isArray(item.v)) {
        for (const f of item.v) {
          state.fragments.set(f.id, { ...f });
          state.lastId = Math.max(state.lastId, f.id);
        }
      }
    }
    return;
  }
  if (data.p === "response/fragments" && Array.isArray(data.v)) {
    for (const f of data.v) {
      state.fragments.set(f.id, { ...(state.fragments.get(f.id) || {}), ...f });
      state.lastId = Math.max(state.lastId, f.id);
    }
    return;
  }
  const batch = typeof data.p === "string" && data.p.match(/^response\/fragments\/(-?\d+)$/);
  if (batch && data.o === "BATCH" && Array.isArray(data.v)) {
    const id = Number(batch[1]) < 0 ? state.lastId : Number(batch[1]);
    for (const op of data.v) fragmentOp(state, id, op);
    return;
  }
  const content = typeof data.p === "string" && data.p.match(/^response\/fragments\/(-?\d+)\/content$/);
  if (content && typeof data.v === "string") {
    const id = Number(content[1]) < 0 ? state.lastId : Number(content[1]);
    fragmentOp(state, id, { p: "content", o: data.o, v: data.v });
    return;
  }
  if (Array.isArray(data.v) && data.v.length && typeof data.v[0] === "object" && data.v[0].p) {
    for (const op of data.v) fragmentOp(state, state.lastId, op);
    return;
  }
  if (typeof data.v === "string" && !data.p) {
    fragmentOp(state, state.lastId, { p: "content", o: data.o || "APPEND", v: data.v });
  }
}

export function parseSSE(state, chunk) {
  state.buffer += chunk.toString();
  const blocks = state.buffer.split(/\r?\n\r?\n/);
  state.buffer = blocks.pop() || "";
  for (const block of blocks) {
    let data = "";
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("data:")) data += (data ? "\n" : "") + line.slice(5).trim();
    }
    if (data) applyEvent(state, data);
  }
}

export function collect(state) {
  const frags = [...state.fragments.values()].sort((a, b) => a.id - b.id);
  const thinking = frags
    .filter((f) => f.type === "THINK" && f.content)
    .map((f) => f.content)
    .join("\n\n")
    .trim();
  const reply = frags
    .filter((f) => f.type === "RESPONSE" && f.content)
    .map((f) => f.content)
    .join("")
    .trim();
  const search_results = [];
  const seen = new Set();
  for (const f of frags) {
    for (const item of f.results || []) {
      if (item && item.url && !seen.has(item.url)) {
        seen.add(item.url);
        search_results.push(item);
      }
    }
  }
  return { reply, thinking, search_results, message_id: state.messageId };
}

export async function chat(token, prompt, sessionId, parentMessageId = null, opts = {}) {
  const powToken = await getPowToken(token, "/api/v0/chat/completion");
  const payload = {
    chat_session_id: sessionId,
    parent_message_id: parentMessageId,
    prompt,
    ref_file_ids: opts.fileIds || [],
    thinking_enabled: !!opts.thinking,
    search_enabled: !!opts.search,
    audio_id: null,
    preempt: false,
    model_type: parentMessageId ? null : "default",
    action: null,
    client_stream_id: new Date().toISOString().slice(0, 10).replace(/-/g, "") + "-" + crypto.randomBytes(8).toString("hex"),
    shumei_device_id: headers["x-shumei-device-id"],
  };
  const r = await axios.post("https://chat.deepseek.com/api/v0/chat/completion", payload, {
    headers: {
      ...headers,
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "x-ds-pow-response": powToken,
    },
    responseType: "stream",
    timeout: 90000,
  });

  return new Promise((resolve, reject) => {
    const state = { buffer: "", fragments: new Map(), lastId: 0, messageId: null, error: null, finishReason: null };
    r.data.on("data", (chunk) => parseSSE(state, chunk));
    r.data.on("end", () => {
      if (state.error) return reject(new Error(state.error + (state.finishReason ? " (" + state.finishReason + ")" : "")));
      resolve(collect(state));
    });
    r.data.on("error", reject);
  });
}

export async function waitFile(token, fileId) {
  for (let i = 0; i < 60; i++) {
    const r = await axios.get("https://chat.deepseek.com/api/v0/file/fetch_files", {
      params: { file_ids: fileId },
      headers: { ...headers, authorization: `Bearer ${token}` },
      timeout: 15000,
    });
    const file = r.data?.data?.biz_data?.files?.find((f) => f.id === fileId);
    if (file && file.status === "SUCCESS") return file;
    if (file && (file.status === "FAILED" || file.status === "ERROR")) {
      throw new Error("Upload gagal: " + JSON.stringify(file));
    }
    await new Promise((res) => setTimeout(res, 1000));
  }
  throw new Error("Timeout menunggu pemrosesan file di server DeepSeek.");
}

export async function uploadFileBuffer(token, buf, filename = "file.bin", opts = {}) {
  const powToken = await getPowToken(token, "/api/v0/file/upload_file");
  const boundary = "----DeepSeek" + crypto.randomBytes(16).toString("hex");
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${path.basename(filename)}"\r\nContent-Type: application/octet-stream\r\n\r\n`
    ),
    buf,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);

  const r = await axios.post("https://chat.deepseek.com/api/v0/file/upload_file", body, {
    headers: {
      ...headers,
      authorization: `Bearer ${token}`,
      "x-ds-pow-response": powToken,
      "x-thinking-enabled": opts.thinking ? "1" : "0",
      "x-file-size": String(buf.length),
      "x-model-type": opts.modelType || "default",
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    timeout: 45000,
  });

  const biz = r.data?.data;
  if (r.data?.code !== 0 || biz?.biz_code !== 0) {
    throw new Error("Upload gagal: " + (biz?.biz_msg || JSON.stringify(biz)));
  }
  return waitFile(token, biz.biz_data.id);
}

export async function uploadFile(token, filePath, opts = {}) {
  const buf = fs.readFileSync(filePath);
  return uploadFileBuffer(token, buf, path.basename(filePath), opts);
}

export async function chatWithBuffer(token, buf, filename, prompt, sessionId, parentMessageId = null, opts = {}) {
  const file = await uploadFileBuffer(token, buf, filename, opts);
  const result = await chat(token, prompt, sessionId, parentMessageId, { ...opts, fileIds: [file.id] });
  result.file = file;
  return result;
}

export async function chatWithFile(token, filePath, prompt, sessionId, parentMessageId = null, opts = {}) {
  const file = await uploadFile(token, filePath, opts);
  const result = await chat(token, prompt, sessionId, parentMessageId, { ...opts, fileIds: [file.id] });
  result.file = file;
  return result;
}

export async function chatWithImage(token, imagePath, prompt, sessionId, parentMessageId = null, opts = {}) {
  return chatWithFile(token, imagePath, prompt, sessionId, parentMessageId, opts);
}

export function normalizeToken(rawToken) {
  let clean = String(rawToken || "").trim().replace(/^Bearer\s+/i, "");
  // Jika user langsung copy JSON {"value":"..."} atau JS preview {value: "..."} dari LocalStorage
  if (clean.startsWith("{")) {
    try {
      const parsed = JSON.parse(clean);
      if (parsed?.value) clean = String(parsed.value).trim();
    } catch {
      const match = clean.match(/(?:["']?value["']?)\s*:\s*["']([^"']+)["']/);
      if (match?.[1]) clean = match[1].trim();
    }
  }
  return clean.replace(/^["']|["']$/g, "").trim();
}

export function readToken() {
  for (const file of [DATA_TOKEN_PATH, ROOT_TOKEN_PATH]) {
    try {
      if (fs.existsSync(file)) {
        const t = normalizeToken(fs.readFileSync(file, "utf8"));
        if (t) return t;
      }
    } catch {}
  }

  const envToken = normalizeToken(process.env.DS_TOKEN || process.env.DEEPSEEK_TOKEN || "");
  return envToken || null;
}

export function saveToken(rawToken) {
  const clean = normalizeToken(rawToken);
  if (!clean) throw new Error("Token tidak boleh kosong.");

  const dir = path.dirname(DATA_TOKEN_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(DATA_TOKEN_PATH, clean, "utf8");
  return clean;
}

export default {
  headers,
  readToken,
  saveToken,
  createSession,
  chat,
  uploadFile,
  uploadFileBuffer,
  waitFile,
  chatWithBuffer,
  chatWithFile,
  chatWithImage,
  solvePow,
  getPowToken,
  parseSSE,
  collect,
  applyEvent,
};
