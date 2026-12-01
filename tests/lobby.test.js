import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { WebSocket } from "ws";

test("lobbies start with two or six players and relay room events", async (t) => {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const fixture = mkdtempSync(join(root, ".lobby-test-"));
  const sockets = [];
  let server;
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    if (server) await new Promise((resolve) => server.close(resolve));
    rmSync(fixture, { recursive: true, force: true });
  });
  mkdirSync(join(fixture, "server"));
  mkdirSync(join(fixture, "shared"));
  cpSync(join(root, "package.json"), join(fixture, "package.json"));
  cpSync(join(root, "server", "index.js"), join(fixture, "server", "index.js"));
  cpSync(join(root, "server", "store.js"), join(fixture, "server", "store.js"));
  cpSync(join(root, "server", "multiplayer.js"), join(fixture, "server", "multiplayer.js"));
  cpSync(join(root, "shared", "skins.js"), join(fixture, "shared", "skins.js"));

  const { handleHttp, handleUpgrade } = await import(pathToFileURL(join(fixture, "server", "index.js")));
  server = createServer(handleHttp);
  server.on("upgrade", (req, socket, head) => {
    if (!handleUpgrade(req, socket, head)) socket.destroy();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function connect(token) {
    const socket = new WebSocket(`${base.replace("http:", "ws:")}/ws?token=${token}`);
    sockets.push(socket);
    const messages = [];
    socket.on("message", (data) => messages.push(JSON.parse(data)));
    await new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    return {
      socket,
      messages,
      send: (message) => socket.send(JSON.stringify(message)),
      async next(type, predicate = () => true) {
        const deadline = Date.now() + 3000;
        while (Date.now() < deadline) {
          const index = messages.findIndex((message) => message.type === type && predicate(message));
          if (index >= 0) return messages.splice(index, 1)[0];
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.fail(`Timed out waiting for ${type}`);
      }
    };
  }

  const clients = [];
  const tokens = [];
  for (let index = 0; index < 6; index += 1) {
    const response = await fetch(`${base}/api/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: `player${index}`, password: "test-password" })
    });
    assert.equal(response.status, 201);
    const token = (await response.json()).token;
    tokens.push(token);
    clients.push(await connect(token));
  }
  const [host, guest] = clients;
  host.send(null);
  host.send({ type: "host", kind: "bumble" });
  const hosted = await host.next("lobby", (message) => message.players.length === 1);
  assert.equal(hosted.isHost, true);
  assert.equal(hosted.isJoined, true);
  const otherTab = await connect(tokens[0]);
  const otherTabLobby = await otherTab.next("lobby");
  assert.equal(otherTabLobby.isHost, false);
  assert.equal(otherTabLobby.isJoined, false);
  otherTab.send({ type: "join", kind: "bumble" });
  assert.match((await otherTab.next("lobby_error")).error, /already in the lobby/i);
  host.send({ type: "start_lobby" });
  assert.match((await host.next("lobby_error")).error, /two players/i);
  guest.send({ type: "join", kind: "robot" });
  await host.next("lobby", (message) => message.players.length === 2);
  guest.send({ type: "start_lobby" });
  assert.match((await guest.next("lobby_error")).error, /host/i);
  host.send({ type: "start_lobby" });
  const twoStarts = await Promise.all([host.next("match_start"), guest.next("match_start")]);
  assert.equal(twoStarts[0].players.length, 2);
  assert.equal(twoStarts[0].arenaSeed, twoStarts[1].arenaSeed);
  guest.send({ type: "leave" });
  assert.equal((await host.next("player_left")).slot, twoStarts[1].slot);
  host.send({ type: "leave" });

  host.send({ type: "host", kind: "bumble" });
  await host.next("lobby", (message) => message.players.length === 1);
  for (let index = 1; index < clients.length; index += 1) {
    clients[index].send({ type: "join", kind: "robot" });
    if (index < 5) await host.next("lobby", (message) => message.players.length === index + 1);
  }
  const starts = await Promise.all(clients.map((client) => client.next("match_start")));
  assert.deepEqual(starts.map((message) => message.slot), [0, 1, 2, 3, 4, 5]);
  assert.ok(starts.every((message) => message.players.length === 6 && message.arenaSeed === starts[0].arenaSeed));
  clients[5].send({ type: "state", snapshot: { x: 42 } });
  assert.match((await clients[5].next("protocol_error")).error, /invalid fighter state/i);
  const snapshot = {
    x: 42, y: 1, z: 0, vx: 0, vy: 0, vz: 0, facing: 1,
    hp: 100, damage: 0, stocks: 3, invulnerable: 0, respawn: 0,
    attackPose: 0, kickPose: 0, poseTimer: 0, hitFlash: 0, powerBoost: 0,
    grounded: true, crouching: false, falling: false, eliminated: false
  };
  clients[5].send({ type: "state", snapshot });
  const state = await host.next("state");
  assert.deepEqual(state.snapshot, snapshot);
  assert.equal(state.slot, 5);
  const projectile = {
    x: 2, y: 1, z: 0, vx: 15, vy: 0, vz: 0, speed: 15, life: 1.5, radius: 0.27,
    shape: "sphere", color: "#ffe36f", emissive: "#ff9d35", hazard: false, boomerang: false, homing: false
  };
  clients[5].send({ type: "projectile", projectile });
  const shot = await host.next("projectile");
  assert.equal(shot.slot, 5);
  assert.deepEqual(shot.projectile, projectile);
  clients[5].send({ type: "projectile", projectile: { ...projectile, radius: 100 } });
  assert.match((await clients[5].next("protocol_error")).error, /invalid projectile/i);
  clients[5].send({ type: "leave" });
  assert.equal((await host.next("player_left")).slot, 5);

  const guestAccepted = await fetch(`${base}/api/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "guest_one" })
  });
  assert.equal(guestAccepted.status, 201);
  const guestSocket = await connect((await guestAccepted.json()).token);
  guestSocket.send({ type: "host", kind: "bumble" });
  assert.equal((await guestSocket.next("lobby")).host, "guest_one");
  const taken = await fetch(`${base}/api/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "PLAYER0" })
  });
  assert.equal(taken.status, 409);
  const invalid = await fetch(`${base}/api/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "a b" })
  });
  assert.equal(invalid.status, 400);

  // Guests play without an account: their result is never recorded, and the account in the same room is unaffected.
  clients[1].send({ type: "leave" });
  clients[1].send({ type: "join", kind: "robot" });
  await guestSocket.next("lobby", (message) => message.players.length === 2);
  guestSocket.send({ type: "start_lobby" });
  const guestStart = await guestSocket.next("match_start");
  assert.equal(guestStart.players.find((player) => player.username === "guest_one").skin, "none");
  await clients[1].next("match_start");
  guestSocket.send({ type: "result", won: true });
  guestSocket.send({ type: "state", snapshot });
  await clients[1].next("state");
  assert.equal(guestSocket.messages.some((message) => message.type === "result_saved"), false);
  const beforeOwnResult = await (await fetch(`${base}/api/me`, {
    headers: { Authorization: `Bearer ${tokens[1]}` }
  })).json();
  assert.equal(beforeOwnResult.account.wins, 0);

  // Out-of-range hits are dropped, so the next valid hit is the first one the guest receives.
  clients[1].send({ type: "hit", target: 0, damage: 101, force: 5 });
  clients[1].send({ type: "hit", target: 0, damage: 50, force: 5 });
  assert.equal((await guestSocket.next("hit")).damage, 50);
  clients[1].send({ type: "result", won: true });
  assert.equal((await clients[1].next("result_saved")).wins, 1);
});
