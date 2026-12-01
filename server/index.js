import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { skinById, unlockedSkins } from "../shared/skins.js";
import {
  checkLogin,
  createAccount,
  findAccount,
  publicAccount,
  recordResult,
  setSkin,
  topAccountsByWins,
  validateSignup
} from "./store.js";
import { createMultiplayer } from "./multiplayer.js";

const PORT = Number(process.env.PORT) || 8787;
const MAX_BODY_BYTES = 4096;
const GUEST_NAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;

// token -> { username, guest, expires }. Guests never count as accounts, so their wins and skins can't leak onto a real account.
const sessions = new Map();
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(new Error("Invalid JSON."));
      }
    });
    req.on("error", reject);
  });
}

function tokenFrom(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
}

function resolveSession(token) {
  const session = token ? sessions.get(token) : null;
  if (!session) return null;
  if (session.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function sessionAccount(req) {
  const session = resolveSession(tokenFrom(req));
  return session && !session.guest ? findAccount(session.username) : null;
}

function startSession(username, guest = false) {
  const now = Date.now();
  for (const [key, session] of sessions) {
    if (session.expires < now) sessions.delete(key);
  }
  const token = randomBytes(32).toString("hex");
  sessions.set(token, { username, guest, expires: now + SESSION_TTL_MS });
  return token;
}

async function handleApi(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/me") {
    const account = sessionAccount(req);
    if (!account) return sendJson(res, 401, { error: "Not signed in." });
    return sendJson(res, 200, { account: publicAccount(account), skins: unlockedSkins(account.wins) });
  }

  if (req.method === "GET" && url.pathname === "/api/leaderboard") {
    return sendJson(res, 200, { entries: topAccountsByWins(50) });
  }

  if (req.method === "POST" && url.pathname === "/api/signup") {
    const { username, password } = await readJson(req);
    const problem = validateSignup(username, password);
    if (problem) return sendJson(res, 400, { error: problem });
    const result = createAccount(username, password);
    if (result.error) return sendJson(res, 409, { error: result.error });
    const token = startSession(result.account.username);
    return sendJson(res, 201, { token, account: publicAccount(result.account) });
  }

  if (req.method === "POST" && url.pathname === "/api/login") {
    const { username, password } = await readJson(req);
    const account = checkLogin(username, password);
    if (!account) return sendJson(res, 401, { error: "Wrong username or password." });
    const token = startSession(account.username);
    return sendJson(res, 200, { token, account: publicAccount(account) });
  }

  if (req.method === "POST" && url.pathname === "/api/guest") {
    const { username } = await readJson(req);
    if (typeof username !== "string" || !GUEST_NAME_PATTERN.test(username)) {
      return sendJson(res, 400, { error: "Guest names are 3-16 letters, digits or underscores." });
    }
    if (findAccount(username)) {
      return sendJson(res, 409, { error: "That name belongs to an account. Log in or pick another name." });
    }
    const token = startSession(username, true);
    return sendJson(res, 201, { token, guest: username });
  }

  if (req.method === "POST" && url.pathname === "/api/logout") {
    const token = tokenFrom(req);
    if (token) sessions.delete(token);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && url.pathname === "/api/skin") {
    const account = sessionAccount(req);
    if (!account) return sendJson(res, 401, { error: "Not signed in." });
    const { skin } = await readJson(req);
    const chosen = skinById(skin);
    if (chosen.id !== skin || account.wins < chosen.wins) {
      return sendJson(res, 403, { error: "That skin is not unlocked yet." });
    }
    setSkin(account.username, chosen.id);
    return sendJson(res, 200, { account: publicAccount(account) });
  }

  return sendJson(res, 404, { error: "Not found." });
}

const multiplayer = createMultiplayer({ findAccount, recordResult });


export async function handleHttp(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (!url.pathname.startsWith("/api/")) {
    res.writeHead(404);
    res.end();
    return;
  }
  // Bearer tokens are sent in headers (no cookies), so any origin may call the API.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  try {
    await handleApi(req, res, url);
  } catch (error) {
    sendJson(res, 400, { error: error.message || "Bad request." });
  }
}

// Returns false when the request is not for the game socket.
export function handleUpgrade(req, socket, head) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (url.pathname !== "/ws") return false;
  const session = resolveSession(url.searchParams.get("token"));
  if (!session) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return true;
  }
  multiplayer.handleSocketUpgrade(req, socket, head, session);
  return true;
}

// Only listen when run directly (npm run server); Vite imports this module to host the game API itself.
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  createServer(handleHttp)
    .on("upgrade", (req, socket, head) => {
      if (!handleUpgrade(req, socket, head)) socket.destroy();
    })
    .listen(PORT, () => {
      console.log(`Universe Crazy server listening on http://localhost:${PORT}`);
    });
}
