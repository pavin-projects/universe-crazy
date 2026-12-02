const MAP = [
  "#######################",
  "#S.....d.d.d#...d.d...#",
  "#.....................#",
  "#.d.d.d.d.d.#.d.d.d.d.#",
  "#.....................#",
  "###.###########.#######",
  "#.....p...............#",
  "#.d.d.d.#.d.d.d.#.d.d.#",
  "#.......#.............#",
  "#.d.d.d.#.d.d.d.#.d.d.#",
  "#...p.........p.......#",
  "#.....###########.....#",
  "#.p...........p.....C.#",
  "#.....................#",
  "#######################",
];

const PLAYER_START = { x: 1, y: 1 };
const MONSTER_START = { x: 1, y: 13 };
const MOVE_STEP = 0.15;
const MONSTER_STEP = 0.32;
const TIME_LIMIT = 75;
const PARTS_NEEDED = 4;
const END_DELAY = 2.4;
const INTRO_TIME = 2.2;
const HINT_INTERVAL = 6;
const HINTS = [
  "Prof. Quill: \"The power core sits at the end of the lab bench.\"",
  "Dean Marrow: \"Four salvaged parts. Then the core will hum.\"",
  "Student Kim: \"It stopped following the corridor lights. Don't turn your back.\"",
  "Librarian Voss: \"Parts glow cyan. Check the blue-lit corners.\"",
];
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const KEY_DIRS = {
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
};

export function createHiddenGame({ onExit }) {
  const overlay = document.createElement("div");
  overlay.className = "hidden-game";
  overlay.hidden = true;
  const canvas = document.createElement("canvas");
  overlay.append(canvas);
  document.body.append(overlay);
  const ctx = canvas.getContext("2d");
  const cols = MAP[0].length;
  const rows = MAP.length;
  const held = new Set();
  let state = null;
  let frameId = 0;
  let lastTime = 0;

  function walkable(x, y) {
    if (x < 0 || y < 0 || x >= cols || y >= rows) return false;
    const cell = state.grid[y][x];
    return cell !== "#" && cell !== "d";
  }

  function reset() {
    state = {
      grid: MAP.map((row) => [...row]),
      player: { x: PLAYER_START.x, y: PLAYER_START.y, timer: 0 },
      monster: { x: MONSTER_START.x, y: MONSTER_START.y, timer: MONSTER_STEP },
      parts: 0,
      timeLeft: TIME_LIMIT,
      hintIndex: 0,
      hintTimer: HINT_INTERVAL,
      ended: null,
      endTimer: 0,
      intro: INTRO_TIME,
      message: "You're pulled inside! Repair 4 ship parts and the core. Reward: 1T coins.",
    };
  }

  function nextStepToward(from, to) {
    const key = (x, y) => y * cols + x;
    const prev = new Map([[key(from.x, from.y), null]]);
    const queue = [from];
    while (queue.length) {
      const cur = queue.shift();
      if (cur.x === to.x && cur.y === to.y) break;
      for (const [dx, dy] of Object.values(DIRS)) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        const k = key(nx, ny);
        if (prev.has(k) || !walkable(nx, ny)) continue;
        prev.set(k, cur);
        queue.push({ x: nx, y: ny });
      }
    }
    if (!prev.has(key(to.x, to.y))) return from;
    let step = { x: to.x, y: to.y };
    let back = prev.get(key(step.x, step.y));
    while (back && !(back.x === from.x && back.y === from.y)) {
      step = back;
      back = prev.get(key(step.x, step.y));
    }
    return step;
  }

  function finish(result, message) {
    if (state.ended) return;
    state.ended = result;
    state.message = message;
    state.endTimer = END_DELAY;
  }

  function collectAndCheckCore() {
    const { x, y } = state.player;
    if (state.grid[y][x] === "p") {
      state.grid[y][x] = ".";
      state.parts += 1;
      state.message = `Ship part recovered (${state.parts}/${PARTS_NEEDED}).`;
    }
    if (state.grid[y][x] === "C") {
      if (state.parts >= PARTS_NEEDED) finish("repaired", "Core repaired. The glitch collapses!");
      else state.message = `The core needs ${PARTS_NEEDED} parts (${state.parts}/${PARTS_NEEDED}).`;
    }
  }

  function update(dt) {
    const s = state;
    if (s.intro > 0) {
      s.intro -= dt;
      return;
    }
    if (s.ended) {
      s.endTimer -= dt;
      if (s.endTimer <= 0) close(s.ended);
      return;
    }
    s.timeLeft -= dt;
    s.hintTimer -= dt;
    if (s.hintTimer <= 0) {
      s.hintTimer = HINT_INTERVAL;
      s.hintIndex = (s.hintIndex + 1) % HINTS.length;
    }
    if (s.timeLeft <= 0) {
      finish("caught", "Time's up. The monster found you.");
      return;
    }

    const dirName = [...held].map((code) => KEY_DIRS[code]).find(Boolean);
    s.player.timer -= dt;
    if (dirName && s.player.timer <= 0) {
      const [dx, dy] = DIRS[dirName];
      const nx = s.player.x + dx;
      const ny = s.player.y + dy;
      if (walkable(nx, ny)) {
        s.player.x = nx;
        s.player.y = ny;
        s.player.timer = MOVE_STEP;
        collectAndCheckCore();
      }
    }
    if (s.ended) return;

    s.monster.timer -= dt;
    if (s.monster.timer <= 0) {
      s.monster.timer = MONSTER_STEP;
      const step = nextStepToward(s.monster, s.player);
      s.monster.x = step.x;
      s.monster.y = step.y;
    }
    if (s.monster.x === s.player.x && s.monster.y === s.player.y) {
      finish("caught", "The monster caught you.");
    }
  }

  function drawPerson(px, py, ts, x, y) {
    const hue = (x * 37 + y * 91) % 360;
    ctx.fillStyle = `hsl(${hue} 45% 58%)`;
    ctx.beginPath();
    ctx.arc(px + ts / 2, py + ts * 0.36, ts * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(px + ts * 0.3, py + ts * 0.52, ts * 0.4, ts * 0.22);
  }

  function draw() {
    const s = state;
    const w = canvas.width;
    const h = canvas.height;
    const hud = 56;
    const footer = 44;
    const ts = Math.max(8, Math.floor(Math.min(w / cols, (h - hud - footer) / rows)));
    const ox = Math.floor((w - ts * cols) / 2);
    const oy = hud + Math.floor((h - hud - footer - ts * rows) / 2);
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);

    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const cell = s.grid[y][x];
        const px = ox + x * ts;
        const py = oy + y * ts;
        ctx.fillStyle = cell === "#" ? "#2a3060" : "#0b0e1c";
        ctx.fillRect(px, py, ts, ts);
        if (cell === "#") {
          ctx.fillStyle = "#171b3a";
          ctx.fillRect(px + 2, py + 2, ts - 4, ts - 4);
        } else if (cell === "d") {
          ctx.fillStyle = "#4a3520";
          ctx.fillRect(px + 2, py + ts * 0.55, ts - 4, ts * 0.35);
          drawPerson(px, py, ts, x, y);
        } else if (cell === "p") {
          ctx.fillStyle = `rgba(117, 233, 255, ${0.5 + 0.4 * pulse})`;
          ctx.beginPath();
          ctx.arc(px + ts / 2, py + ts / 2, ts * 0.22, 0, Math.PI * 2);
          ctx.fill();
        } else if (cell === "C") {
          ctx.fillStyle = `rgba(154, 120, 255, ${0.5 + 0.5 * pulse})`;
          ctx.fillRect(px + ts * 0.18, py + ts * 0.18, ts * 0.64, ts * 0.64);
        }
      }
    }

    const { x: mx, y: my } = s.monster;
    const mpx = ox + mx * ts + ts / 2;
    const mpy = oy + my * ts + ts / 2;
    ctx.fillStyle = "#120006";
    ctx.beginPath();
    ctx.arc(mpx, mpy, ts * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255, 40, 60, ${0.6 + 0.4 * pulse})`;
    ctx.fillRect(mpx - ts * 0.2, mpy - ts * 0.12, ts * 0.12, ts * 0.12);
    ctx.fillRect(mpx + ts * 0.08, mpy - ts * 0.12, ts * 0.12, ts * 0.12);

    const ppx = ox + s.player.x * ts + ts / 2;
    const ppy = oy + s.player.y * ts + ts / 2;
    ctx.fillStyle = "#ffd166";
    ctx.beginPath();
    ctx.arc(ppx, ppy, ts * 0.32, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#e8ecff";
    ctx.font = "600 16px monospace";
    ctx.textBaseline = "middle";
    ctx.fillText("HIDDEN GAME · SHIP REPAIR", 16, 22);
    ctx.fillText(`Parts ${s.parts}/${PARTS_NEEDED}`, 16, 44);
    ctx.textAlign = "right";
    ctx.fillText(`Time ${Math.max(0, Math.ceil(s.timeLeft))}s`, w - 16, 22);
    ctx.textAlign = "left";

    ctx.fillStyle = "#b8c2ff";
    ctx.font = "15px monospace";
    ctx.fillText(HINTS[s.hintIndex], 16, h - 22);
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.font = "600 18px monospace";
    ctx.fillText(s.message, 16, h - 44);
    ctx.textBaseline = "alphabetic";

    if (s.ended) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
      ctx.fillRect(0, h / 2 - 40, w, 80);
      ctx.fillStyle = s.ended === "repaired" ? "#9bffb0" : "#ff7a8a";
      ctx.font = "700 24px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(s.message, w / 2, h / 2);
    }

    if (s.intro > 0) {
      const t = 1 - s.intro / INTRO_TIME;
      const beamAlpha = Math.min(1, t * 2) * (1 - Math.max(0, (t - 0.8) / 0.2));
      const beam = ctx.createLinearGradient(w / 2, 0, w / 2, h);
      beam.addColorStop(0, `rgba(194, 164, 255, ${beamAlpha})`);
      beam.addColorStop(1, `rgba(117, 233, 255, ${beamAlpha * 0.2})`);
      ctx.fillStyle = beam;
      ctx.fillRect(w / 2 - w * 0.08 * (0.4 + t), 0, w * 0.16 * (0.4 + t), h);
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.max(0, 1 - t * 2.5)})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  function sizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }

  function onKeyDown(event) {
    if (event.code === "Escape") {
      event.preventDefault();
      close(state.ended || "escaped");
      return;
    }
    if (KEY_DIRS[event.code]) {
      event.preventDefault();
      held.add(event.code);
    }
  }

  function onKeyUp(event) {
    held.delete(event.code);
  }

  function loop(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    update(dt);
    if (state) {
      draw();
      frameId = requestAnimationFrame(loop);
    }
  }

  function close(result) {
    cancelAnimationFrame(frameId);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("resize", sizeCanvas);
    overlay.hidden = true;
    held.clear();
    state = null;
    onExit(result);
  }

  function open() {
    if (state) return;
    reset();
    held.clear();
    sizeCanvas();
    overlay.hidden = false;
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", sizeCanvas);
    lastTime = performance.now();
    frameId = requestAnimationFrame(loop);
  }

  return { open, isOpen: () => state !== null };
}
