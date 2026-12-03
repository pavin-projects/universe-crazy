import * as THREE from "three";

const WHOOSH_AT = 1.5;
const REVEAL_AT = 1.8;
const PLANET_IN = 2.2;
const PLANET_OUT = 3.9;
const FADE_AT = 4.4;
const FINISH_AT = 5;
const SKIP_AFTER_MS = 1000;

function buildShip(color) {
  const group = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({ color, metalness: 0.35, roughness: 0.45, emissive: color, emissiveIntensity: 0.12 });
  const dark = new THREE.MeshStandardMaterial({ color: "#2a2f45", metalness: 0.5, roughness: 0.6 });
  const canopy = new THREE.MeshStandardMaterial({ color: "#6fd8ff", metalness: 0.1, roughness: 0.15, emissive: "#1d6b8a", emissiveIntensity: 0.4 });
  const glow = new THREE.MeshBasicMaterial({ color: "#4ce9ff" });

  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, 2.6, 16), hull);
  fuselage.rotation.x = Math.PI / 2;
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), canopy);
  cockpit.position.set(0, 0.2, 0.5);
  cockpit.scale.set(1, 0.6, 1.8);
  const wingLeft = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.9), dark);
  wingLeft.position.set(-0.75, 0, -0.5);
  wingLeft.rotation.y = 0.35;
  const wingRight = wingLeft.clone();
  wingRight.position.x = 0.75;
  wingRight.rotation.y = -0.35;
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.7), dark);
  fin.position.set(0, 0.25, -0.8);
  group.add(fuselage, cockpit, wingLeft, wingRight, fin);

  for (const x of [-0.35, 0.35]) {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.4, 12), dark);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(x, 0, -1.45);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), glow);
    flame.position.set(x, 0, -1.7);
    group.add(nozzle, flame);
  }
  return group;
}

function playWhoosh() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  let ctx;
  try {
    ctx = new Ctx();
  } catch {
    return null;
  }
  ctx.resume?.().catch(() => {});
  const now = ctx.currentTime;
  const length = Math.ceil(ctx.sampleRate * 3.2);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) samples[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = 1.4;
  filter.frequency.setValueAtTime(250, now);
  filter.frequency.exponentialRampToValueAtTime(3200, now + WHOOSH_AT);
  const whooshGain = ctx.createGain();
  whooshGain.gain.setValueAtTime(0.0001, now);
  whooshGain.gain.exponentialRampToValueAtTime(0.7, now + WHOOSH_AT);
  whooshGain.gain.exponentialRampToValueAtTime(0.0001, now + 3);
  noise.connect(filter);
  filter.connect(whooshGain);
  whooshGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 3.2);

  const boom = ctx.createOscillator();
  boom.frequency.setValueAtTime(90, now + WHOOSH_AT);
  boom.frequency.exponentialRampToValueAtTime(30, now + WHOOSH_AT + 1.2);
  const boomGain = ctx.createGain();
  boomGain.gain.setValueAtTime(0.0001, now + WHOOSH_AT);
  boomGain.gain.exponentialRampToValueAtTime(0.9, now + WHOOSH_AT + 0.05);
  boomGain.gain.exponentialRampToValueAtTime(0.0001, now + WHOOSH_AT + 1.4);
  boom.connect(boomGain);
  boomGain.connect(ctx.destination);
  boom.start(now + WHOOSH_AT);
  boom.stop(now + WHOOSH_AT + 1.5);
  return ctx;
}

function smoothstep(value, start, end) {
  const t = THREE.MathUtils.clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
}

export function runBootIntro({ coins, lowEnd, onDone }) {
  const overlay = document.querySelector("#boot-screen");
  const canvas = document.querySelector("#boot-canvas");
  const coinsLabel = document.querySelector("#boot-coins");
  if (!overlay) {
    onDone();
    return;
  }
  coinsLabel.textContent = `HANGAR · ${Math.floor(coins).toLocaleString("en-US")} COINS`;
  overlay.style.pointerEvents = "auto";

  const timers = [];
  let renderer = null;
  let frameId = 0;
  let audio = null;
  let finished = false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const startedAt = performance.now();
  if (!reducedMotion) {
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowEnd, alpha: true });
    } catch {
      renderer = null;
    }
  }

  if (renderer) {
    renderer.setPixelRatio(1);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 500);
    camera.position.set(0, 0, 8);
    camera.lookAt(0, 0, 0);
    scene.add(new THREE.HemisphereLight("#c9d8ff", "#1c1a2e", 1.4));
    const sun = new THREE.DirectionalLight("#fff1d1", 2.2);
    sun.position.set(4, 6, 8);
    scene.add(sun);

    const palette = ["#8b8fb8", "#a4a0d6", "#7d9bc4", "#b08fd0", "#9aa9c7"];
    const shipCount = lowEnd ? 4 : 8;
    const ships = Array.from({ length: shipCount }, (_, index) => {
      const group = buildShip(palette[index % palette.length]);
      group.scale.setScalar(1.1 + Math.random() * 0.35);
      const side = index % 2 === 0 ? -1 : 1;
      const start = new THREE.Vector3(side * (0.6 + Math.random() * 0.6), (Math.random() - 0.5) * 1.2, -22);
      const end = new THREE.Vector3(side * (7 + Math.random() * 3), (Math.random() - 0.5) * 3, 6);
      group.position.copy(start);
      group.lookAt(end);
      group.visible = false;
      scene.add(group);
      return { group, start, end, delay: index * 0.08 + Math.random() * 0.15, duration: 1.5 };
    });

    const planetGroup = new THREE.Group();
    planetGroup.position.set(0, -0.6, -14);
    planetGroup.rotation.z = 0.25;
    planetGroup.scale.setScalar(0.0001);
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 48, 32),
      new THREE.MeshStandardMaterial({ color: "#2d5fb3", roughness: 0.85, metalness: 0 })
    );
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.8, 4.4, 64),
      new THREE.MeshStandardMaterial({ color: "#c7b8ff", side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
    );
    ring.rotation.x = Math.PI / 2.4;
    planetGroup.add(planet, ring);
    scene.add(planetGroup);

    const render = (now) => {
      const elapsed = (now - startedAt) / 1000;
      for (const ship of ships) {
        const progress = THREE.MathUtils.clamp((elapsed - ship.delay) / ship.duration, 0, 1);
        ship.group.visible = progress > 0;
        ship.group.position.lerpVectors(ship.start, ship.end, 1 - (1 - progress) * (1 - progress));
      }
      const appear = smoothstep(elapsed, PLANET_IN, PLANET_IN + 0.6);
      const vanish = 1 - smoothstep(elapsed, PLANET_OUT, PLANET_OUT + 0.6);
      planetGroup.scale.setScalar(Math.max(0.0001, Math.min(appear, vanish)));
      planetGroup.rotation.y = elapsed * 1.6;
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(render);
    };
    frameId = requestAnimationFrame(render);
    timers.push({ dispose: () => cancelAnimationFrame(frameId) });
  } else if (canvas) {
    canvas.hidden = true;
  }

  if (!reducedMotion) audio = playWhoosh();
  timers.push(window.setTimeout(() => overlay.classList.add("is-revealed"), REVEAL_AT * 1000));
  timers.push(window.setTimeout(() => overlay.classList.add("is-leaving"), FADE_AT * 1000));
  const finishTimer = window.setTimeout(finish, FINISH_AT * 1000);
  timers.push(finishTimer);
  const skipTimer = window.setTimeout(() => overlay.addEventListener("click", finish, { once: true }), SKIP_AFTER_MS);
  timers.push(skipTimer);

  function finish() {
    if (finished) return;
    finished = true;
    for (const timer of timers) {
      if (typeof timer === "number") window.clearTimeout(timer);
      else timer.dispose();
    }
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss?.();
    }
    audio?.close().catch(() => {});
    overlay.remove();
    onDone();
  }
}
