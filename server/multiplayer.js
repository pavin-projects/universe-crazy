import { randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";

const LOBBY_MAX_PLAYERS = 6;
const LOBBY_MIN_PLAYERS = 2;
const MAX_KIND_LENGTH = 40;
const MAX_SOCKET_PAYLOAD_BYTES = 64 * 1024;
const HEARTBEAT_MS = 15000;
const STATE_RATE_LIMIT_PER_SECOND = 30;
const MAX_HIT_VALUE = 100;

function send(ws, message) {
  if (ws.readyState !== ws.OPEN) return;
  try {
    ws.send(JSON.stringify(message));
  } catch (error) {
    console.error("Socket send failed:", error.message);
  }
}

function validSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return false;
  const numbers = ["x", "y", "z", "vx", "vy", "vz", "facing", "hp", "damage", "stocks",
    "invulnerable", "respawn", "attackPose", "kickPose", "poseTimer", "hitFlash", "powerBoost"];
  const flags = ["grounded", "crouching", "falling", "eliminated"];
  return numbers.every((key) => Number.isFinite(snapshot[key]))
    && flags.every((key) => typeof snapshot[key] === "boolean")
    && (snapshot.facing === 1 || snapshot.facing === -1)
    && snapshot.hp >= 0 && snapshot.hp <= 100
    && snapshot.damage >= 0
    && Number.isInteger(snapshot.stocks) && snapshot.stocks >= 0 && snapshot.stocks <= 4;
}

function validProjectile(projectile) {
  if (!projectile || typeof projectile !== "object" || Array.isArray(projectile)) return false;
  const coordinates = ["x", "y", "z"];
  const velocities = ["vx", "vy", "vz"];
  return coordinates.every((key) => Number.isFinite(projectile[key]) && Math.abs(projectile[key]) <= 1000)
    && velocities.every((key) => Number.isFinite(projectile[key]) && Math.abs(projectile[key]) <= 100)
    && Number.isFinite(projectile.speed) && projectile.speed >= 0 && projectile.speed <= 100
    && Number.isFinite(projectile.life) && projectile.life > 0 && projectile.life <= 7
    && Number.isFinite(projectile.radius) && projectile.radius > 0 && projectile.radius <= 2
    && ["sphere", "star", "wave", "banana"].includes(projectile.shape)
    && typeof projectile.color === "string" && /^#[0-9a-f]{6}$/i.test(projectile.color)
    && typeof projectile.emissive === "string" && /^#[0-9a-f]{6}$/i.test(projectile.emissive)
    && typeof projectile.hazard === "boolean" && typeof projectile.boomerang === "boolean"
    && typeof projectile.homing === "boolean";
}

function inRange(value, max) {
  return Number.isFinite(value) && value >= 0 && value <= max;
}

// Consumes one slot of the per-socket budget for the current one-second window.
function allowStateMessage(ws) {
  const now = Date.now();
  if (now - ws.rateWindowStart >= 1000) {
    ws.rateWindowStart = now;
    ws.rateCount = 0;
  }
  ws.rateCount += 1;
  return ws.rateCount <= STATE_RATE_LIMIT_PER_SECOND;
}

export function createMultiplayer({ findAccount, recordResult }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_SOCKET_PAYLOAD_BYTES });
  const sockets = new Set();
  const rooms = new Map();
  let lobby = null;

  function broadcast(message) {
    for (const ws of sockets) send(ws, message);
  }

  function lobbyState(ws) {
    return {
      type: "lobby",
      host: lobby.host.username,
      players: lobby.members.map((member) => member.username),
      max: LOBBY_MAX_PLAYERS,
      isHost: lobby.host === ws,
      isJoined: lobby.members.includes(ws)
    };
  }

  function broadcastLobby() {
    if (!lobby) return;
    for (const ws of sockets) send(ws, lobbyState(ws));
  }

  function closeLobby(reason) {
    if (!lobby) return;
    const closed = lobby;
    lobby = null;
    broadcast({ type: "lobby_closed", reason, host: closed.host.username });
  }

  function openLobby(host, kind) {
    host.kind = kind;
    lobby = { host, members: [host] };
    broadcastLobby();
  }

  function joinLobby(ws, kind) {
    if (lobby.members.includes(ws)) return;
    const name = ws.username.toLowerCase();
    if (lobby.members.some((member) => member.username.toLowerCase() === name)) {
      send(ws, { type: "lobby_error", error: "This account is already in the lobby." });
      return;
    }
    if (lobby.members.length >= LOBBY_MAX_PLAYERS) {
      send(ws, { type: "lobby_error", error: "This lobby is already full." });
      return;
    }
    ws.kind = kind;
    lobby.members.push(ws);
    if (lobby.members.length === LOBBY_MAX_PLAYERS) {
      startRoom(lobby.members);
      closeLobby("started");
    } else {
      broadcastLobby();
    }
  }

  function leaveLobby(ws) {
    if (!lobby || !lobby.members.includes(ws)) return;
    if (lobby.host === ws) {
      closeLobby("host_left");
      return;
    }
    lobby.members = lobby.members.filter((member) => member !== ws);
    broadcastLobby();
  }

  function startRoom(members) {
    const room = { id: randomUUID(), players: new Map(), reported: new Set() };
    rooms.set(room.id, room);
    members.forEach((ws, slot) => {
      ws.slot = slot;
      ws.roomId = room.id;
      room.players.set(slot, ws);
    });
    const arenaSeed = Math.random();
    const roster = members.map((ws) => describe(ws));
    members.forEach((ws) => send(ws, { type: "match_start", slot: ws.slot, arenaSeed, players: roster }));
  }

  function leaveRoom(ws) {
    const room = rooms.get(ws.roomId);
    const slot = ws.slot;
    ws.roomId = null;
    ws.slot = null;
    if (!room) return;
    room.players.delete(slot);
    for (const other of room.players.values()) {
      send(other, { type: "player_left", slot });
    }
    if (room.players.size === 0) rooms.delete(room.id);
  }

  // Guests never have an account, so they always show the "none" skin.
  function describe(ws) {
    const account = ws.guest ? null : findAccount(ws.username);
    return { slot: ws.slot, username: ws.username, kind: ws.kind, skin: account ? account.skin : "none" };
  }

  function handleSocketMessage(ws, raw) {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!message || typeof message !== "object" || Array.isArray(message)) return;

    if (message.type === "host" || message.type === "join") {
      if (typeof message.kind !== "string" || message.kind.length > MAX_KIND_LENGTH) return;
      if (ws.roomId) return;
      if (lobby) {
        joinLobby(ws, message.kind);
      } else if (message.type === "host") {
        openLobby(ws, message.kind);
      } else {
        send(ws, { type: "lobby_error", error: "There is no open lobby to join." });
      }
      return;
    }

    if (message.type === "leave_lobby") {
      leaveLobby(ws);
      return;
    }

    if (message.type === "start_lobby") {
      if (!lobby || lobby.host !== ws) {
        send(ws, { type: "lobby_error", error: "Only the lobby host can start the match." });
      } else if (lobby.members.length < LOBBY_MIN_PLAYERS) {
        send(ws, { type: "lobby_error", error: "At least two players are needed to start." });
      } else {
        startRoom(lobby.members);
        closeLobby("started");
      }
      return;
    }

    if (message.type === "leave") {
      leaveLobby(ws);
      leaveRoom(ws);
      return;
    }

    if (message.type === "result") {
      const room = rooms.get(ws.roomId);
      if (!room || room.reported.has(ws.slot)) return;
      room.reported.add(ws.slot);
      if (ws.guest) return;
      const account = recordResult(ws.username, Boolean(message.won));
      if (account) send(ws, { type: "result_saved", wins: account.wins, matches: account.matches });
      return;
    }

    if (message.type === "state") {
      if (!allowStateMessage(ws)) return;
      const room = rooms.get(ws.roomId);
      if (!room) return;
      if (!validSnapshot(message.snapshot)) {
        send(ws, { type: "protocol_error", error: "Invalid fighter state was not sent." });
        return;
      }
      for (const other of room.players.values()) {
        if (other !== ws) send(other, { type: "state", slot: ws.slot, snapshot: message.snapshot });
      }
      return;
    }

    if (message.type === "projectile") {
      const room = rooms.get(ws.roomId);
      if (!room) return;
      if (!validProjectile(message.projectile)) {
        send(ws, { type: "protocol_error", error: "Invalid projectile was not sent." });
        return;
      }
      for (const other of room.players.values()) {
        if (other !== ws) send(other, { type: "projectile", slot: ws.slot, projectile: message.projectile });
      }
      return;
    }

    if (message.type === "hit") {
      const room = rooms.get(ws.roomId);
      if (!room || !Number.isInteger(message.target)) return;
      const target = room.players.get(message.target);
      if (!target || target === ws) return;
      if (!inRange(message.damage, MAX_HIT_VALUE) || !inRange(message.force, MAX_HIT_VALUE)) return;
      send(target, { type: "hit", from: ws.slot, damage: message.damage, force: message.force });
    }
  }

  function attach(ws, session) {
    ws.username = session.username;
    ws.guest = Boolean(session.guest);
    ws.roomId = null;
    ws.kind = null;
    ws.slot = null;
    ws.isAlive = true;
    ws.rateWindowStart = 0;
    ws.rateCount = 0;
    sockets.add(ws);
    ws.on("pong", () => {
      ws.isAlive = true;
    });
    ws.on("message", (raw) => {
      try {
        handleSocketMessage(ws, raw);
      } catch (error) {
        console.error("Socket message failed:", error);
      }
    });
    // Without an error listener, a broken socket would crash the whole server and every match on it.
    ws.on("error", (error) => console.error("Socket error:", error.message));
    ws.on("close", () => {
      sockets.delete(ws);
      try {
        leaveLobby(ws);
        leaveRoom(ws);
      } catch (error) {
        console.error("Socket cleanup failed:", error);
      }
    });
    if (lobby) send(ws, lobbyState(ws));
  }

  // Pings every socket each interval and terminates any that did not answer the previous ping.
  const heartbeat = setInterval(() => {
    for (const ws of sockets) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      if (ws.readyState === ws.OPEN) ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return {
    handleSocketUpgrade(req, socket, head, session) {
      wss.handleUpgrade(req, socket, head, (ws) => attach(ws, session));
    },
    close() {
      clearInterval(heartbeat);
      for (const ws of sockets) ws.terminate();
      wss.close();
    }
  };
}
