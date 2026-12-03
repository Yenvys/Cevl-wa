import axios from "axios";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const BASE = "https://kube-appserver.simsimi.com:30443";
const APP_VERSION = "9.2.6";
const SESSION_FILE = path.join(process.cwd(), "data", "simi_session.json");

const session = {
  uuid: null,
  uid: null,
  fid: null,
  logUID: null,
};

let pendingInit = null;

function blake3(input, key) {
  const BLOCK = 64;
  const CHUNK = 1024;
  const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const PERM = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];
  const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

  function g(s, a, b, c, d, mx, my) {
    s[a] = (s[a] + s[b] + mx) >>> 0;
    s[d] = rotr(s[d] ^ s[a], 16);
    s[c] = (s[c] + s[d]) >>> 0;
    s[b] = rotr(s[b] ^ s[c], 12);
    s[a] = (s[a] + s[b] + my) >>> 0;
    s[d] = rotr(s[d] ^ s[a], 8);
    s[c] = (s[c] + s[d]) >>> 0;
    s[b] = rotr(s[b] ^ s[c], 7);
  }

  function roundFn(s, m) {
    g(s, 0, 4, 8, 12, m[0], m[1]);
    g(s, 1, 5, 9, 13, m[2], m[3]);
    g(s, 2, 6, 10, 14, m[4], m[5]);
    g(s, 3, 7, 11, 15, m[6], m[7]);
    g(s, 0, 5, 10, 15, m[8], m[9]);
    g(s, 1, 6, 11, 12, m[10], m[11]);
    g(s, 2, 7, 8, 13, m[12], m[13]);
    g(s, 3, 4, 9, 14, m[14], m[15]);
  }

  function compress(cv, blockWords, counter, blockLen, flags) {
    const s = [
      cv[0], cv[1], cv[2], cv[3], cv[4], cv[5], cv[6], cv[7],
      IV[0], IV[1], IV[2], IV[3],
      counter >>> 0, Math.floor(counter / 0x100000000) >>> 0, blockLen, flags,
    ];
    const m = blockWords;
    for (let r = 0; r < 7; r++) {
      roundFn(s, m);
      const prev = m.slice();
      for (let i = 0; i < 16; i++) m[i] = prev[PERM[i]];
    }
    const out = new Array(16);
    for (let i = 0; i < 8; i++) out[i] = (s[i] ^ s[i + 8]) >>> 0;
    for (let i = 0; i < 8; i++) out[i + 8] = (s[i + 8] ^ cv[i]) >>> 0;
    return out;
  }

  const wordsFromLE = (bytes, nWords) => {
    const w = new Array(nWords).fill(0);
    for (let i = 0; i < bytes.length && i < nWords * 4; i++) {
      w[i >> 2] |= bytes[i] << ((i & 3) * 8);
    }
    return w;
  };

  const CHUNK_START = 1;
  const CHUNK_END = 2;
  const PARENT = 4;
  const ROOT = 8;
  const KEYED_HASH = 16;

  input = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  const outLen = 32;

  let baseCv;
  let baseFlags = 0;
  if (key) {
    if (key.length !== 32) throw new Error("key must be 32 bytes");
    baseCv = wordsFromLE(key, 8);
    baseFlags = KEYED_HASH;
  } else {
    baseCv = IV.slice();
  }

  const compressCv = (cv, words, counter, blockLen, flags) => compress(cv, words, counter, blockLen, flags).slice(0, 8);

  function cvBytes(cv) {
    const b = new Uint8Array(32);
    for (let i = 0; i < 8; i++) {
      b[i * 4] = cv[i] & 0xff;
      b[i * 4 + 1] = (cv[i] >>> 8) & 0xff;
      b[i * 4 + 2] = (cv[i] >>> 16) & 0xff;
      b[i * 4 + 3] = (cv[i] >>> 24) & 0xff;
    }
    return b;
  }

  function hashChunk(chunk, counter) {
    let cv = baseCv.slice();
    const blocks = [];
    if (chunk.length === 0) blocks.push(new Uint8Array(0));
    for (let off = 0; off < chunk.length; off += BLOCK) {
      blocks.push(chunk.subarray(off, Math.min(off + BLOCK, chunk.length)));
    }
    const nBlocks = blocks.length;
    for (let i = 0; i < nBlocks; i++) {
      const last = i === nBlocks - 1;
      let fl = baseFlags;
      if (i === 0) fl |= CHUNK_START;
      if (last) fl |= CHUNK_END;
      const words = wordsFromLE(blocks[i], 16);
      if (last) {
        return { cvBefore: cv, words, counter, blockLen: blocks[i].length, flags: fl | ROOT };
      }
      cv = compressCv(cv, words, counter, blocks[i].length, fl);
    }
    return { cv };
  }

  function parentOutput(leftCv, rightCv) {
    const b = new Uint8Array(64);
    b.set(cvBytes(leftCv), 0);
    b.set(cvBytes(rightCv), 32);
    return {
      cvBefore: baseCv.slice(),
      words: wordsFromLE(b, 16),
      counter: 0,
      blockLen: BLOCK,
      flags: baseFlags | PARENT | ROOT,
    };
  }

  const chunks = [];
  for (let off = 0; off < input.length; off += CHUNK) {
    chunks.push(input.subarray(off, Math.min(off + CHUNK, input.length)));
  }

  let out;
  if (chunks.length === 0) {
    out = hashChunk(new Uint8Array(0), 0);
  } else if (chunks.length === 1) {
    out = hashChunk(chunks[0], 0);
  } else {
    const leafCv = chunks.map((c, i) => hashChunk(c, i).cv);
    let lvl = leafCv;
    let lastPair = null;
    while (lvl.length > 1) {
      const next = [];
      for (let i = 0; i < lvl.length; i += 2) {
        if (i + 1 < lvl.length) {
          lastPair = [lvl[i], lvl[i + 1]];
          const b = new Uint8Array(64);
          b.set(cvBytes(lvl[i]), 0);
          b.set(cvBytes(lvl[i + 1]), 32);
          next.push(compressCv(baseCv, wordsFromLE(b, 16), 0, BLOCK, baseFlags | PARENT));
        } else {
          next.push(lvl[i]);
        }
      }
      lvl = next;
    }
    out = parentOutput(lastPair[0], lastPair[1]);
  }

  const result = [];
  for (let i = 0; i * 32 < outLen; i++) {
    const r = compress(out.cvBefore, out.words.slice(), out.counter + i, out.blockLen, out.flags);
    for (let w = 0; w < 8; w++) {
      result.push(r[w] & 0xff, (r[w] >>> 8) & 0xff, (r[w] >>> 16) & 0xff, (r[w] >>> 24) & 0xff);
    }
  }
  return new Uint8Array(result.slice(0, outLen));
}

function genSignature(uid, uuid) {
  const enc = new TextEncoder();
  const key = new Uint8Array(32);
  key.set(enc.encode(String(uuid || "").slice(0, 10) + "0".repeat(22)).slice(0, 32));
  const msg = enc.encode(String(Number(uid) || 0));
  return Buffer.from(blake3(msg, key)).toString("hex");
}

function buildHeaders(uid, uuid = session.uuid) {
  return {
    Accept: "application/json, text/plain, */*",
    "Accept-Encoding": "gzip",
    os: "a",
    av: APP_VERSION,
    "x-signature": genSignature(uid, uuid),
    "Content-Type": "application/json",
    "User-Agent": "okhttp/4.10.0",
  };
}

function genUuid() {
  return crypto.randomBytes(8).toString("hex") + Date.now();
}

function buildBase(lc = "id") {
  return {
    av: APP_VERSION,
    os: "a",
    lc,
    cc: lc === "id" ? "ID" : lc.toUpperCase(),
    tz: "Asia/Jakarta",
    cv: "",
    uid: session.uid,
    fid: session.fid,
    logUID: session.logUID,
    reg_now_days: 0,
  };
}

function loadSavedSession() {
  try {
    if (!fs.existsSync(SESSION_FILE)) return false;
    const saved = JSON.parse(fs.readFileSync(SESSION_FILE, "utf-8"));
    if (saved?.uuid && saved?.uid) {
      session.uuid = saved.uuid;
      session.uid = Number(saved.uid);
      session.fid = saved.fid || null;
      session.logUID = String(saved.uid);
      return true;
    }
  } catch {}
  return false;
}

function saveSessionFile() {
  try {
    fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
    fs.writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2));
  } catch {}
}

async function api(endpoint, body) {
  const uid = body?.uid ?? session.uid ?? 0;
  const r = await axios.post(`${BASE}/${endpoint}`, body, {
    headers: { ...buildHeaders(uid, session.uuid), Referer: `${BASE}/` },
    timeout: 15000,
    validateStatus: () => true,
  });
  return r.data;
}

export async function registerSimi(uuid = genUuid(), lc = "id") {
  const body = {
    lc,
    cc: lc === "id" ? "ID" : lc.toUpperCase(),
    os: "a",
    type: "ad",
    uuid,
    version: APP_VERSION,
    timezone: "Asia/Jakarta",
  };
  const r = await axios.post(`${BASE}/user/user_register`, body, {
    headers: { ...buildHeaders(0, uuid), Referer: `${BASE}/` },
    timeout: 15000,
    validateStatus: () => true,
  });
  const d = r.data;
  if (!d?.uid) return { ok: false, status: r.status, error: d };

  session.uuid = uuid;
  session.uid = Number(d.uid);
  session.fid = d.fid || null;
  session.logUID = String(d.uid);
  saveSessionFile();
  return { ok: true, ...session };
}

export async function ensureSimiSession(forceNew = false) {
  if (!forceNew && session.uid && session.uuid) return { ok: true, ...session };
  if (pendingInit) return pendingInit;

  pendingInit = (async () => {
    try {
      if (!forceNew && loadSavedSession()) {
        const u = await api("user/get_uid", { uuid: session.uuid, os: "a" }).catch(() => null);
        if (u?.uid) {
          session.uid = Number(u.uid);
          session.logUID = String(u.uid);
          if (!session.fid) {
            const my = await api("fi_profile/my_fi_list", { uid: session.uid }).catch(() => null);
            const list = my?.FI_List || my?.FI_list || [];
            if (list.length) session.fid = list[0].fid;
          }
          saveSessionFile();
          return { ok: true, ...session };
        }
      }
      return await registerSimi(genUuid());
    } finally {
      pendingInit = null;
    }
  })();

  return pendingInit;
}

export async function checkSimiBan() {
  await ensureSimiSession();
  const r = await api("fi_chat/check_uid_ban_info", { ...buildBase(), target_uid: session.uid });
  return { ok: true, isBan: Boolean(r?.is_ban), remainSeconds: r?.remain_seconds || 0 };
}

export async function simsimiChat(message, opts = {}) {
  const lc = opts.lc || "id";
  const freeLevel = Math.min(4, Math.max(1, Number(opts.free_level ?? 4) || 4));

  await ensureSimiSession();

  const attempt = async () => {
    const body = { ...buildBase(lc), message, free_level: freeLevel };
    const r = await api("simtalk/get_talk_set", body);
    return r?.sentence?.trim() || r?.origin_sentence?.trim() || "";
  };

  let reply = await attempt();
  if (!reply) {
    const ban = await checkSimiBan().catch(() => ({ isBan: false }));
    if (ban.isBan || !reply) {
      await ensureSimiSession(true);
      reply = await attempt();
    }
  }

  return reply;
}
