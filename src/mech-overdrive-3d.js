import * as THREE from "three";

const COIN_GOAL = 240;
const TIME_LIMIT = 75;
const MAX_SPIN = 14;
const PUSH_ACCEL = 22;
const FRICTION = 0.55;
const STALL_SPEED = 1.5;
const STALL_TIME = 3;
const COINS_PER_RAD = 0.45;
const COIN_COUNT = 10;
const END_DELAY = 2.2;
const HINT_INTERVAL = 6;
const HINTS = [
  "Tap and hold A/D or the arrow keys to spin the mech.",
  "Every radian of spin mines coins. Faster spin, faster payout.",
  "Stop for three seconds and the mech shuts down. Keep it moving.",
];
const LEFT_KEYS = new Set(["ArrowLeft", "KeyA"]);
const RIGHT_KEYS = new Set(["ArrowRight", "KeyD"]);

export function createHiddenGame({ onExit }) {
  const overlay = document.createElement("div");
  overlay.className = "hidden-game";
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="hidden-hud">
      <span class="hidden-title">HIDDEN REALM · MECH OVERDRIVE</span>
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

  const held = new Set();
  let state = null;
  let frameId = 0;
  let lastTime = 0;
  let renderer = null;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#03040c");
  scene.add(new THREE.HemisphereLight("#9fb4ff", "#07081a", 1.0));
  const key = new THREE.DirectionalLight("#e4ecff", 1.5);
  key.position.set(-4, 9, 6);
  scene.add(key);
  const rim = new THREE.PointLight("#4ce9ff", 6, 12, 2);
  rim.position.set(2.5, 2.5, -2);
  scene.add(rim);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 80);
  camera.position.set(0, 3.4, 7.4);

  const stars = buildStars();
  scene.add(stars);

  const steel = new THREE.MeshStandardMaterial({ color: "#56637e", metalness: 0.6, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: "#1b2034", metalness: 0.5, roughness: 0.5 });
  const glow = new THREE.MeshStandardMaterial({ color: "#4ce9ff", emissive: "#2fd8ff", emissiveIntensity: 2 });
  const ringMat = new THREE.MeshStandardMaterial({ color: "#4ce9ff", emissive: "#2fd8ff", emissiveIntensity: 0.6 });
  const coinMat = new THREE.MeshStandardMaterial({ color: "#ffd166", emissive: "#ffb020", emissiveIntensity: 0.6, metalness: 0.7, roughness: 0.3 });
  const coinGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.04, 18);

  function buildStars() {
    const count = 450;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const radius = 22 + Math.random() * 18;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = radius * Math.cos(phi);
      positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return new THREE.Points(geo, new THREE.PointsMaterial({ color: "#c9d6ff", size: 0.12, sizeAttenuation: true }));
  }

  function buildMech() {
    const group = new THREE.Group();
    const add = (geo, material, x, y, z) => {
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    };
    add(new THREE.CylinderGeometry(1.7, 1.8, 0.2, 40), dark, 0, 0.1, 0);
    const baseRing = add(new THREE.TorusGeometry(1.6, 0.04, 8, 56), ringMat, 0, 0.22, 0);
    baseRing.rotation.x = Math.PI / 2;
    for (const side of [-1, 1]) {
      add(new THREE.BoxGeometry(0.36, 0.9, 0.4), steel, side * 0.3, 0.65, 0);
      add(new THREE.BoxGeometry(0.42, 0.18, 0.56), dark, side * 0.3, 0.29, 0.05);
      add(new THREE.BoxGeometry(0.26, 0.9, 0.3), steel, side * 0.78, 1.7, 0);
      add(new THREE.BoxGeometry(0.42, 0.3, 0.46), dark, side * 0.72, 2.25, 0);
    }
    add(new THREE.BoxGeometry(0.9, 0.25, 0.5), dark, 0, 1.2, 0);
    add(new THREE.BoxGeometry(1.0, 1.0, 0.7), steel, 0, 1.85, 0);
    add(new THREE.SphereGeometry(0.16, 16, 12), glow, 0, 1.9, 0.38);
    add(new THREE.BoxGeometry(0.5, 0.42, 0.5), steel, 0, 2.6, 0);
    add(new THREE.BoxGeometry(0.42, 0.12, 0.06), glow, 0, 2.62, 0.27);
    group.userData.baseRing = baseRing;
    return group;
  }

  function buildCoins() {
    const ring = new THREE.Group();
    for (let i = 0; i < COIN_COUNT; i += 1) {
      const angle = (i / COIN_COUNT) * Math.PI * 2;
      const coin = new THREE.Mesh(coinGeo, coinMat);
      coin.rotation.x = Math.PI / 2;
      coin.position.set(Math.cos(angle) * 2.5, 1.4 + Math.sin(i * 1.7) * 0.3, Math.sin(angle) * 2.5);
      ring.add(coin);
    }
    return ring;
  }

  function clearScene() {
    scene.remove(state.root);
    state.root.traverse((object) => {
      if (object.isMesh && object.geometry !== coinGeo) object.geometry.dispose();
    });
  }

  function reset() {
    const root = new THREE.Group();
    const rig = new THREE.Group();
    const mech = buildMech();
    rig.add(mech);
    root.add(rig);
    const coins = buildCoins();
    root.add(coins);
    scene.add(root);
    state = {
      root,
      rig,
      mech,
      coins,
      spin: 0,
      angle: 0,
      mined: 0,
      stallTimer: 0,
      fall: 0,
      timeLeft: TIME_LIMIT,
      hintIndex: 0,
      hintTimer: HINT_INTERVAL,
      ended: null,
      endTimer: 0,
      repaired: false,
      message: "Spin the mech to mine coins. Don't stop!",
    };
  }

  function finish(result, message) {
    if (state.ended) return;
    state.ended = result;
    state.message = message;
    state.endTimer = END_DELAY;
  }

  function update(dt) {
    const s = state;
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
      finish("caught", "Time's up. The mech powered down.");
      return;
    }

    const push = [...held].some((code) => RIGHT_KEYS.has(code)) - [...held].some((code) => LEFT_KEYS.has(code));
    if (push !== 0) s.spin += push * PUSH_ACCEL * dt;
    s.spin = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, s.spin));
    s.spin *= Math.exp(-FRICTION * dt);

    const speed = Math.abs(s.spin);
    s.angle += s.spin * dt;
    s.mined += speed * COINS_PER_RAD * dt;

    if (speed < STALL_SPEED) s.stallTimer += dt;
    else s.stallTimer = 0;

    if (s.stallTimer >= STALL_TIME) {
      finish("caught", "Mech stalled and shut down! Back to the arena.");
      return;
    }
    if (s.mined >= COIN_GOAL) {
      s.repaired = true;
      finish("escaped", "Mech overdrive! 240 coins mined. +1T coins!");
    }
  }

  function syncScene(dt, now) {
    const s = state;
    const speed = Math.abs(s.spin);
    s.rig.rotation.y = s.angle;
    s.coins.rotation.y = s.angle * 0.5;
    s.coins.children.forEach((coin, i) => {
      coin.rotation.z += dt * (2 + speed * 0.3) * (i % 2 ? 1 : -1);
    });
    coinMat.emissiveIntensity = 0.4 + Math.min(1, speed / MAX_SPIN) * 1.2;
    ringMat.emissiveIntensity = 0.4 + Math.min(1, speed / MAX_SPIN) * 2;
    stars.rotation.y += dt * 0.02;

    if (s.ended === "caught" && s.stallTimer >= STALL_TIME) s.fall = Math.min(1, s.fall + dt * 1.5);
    s.mech.rotation.z = s.fall * (Math.PI / 2) * 0.9;
    s.mech.position.y = -s.fall * 0.35;

    const shake = s.stallTimer > 0 ? (s.stallTimer / STALL_TIME) * 0.05 : 0;
    camera.position.set(Math.sin(now * 40) * shake, 3.4, 7.4);
    camera.lookAt(0, 1.5, 0);
  }

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function updateHud(now) {
    const s = state;
    const speed = Math.abs(s.spin);
    setText(statsEl, `Coins ${Math.floor(s.mined)}/${COIN_GOAL}   Spin ${speed.toFixed(1)} rad/s`);
    setText(timeEl, `Time ${Math.max(0, Math.ceil(s.timeLeft))}s`);
    if (!s.ended && s.stallTimer > 0) {
      setText(messageEl, `Stalling! Spin in ${(STALL_TIME - s.stallTimer).toFixed(1)}s`);
      flashEl.style.opacity = String(0.1 + 0.12 * Math.sin(now * 0.012) ** 2);
    } else {
      setText(messageEl, s.message);
      flashEl.style.opacity = "0";
    }
    setText(hintEl, HINTS[s.hintIndex]);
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
    if (LEFT_KEYS.has(event.code) || RIGHT_KEYS.has(event.code)) {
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
    syncScene(dt, now / 1000);
    updateHud(now);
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
    flashEl.style.opacity = "0";
    held.clear();
    clearScene();
    state = null;
    onExit(result, repaired);
  }

  function open() {
    if (state) return;
    ensureRenderer();
    reset();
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
