import * as THREE from "three";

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
const CREW_START = [
  { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }, { x: 2, y: 4 },
];
const MOVE_STEP = 0.15;
const CREW_STEP = 0.24;
const MONSTER_STEP = 0.26;
const DEATH_TIME = 1.2;
const GLIDE_SPEED = 10;
const TIME_LIMIT = 75;
const PARTS_NEEDED = 4;
const END_DELAY = 2.4;
const INTRO_TIME = 2.2;
const HINT_INTERVAL = 6;
const WALL_HEIGHT = 1.7;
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

const toWorldX = (x) => x - (MAP[0].length - 1) / 2;
const toWorldZ = (y) => y - (MAP.length - 1) / 2;

export function createHiddenGame({ onExit }) {
  const overlay = document.createElement("div");
  overlay.className = "hidden-game";
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="hidden-hud">
      <span class="hidden-title">HIDDEN REALM · SHIP REPAIR</span>
      <span class="hidden-stats"></span>
      <span class="hidden-time"></span>
    </div>
    <div class="hidden-footer">
      <div class="hidden-message"></div>
      <div class="hidden-hint"></div>
    </div>
    <div class="hidden-flash"></div>
    <div class="hidden-end" hidden></div>`;
  document.body.append(overlay);
  const statsEl = overlay.querySelector(".hidden-stats");
  const timeEl = overlay.querySelector(".hidden-time");
  const messageEl = overlay.querySelector(".hidden-message");
  const hintEl = overlay.querySelector(".hidden-hint");
  const flashEl = overlay.querySelector(".hidden-flash");
  const endEl = overlay.querySelector(".hidden-end");

  const cols = MAP[0].length;
  const rows = MAP.length;
  const held = new Set();
  let state = null;
  let frameId = 0;
  let lastTime = 0;
  let renderer = null;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#03040c");
  scene.fog = new THREE.Fog("#03040c", 14, 34);
  scene.add(new THREE.HemisphereLight("#9fb4ff", "#07081a", 1.1));
  const sun = new THREE.DirectionalLight("#e4ecff", 1.4);
  sun.position.set(-4, 12, 5);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 80);
  const world = new THREE.Group();
  scene.add(world);

  const shared = {
    floorGeo: new THREE.PlaneGeometry(0.98, 0.98),
    wallGeo: new THREE.BoxGeometry(0.98, WALL_HEIGHT, 0.98),
    deskGeo: new THREE.BoxGeometry(0.8, 0.5, 0.55),
    partGeo: new THREE.OctahedronGeometry(0.22),
    coreGeo: new THREE.CylinderGeometry(0.3, 0.36, 0.9, 14),
    coreRingGeo: new THREE.TorusGeometry(0.48, 0.05, 8, 32),
    exitGeo: new THREE.TorusGeometry(0.7, 0.09, 12, 40),
    exitDiscGeo: new THREE.CircleGeometry(0.66, 32),
  };
  const mats = {
    floorA: new THREE.MeshStandardMaterial({ color: "#151d40", roughness: 0.85 }),
    floorB: new THREE.MeshStandardMaterial({ color: "#0e1532", roughness: 0.85 }),
    wall: new THREE.MeshStandardMaterial({ color: "#27307a", roughness: 0.5, metalness: 0.15, emissive: "#0b1038", emissiveIntensity: 0.7 }),
    desk: new THREE.MeshStandardMaterial({ color: "#6b4a2a", roughness: 0.8 }),
    part: new THREE.MeshStandardMaterial({ color: "#75e9ff", emissive: "#2fd8ff", emissiveIntensity: 1.6, roughness: 0.2 }),
    core: new THREE.MeshStandardMaterial({ color: "#9a78ff", emissive: "#6c4dff", emissiveIntensity: 1.5, roughness: 0.3 }),
    exit: new THREE.MeshStandardMaterial({ color: "#79edff", emissive: "#26cce9", emissiveIntensity: 1.8 }),
    exitDisc: new THREE.MeshBasicMaterial({ color: "#79edff", transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
  };
  const sharedMaterials = new Set(Object.values(mats));

  function walkable(x, y) {
    if (x < 0 || y < 0 || x >= cols || y >= rows) return false;
    const cell = state.grid[y][x];
    return cell !== "#" && cell !== "d";
  }

  function buildFigure(color, { player = false, scale = 1 } = {}) {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, transparent: true });
    const skinMat = new THREE.MeshStandardMaterial({ color: "#f1c9a5", roughness: 0.6, transparent: true });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.42, 4, 10), bodyMat);
    body.position.y = 0.5;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), skinMat);
    head.position.y = 1.1;
    group.add(body, head);
    group.userData.mats = [bodyMat, skinMat];
    if (player) {
      const ringMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9 });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.44, 28), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      group.add(ring);
      group.userData.mats.push(ringMat);
    }
    group.scale.setScalar(scale);
    return group;
  }

  function buildMonster() {
    const group = new THREE.Group();
    const darkMat = new THREE.MeshStandardMaterial({ color: "#050008", roughness: 0.3, metalness: 0.5, emissive: "#2a0010", emissiveIntensity: 0.9 });
    const redMat = new THREE.MeshStandardMaterial({ color: "#ff2a4d", emissive: "#ff1038", emissiveIntensity: 2.2, roughness: 0.3 });
    const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.62, 2, 12), darkMat);
    cloak.position.y = 1;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 18, 14), darkMat);
    head.position.y = 2.3;
    group.add(cloak, head);
    const eyeGeo = new THREE.SphereGeometry(0.085, 10, 8);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, redMat);
      eye.position.set(side * 0.15, 2.36, 0.34);
      group.add(eye);
    }
    const spikeGeo = new THREE.ConeGeometry(0.1, 0.55, 6);
    for (let i = 0; i < 7; i += 1) {
      const angle = (i / 7) * Math.PI * 2;
      const spike = new THREE.Mesh(spikeGeo, darkMat);
      spike.position.set(Math.cos(angle) * 0.36, 2.78, Math.sin(angle) * 0.36);
      spike.rotation.set(-Math.sin(angle) * 0.35, 0, Math.cos(angle) * 0.35);
      group.add(spike);
    }
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1, 0.04, 8, 48), redMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 1.5;
    const haloTilt = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.03, 8, 48), redMat);
    haloTilt.rotation.set(Math.PI / 3, 0, 0);
    haloTilt.position.y = 1.9;
    const glow = new THREE.PointLight("#ff2a4d", 3, 7, 2);
    glow.position.y = 1.6;
    group.add(halo, haloTilt, glow);
    group.scale.setScalar(1.25);
    group.userData.halo = halo;
    group.userData.haloTilt = haloTilt;
    group.userData.glow = glow;
    group.userData.mats = [];
    return group;
  }

  function buildExit() {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(shared.exitGeo, mats.exit);
    ring.position.y = 1.3;
    const disc = new THREE.Mesh(shared.exitDiscGeo, mats.exitDisc);
    disc.position.y = 1.3;
    group.add(ring, disc);
    group.userData.ring = ring;
    group.position.set(toWorldX(PLAYER_START.x), 0, toWorldZ(PLAYER_START.y));
    return group;
  }

  function buildArena() {
    MAP.forEach((row, y) => [...row].forEach((cell, x) => {
      const wx = toWorldX(x);
      const wz = toWorldZ(y);
      const floor = new THREE.Mesh(shared.floorGeo, (x + y) % 2 ? mats.floorA : mats.floorB);
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(wx, 0, wz);
      world.add(floor);
      if (cell === "#") {
        const wall = new THREE.Mesh(shared.wallGeo, mats.wall);
        wall.position.set(wx, WALL_HEIGHT / 2, wz);
        world.add(wall);
      } else if (cell === "d") {
        const desk = new THREE.Mesh(shared.deskGeo, mats.desk);
        desk.position.set(wx, 0.25, wz);
        world.add(desk);
        const student = buildFigure(`hsl(${(x * 37 + y * 91) % 360}, 45%, 58%)`, { scale: 0.8 });
        student.position.set(wx, 0, wz - 0.3);
        world.add(student);
      } else if (cell === "p") {
        const part = new THREE.Mesh(shared.partGeo, mats.part);
        part.position.set(wx, 0.6, wz);
        part.userData.base = 0.6;
        part.userData.phase = x * 0.7 + y;
        world.add(part);
        state.partMeshes.set(`${x},${y}`, part);
      } else if (cell === "C") {
        const core = new THREE.Mesh(shared.coreGeo, mats.core);
        core.position.set(wx, 0.45, wz);
        const ring = new THREE.Mesh(shared.coreRingGeo, mats.core);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(wx, 0.95, wz);
        world.add(core, ring);
        state.core = { ring };
      }
    }));
  }

  function clearWorld() {
    world.traverse((object) => {
      if (object.isMesh && object.material && !sharedMaterials.has(object.material)) object.material.dispose();
    });
    world.clear();
  }

  function makeCrew(members) {
    return members.map((member, index) => {
      const start = index === 0 ? PLAYER_START : CREW_START[(index - 1) % CREW_START.length];
      const visual = buildFigure(member.color, { player: index === 0 });
      visual.position.set(toWorldX(start.x), 0, toWorldZ(start.y));
      world.add(visual);
      return {
        name: member.name,
        color: member.color,
        isPlayer: index === 0,
        x: start.x,
        y: start.y,
        timer: 0,
        alive: true,
        deathTimer: 0,
        visual,
      };
    });
  }

  function reset(members) {
    clearWorld();
    state = {
      grid: MAP.map((row) => [...row]),
      partMeshes: new Map(),
      core: null,
      crew: [],
      player: null,
      monster: null,
      exit: null,
      phase: "hunt",
      repaired: false,
      parts: 0,
      timeLeft: TIME_LIMIT,
      hintIndex: 0,
      hintTimer: HINT_INTERVAL,
      ended: null,
      endTimer: 0,
      intro: INTRO_TIME,
      snapCamera: true,
      message: "Your crew is pulled inside! Repair 4 ship parts and the core.",
    };
    state.crew = makeCrew(members);
    state.player = state.crew[0];
    buildArena();
    const monsterVisual = buildMonster();
    monsterVisual.position.set(toWorldX(MONSTER_START.x), 0, toWorldZ(MONSTER_START.y));
    world.add(monsterVisual);
    state.monster = { x: MONSTER_START.x, y: MONSTER_START.y, timer: MONSTER_STEP, alive: true, deathTimer: 0, visual: monsterVisual };
    state.exit = buildExit();
    state.exit.visible = false;
    world.add(state.exit);
  }

  function nearestCell(from, symbol) {
    let best = null;
    let bestDistance = Infinity;
    state.grid.forEach((row, y) => [...row].forEach((cell, x) => {
      if (cell !== symbol) return;
      const distance = Math.abs(x - from.x) + Math.abs(y - from.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { x, y };
      }
    }));
    return best;
  }

  function nearestAliveCrew(from) {
    let best = null;
    let bestDistance = Infinity;
    for (const member of state.crew) {
      if (!member.alive) continue;
      const distance = Math.abs(member.x - from.x) + Math.abs(member.y - from.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = member;
      }
    }
    return best;
  }

  function crewGoal(member) {
    if (state.phase === "escape") return PLAYER_START;
    if (state.parts >= PARTS_NEEDED) return nearestCell(member, "C");
    return nearestCell(member, "p");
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

  function beginEscape(member) {
    state.phase = "escape";
    state.repaired = true;
    state.exit.visible = true;
    state.message = `${member.name} repaired the core! +1T coins. The portal is back: run to the exit!`;
  }

  function removePart(x, y) {
    const key = `${x},${y}`;
    const mesh = state.partMeshes.get(key);
    if (mesh) world.remove(mesh);
    state.partMeshes.delete(key);
  }

  function collectAndCheckCore(member) {
    const { x, y } = member;
    if (state.grid[y][x] === "p") {
      state.grid[y][x] = ".";
      removePart(x, y);
      state.parts += 1;
      state.message = `${member.name} recovered a ship part (${Math.min(state.parts, PARTS_NEEDED)}/${PARTS_NEEDED}).`;
    }
    if (state.grid[y][x] === "C" && state.phase === "hunt") {
      if (state.parts >= PARTS_NEEDED) beginEscape(member);
      else if (member.isPlayer) state.message = `The core needs ${PARTS_NEEDED} parts (${Math.min(state.parts, PARTS_NEEDED)}/${PARTS_NEEDED}).`;
    }
    if (state.phase === "escape" && x === PLAYER_START.x && y === PLAYER_START.y) {
      if (member.isPlayer) finish("escaped", "Congratulations! You escaped the hidden realm!");
      else {
        member.alive = false;
        member.deathTimer = 0;
        state.message = `${member.name} made it through the portal.`;
      }
    }
  }

  function update(dt) {
    const s = state;
    if (s.intro > 0) {
      s.intro -= dt;
      return;
    }
    for (const member of s.crew) {
      if (!member.alive) member.deathTimer = Math.max(0, member.deathTimer - dt);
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
        collectAndCheckCore(s.player);
      }
    }
    if (s.ended) return;

    for (const member of s.crew) {
      if (member.isPlayer || !member.alive) continue;
      member.timer -= dt;
      if (member.timer > 0) continue;
      member.timer = CREW_STEP;
      const goal = crewGoal(member);
      if (!goal) continue;
      const step = nextStepToward(member, goal);
      member.x = step.x;
      member.y = step.y;
      collectAndCheckCore(member);
      if (s.ended) return;
    }

    s.monster.timer -= dt;
    if (s.monster.timer <= 0) {
      s.monster.timer = MONSTER_STEP;
      const target = nearestAliveCrew(s.monster);
      if (target) {
        const step = nextStepToward(s.monster, target);
        s.monster.x = step.x;
        s.monster.y = step.y;
      }
    }
    for (const member of s.crew) {
      if (!member.alive || member.x !== s.monster.x || member.y !== s.monster.y) continue;
      if (member.isPlayer) {
        finish("caught", "The monster caught you.");
        return;
      }
      member.alive = false;
      member.deathTimer = DEATH_TIME;
      s.message = `${member.name} was taken by the monster!`;
    }
  }

  function glideFigure(member, glide) {
    const visual = member.visual;
    const tx = toWorldX(member.x);
    const tz = toWorldZ(member.y);
    const dx = (tx - visual.position.x) * glide;
    const dz = (tz - visual.position.z) * glide;
    visual.position.x += dx;
    visual.position.z += dz;
    if (Math.abs(dx) + Math.abs(dz) > 0.005) visual.rotation.y = Math.atan2(dx, dz);
  }

  function syncCrewFigure(member, glide) {
    glideFigure(member, glide);
    const visual = member.visual;
    if (member.alive) {
      visual.visible = true;
      visual.rotation.x = 0;
      visual.position.y = 0;
      for (const mat of visual.userData.mats) mat.opacity = 1;
      return;
    }
    const fade = member.deathTimer / DEATH_TIME;
    visual.visible = fade > 0;
    visual.rotation.x = (1 - fade) * (Math.PI / 2);
    for (const mat of visual.userData.mats) mat.opacity = fade;
  }

  function syncScene(dt) {
    const s = state;
    const glide = Math.min(1, GLIDE_SPEED * dt);
    const time = performance.now() / 1000;
    for (const member of s.crew) syncCrewFigure(member, glide);

    glideFigure(s.monster, Math.min(1, 7 * dt));
    const monster = s.monster.visual;
    monster.position.y = Math.sin(time * 3) * 0.05;
    monster.userData.halo.rotation.z += dt * 1.6;
    monster.userData.haloTilt.rotation.y += dt * 2.2;
    monster.userData.glow.intensity = 2.6 + Math.sin(time * 5) * 0.6;

    for (const part of s.partMeshes.values()) {
      part.rotation.y += dt * 2;
      part.position.y = part.userData.base + Math.sin(time * 3 + part.userData.phase) * 0.08;
    }
    if (s.core) s.core.ring.rotation.z += dt * 2;
    if (s.exit.visible) s.exit.userData.ring.rotation.z += dt * 1.5;

    const intro = Math.max(0, s.intro) / INTRO_TIME;
    const zoom = 1 + intro * 1.6;
    const target = s.player.visual.position;
    const desired = { x: target.x, y: 7.4 * zoom, z: target.z + 6.2 * zoom };
    if (s.snapCamera) {
      camera.position.set(desired.x, desired.y, desired.z);
      s.snapCamera = false;
    } else {
      const follow = Math.min(1, 5 * dt);
      camera.position.x += (desired.x - camera.position.x) * follow;
      camera.position.y += (desired.y - camera.position.y) * follow;
      camera.position.z += (desired.z - camera.position.z) * follow;
    }
    camera.lookAt(target.x, 0.6, target.z);
  }

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function updateHud() {
    const s = state;
    const alive = s.crew.filter((member) => member.alive).length;
    setText(statsEl, `Parts ${Math.min(s.parts, PARTS_NEEDED)}/${PARTS_NEEDED}   Crew ${alive}/${s.crew.length}`);
    setText(timeEl, `Time ${Math.max(0, Math.ceil(s.timeLeft))}s`);
    setText(messageEl, s.message);
    setText(hintEl, HINTS[s.hintIndex]);
    const t = 1 - Math.max(0, s.intro) / INTRO_TIME;
    flashEl.style.opacity = String(Math.max(0, 1 - t * 2.5));
    if (s.ended) {
      setText(endEl, s.message);
      endEl.dataset.result = s.ended;
      endEl.hidden = false;
    }
  }

  function ensureRenderer() {
    if (renderer) return;
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setClearColor("#03040c");
    overlay.prepend(renderer.domElement);
  }

  function sizeRenderer() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function onKeyDown(event) {
    if (event.code === "Escape") {
      event.preventDefault();
      close(state.ended || "exit");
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
    if (!state) return;
    syncScene(dt);
    updateHud();
    renderer.render(scene, camera);
    frameId = requestAnimationFrame(loop);
  }

  function close(result) {
    const repaired = Boolean(state?.repaired);
    cancelAnimationFrame(frameId);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("resize", sizeRenderer);
    overlay.hidden = true;
    endEl.hidden = true;
    held.clear();
    state = null;
    onExit(result, repaired);
  }

  function open(members = []) {
    if (state) return;
    ensureRenderer();
    reset(members.length ? members : [{ name: "You", color: "#ffd166" }]);
    held.clear();
    sizeRenderer();
    overlay.hidden = false;
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", sizeRenderer);
    lastTime = performance.now();
    frameId = requestAnimationFrame(loop);
  }

  return { open, isOpen: () => state !== null };
}
