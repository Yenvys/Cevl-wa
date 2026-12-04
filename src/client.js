import {
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  makeWASocket,
  useMultiFileAuthState,
  Browsers,
} from "baileys";
import chalk from "chalk";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import pino from "pino";
import qrcode from "qrcode-terminal";
import readline from "node:readline";
import wrapSocket, { getMessageFromStoreById, groupCache } from "./helper.js";
import DATA_PATHS from "./paths.js";

const WA_VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let cachedWaVersion = null;
let cachedWaVersionAt = 0;

let activeSock = null;
let activeGeneration = 0;
let activeReconnectTimer = null;
let activeStableTimer = null;
let isConnectionOpen = false;
let isReconnecting = false;
let lastOpenAt = 0;
let lastActivityAt = 0;
let recentDecryptErrors = [];

export const getActiveSock = () => activeSock;

export function getConnectionHealth() {
  return {
    isOpen: isConnectionOpen && Boolean(activeSock?.ws?.isOpen),
    wsOpen: Boolean(activeSock?.ws?.isOpen),
    isReconnecting,
    lastOpenAt,
    lastActivityAt,
    recentDecryptErrorCount: recentDecryptErrors.filter((t) => Date.now() - t < 60000).length,
  };
}

function createBaileysErrorLogger() {
  return pino(
    { level: "error" },
    {
      write(raw) {
        let msg = "";
        try {
          const parsed = JSON.parse(raw);
          msg = parsed.msg || parsed.err?.message || parsed.error?.message || "";
        } catch {
          msg = String(raw || "").trim();
        }
        if (!msg) return;

        console.error(`\x1b[31m[BAILEYS_ERR]\x1b[0m ${msg}`);
        if (/bad mac|decrypt|no session|prekey/i.test(msg)) {
          const now = Date.now();
          recentDecryptErrors = recentDecryptErrors.filter((t) => now - t < 60000);
          recentDecryptErrors.push(now);
          if (recentDecryptErrors.length >= 5) {
            console.warn(
              chalk.yellow(
                `[SESSION_WARN] Terdeteksi ${recentDecryptErrors.length}x gagal dekripsi pesan dalam 1 menit (Signal key mismatch).`
              )
            );
          }
        }
      },
    }
  );
}

const ask = (text) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(text, (ans) => {
      rl.close();
      resolve(ans.trim());
    })
  );
};

async function resolveLatestWaVersion(logger) {
  if (cachedWaVersion && Date.now() - cachedWaVersionAt < WA_VERSION_CACHE_TTL_MS) {
    return cachedWaVersion;
  }

  try {
    const waWeb = await fetchLatestWaWebVersion();
    if (waWeb?.version?.length === 3 && !waWeb.error) {
      cachedWaVersion = waWeb.version;
      cachedWaVersionAt = Date.now();
      return cachedWaVersion;
    }
  } catch (err) {
    logger?.warn?.("WA_VER", `Gagal fetch WaWeb version: ${err.message}`);
  }

  if (cachedWaVersion) return cachedWaVersion;
  const fallback = await fetchLatestBaileysVersion();
  cachedWaVersion = fallback.version;
  cachedWaVersionAt = Date.now();
  return cachedWaVersion;
}

export async function forceReconnect(reason = "Watchdog recovery") {
  const sock = activeSock;
  if (!sock || isReconnecting) return false;
  console.log(chalk.yellow(`\n[WATCHDOG] Memicu reconnect bersih: ${reason}`));
  try {
    sock.end(new Error(reason));
  } catch {
    try {
      sock.ws?.close?.();
    } catch {}
  }
  return true;
}

export async function startSock(sessionId, logger, onSocketReady, _retryCount = 0, _loginState = {}) {
  const MAX_RETRIES = 10;
  const STABLE_CONNECTION_MS = 15000;
  const sessionDir = DATA_PATHS.sessionDir(sessionId);

  if (!fsSync.existsSync(path.dirname(sessionDir))) await fs.mkdir(path.dirname(sessionDir), { recursive: true });

  if (activeReconnectTimer) {
    clearTimeout(activeReconnectTimer);
    activeReconnectTimer = null;
  }

  const generation = ++activeGeneration;
  isReconnecting = false;

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);

  let credsSaveQueue = Promise.resolve();
  const enqueueSaveCreds = () => {
    credsSaveQueue = credsSaveQueue.then(() => saveCreds()).catch(() => {});
    return credsSaveQueue;
  };

  let loginMethod = _loginState.loginMethod || "";
  let phoneNumber = _loginState.phoneNumber || "";

  // Tanyakan metode login SEBELUM membuka WebSocket agar handshake tidak timeout/putus saat menunggu input
  if (!state.creds.registered && !loginMethod) {
    console.log(`\n${chalk.cyan.bold("┌──────────────────────────────────┐")}`);
    console.log(`${chalk.cyan.bold("│")}   PILIH METODE LOGIN :           ${chalk.cyan.bold("│")}`);
    console.log(`${chalk.cyan.bold("│")}   1. Pairing Code (Nomor WA)     ${chalk.cyan.bold("│")}`);
    console.log(`${chalk.cyan.bold("│")}   2. QR Code (Scan)              ${chalk.cyan.bold("│")}`);
    console.log(`${chalk.cyan.bold("└──────────────────────────────────┘")}`);

    loginMethod = await ask(chalk.yellow.bold(" Masukkan pilihan (1/2): "));

    if (loginMethod === "1") {
      phoneNumber = process.env.PAIRING_NUMBER || "";
      if (!phoneNumber) {
        phoneNumber = await ask(chalk.bgMagenta.white.bold(" Masukan Nomer Bot (Contoh: 628xxx): "));
      }
      phoneNumber = phoneNumber.replace(/[^\d]/g, "");
      if (!phoneNumber) {
        logger.error("PAIRING", "Nomor WhatsApp tidak valid.");
        process.exit(1);
      }
    }
  }

  const version = await resolveLatestWaVersion(logger);
  const baileysLogger = createBaileysErrorLogger();

  const sock = makeWASocket({
    version,
    logger: baileysLogger,
    printQRInTerminal: false,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, baileysLogger),
    },
    browser: Browsers.ubuntu("Chrome"),
    markOnlineOnConnect: true,
    generateHighQualityLinkPreview: true,
    keepAliveIntervalMs: 30000,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    retryRequestDelayMs: 500,
    maxMsgRetryCount: 5,
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    cachedGroupMetadata: async (jid) => groupCache.get(jid),
    getMessage: async (key) => (key?.id ? getMessageFromStoreById(key.id) || undefined : undefined),
  });

  activeSock = sock;

  // Pasang wrapper & event handler sebelum connection === "open" agar ev.flush() tidak lolos tanpa listener
  await wrapSocket(sock);
  if (onSocketReady) await onSocketReady(sock, { isReconnect: _retryCount > 0, isOpenEvent: false });

  sock.ev.on("creds.update", enqueueSaveCreds);
  sock.ev.on("messages.upsert", () => {
    if (generation === activeGeneration) lastActivityAt = Date.now();
  });

  let pairingRequested = false;
  let retryCount = _retryCount;
  let handledClose = false;

  const requestPairing = async (retries = 0) => {
    if (generation !== activeGeneration || handledClose) return;
    try {
      const rawCode = await sock.requestPairingCode(phoneNumber, "WUWUWAWA");
      const code = rawCode?.match(/.{1,4}/g)?.join("-") || rawCode;
      console.log(`\n${chalk.black(chalk.bgCyan.bold(` Pairing Code: ${code} `))}\n`);
    } catch (e) {
      if (retries < 5 && generation === activeGeneration && !handledClose) {
        console.log(chalk.yellow(`[RETRY] Menunggu socket siap untuk pairing... (${retries + 1}/5) - ${e?.message || e}`));
        setTimeout(() => requestPairing(retries + 1), 3000);
      } else {
        logger.error("PAIRING", `Gagal request pairing code setelah 5 percobaan: ${e?.message || e}`);
      }
    }
  };

  return new Promise((resolve, reject) => {
    let resolvedInitial = false;

    sock.ev.on("connection.update", async (update) => {
      if (generation !== activeGeneration) return;

      const { connection, lastDisconnect, qr } = update;
      lastActivityAt = Date.now();

      if (qr && !sock.authState.creds.registered) {
        if (loginMethod === "1" && !pairingRequested) {
          pairingRequested = true;
          requestPairing();
        } else if (loginMethod === "2") {
          qrcode.generate(qr, { small: true });
        }
      }

      if (connection === "open") {
        isConnectionOpen = true;
        isReconnecting = false;
        lastOpenAt = Date.now();
        lastActivityAt = lastOpenAt;

        if (activeStableTimer) clearTimeout(activeStableTimer);
        activeStableTimer = setTimeout(() => {
          if (generation === activeGeneration && isConnectionOpen) {
            retryCount = 0;
          }
        }, STABLE_CONNECTION_MS);

        console.log(chalk.greenBright.bold(`\n Yenvy Connected Successfully! \n`));
        if (onSocketReady) await onSocketReady(sock, { isReconnect: _retryCount > 0, isOpenEvent: true });

        if (!resolvedInitial) {
          resolvedInitial = true;
          resolve(sock);
        }
      }

      if (connection === "close") {
        if (handledClose) return;
        handledClose = true;
        isConnectionOpen = false;

        if (activeStableTimer) {
          clearTimeout(activeStableTimer);
          activeStableTimer = null;
        }

        const statusCode = lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.statusCode;
        const reason = lastDisconnect?.error?.message || "No Message";

        // Jika sebelumnya sempat connect stabil (>15s), reset hitungan retry agar tidak mati di 10x disconnect normal
        if (lastOpenAt && Date.now() - lastOpenAt >= STABLE_CONNECTION_MS) {
          retryCount = 0;
        }

        console.log(`\x1b[1;31m[DEBUG KONEKSI]\x1b[0m status=${statusCode} retry=${retryCount + 1}/${MAX_RETRIES} reason=${reason}`);

        if (statusCode === DisconnectReason.loggedOut) {
          console.log(chalk.red(`\n[FATAL] Session Logout. Menghapus session...`));
          await credsSaveQueue;
          if (fsSync.existsSync(sessionDir)) await fs.rm(sessionDir, { recursive: true, force: true });
          process.exit(1);
        }

        if (statusCode === DisconnectReason.connectionReplaced) {
          console.log(
            chalk.yellow(
              `\n[WARN] Koneksi digantikan sesi lain (status=440). Pastikan tidak ada 2 proses bot memakai sesi yang sama!`
            )
          );
        }

        if (retryCount >= MAX_RETRIES) {
          console.log(chalk.red(`\n[FATAL] Gagal reconnect setelah ${MAX_RETRIES} percobaan beruntun. Keluar...`));
          process.exit(1);
        }

        isReconnecting = true;

        try {
          await credsSaveQueue;
        } catch {}

        try {
          sock.ws?.close?.();
        } catch {}
        try {
          sock.end(new Error("Reconnect"));
        } catch {}
        try {
          sock.ev.removeAllListeners();
        } catch {}

        const isRestartRequired = statusCode === DisconnectReason.restartRequired;
        const delay = isRestartRequired ? 1000 : Math.min(3000 * Math.pow(2, retryCount), 60000);
        const nextRetry = isRestartRequired ? 0 : retryCount + 1;

        console.log(chalk.yellow(`\n[RECONNECT] Percobaan ${retryCount + 1}/${MAX_RETRIES} dalam ${delay / 1000}s...`));
        activeReconnectTimer = setTimeout(() => {
          activeReconnectTimer = null;
          if (generation !== activeGeneration) return;
          startSock(sessionId, logger, onSocketReady, nextRetry, { loginMethod, phoneNumber })
            .then((newSock) => {
              if (!resolvedInitial) {
                resolvedInitial = true;
                resolve(newSock);
              }
            })
            .catch((err) => {
              if (!resolvedInitial) {
                resolvedInitial = true;
                reject(err);
              }
            });
        }, delay);
      }
    });
  });
}
