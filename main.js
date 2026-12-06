import * as THREE from 'three';

// ---------------- Config ----------------
const BALL_R = 0.5;
const ACCEL = 18;        // how hard the input pushes the ball
const AIR_CONTROL = 0.2; // fraction of control while falling
const DAMPING = 1.2;     // rolling friction
const MAX_SPEED = 12;
const GRAVITY = 30;
const FALL_LIMIT = -20;  // below this the ball respawns

// Track pieces: x/z = centre, w = width (along x), l = length (along z).
// Every piece's top surface is at y = 0. The ball travels toward -z.
const TRACK = [
  { x: 0,  z: 0,   w: 6,   l: 8,  checkpoint: true, color: 0x43a047 },
  { x: 0,  z: -14, w: 3,   l: 20 },
  { x: 3,  z: -26, w: 9,   l: 4 },
  { x: 6,  z: -38, w: 2,   l: 20 },
  { x: 6,  z: -51, w: 6,   l: 6,  checkpoint: true, color: 0x43a047 },
  { x: 6,  z: -58, w: 3,   l: 8,  move: { amp: 3, speed: 1.2 }, color: 0xfb8c00 },
  { x: 1,  z: -64, w: 13,  l: 4 },
  { x: -4, z: -76, w: 1.4, l: 20 },
  { x: -4, z: -90, w: 8,   l: 8,  goal: true, color: 0xffc107 },
];
const START = new THREE.Vector3(0, BALL_R, 2);

// ---------------- Scene setup ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b5e0);
scene.fog = new THREE.Fog(0x87b5e0, 30, 90);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 200);

scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 60 });
scene.add(sun, sun.target);

// Water far below the track, gives a sense of height.
const water = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400),
  new THREE.MeshStandardMaterial({ color: 0x2a5d8f, roughness: 0.3 })
);
water.rotation.x = -Math.PI / 2;
water.position.y = -25;
scene.add(water);

// ---------------- Track ----------------
for (const seg of TRACK) {
  const geo = new THREE.BoxGeometry(seg.w, 0.6, seg.l);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: seg.color ?? 0x5c6bc0, roughness: 0.6 })
  );
  mesh.position.set(seg.x, -0.3, seg.z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.add(new THREE.LineSegments(
    new THREE.EdgesGeometry(geo),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 })
  ));
  scene.add(mesh);
  seg.mesh = mesh;
  seg.baseX = seg.x;
  seg.dx = 0;
}

// Goal ring floating above the final platform.
const goalSeg = TRACK.find((s) => s.goal);
const goalRing = new THREE.Mesh(
  new THREE.TorusGeometry(1.6, 0.18, 16, 48),
  new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0xffa000, emissiveIntensity: 0.6 })
);
goalRing.position.set(goalSeg.x, 2.2, goalSeg.z);
goalRing.castShadow = true;
scene.add(goalRing);

// ---------------- Ball ----------------
function makeBallTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 4; j++) {
      g.fillStyle = (i + j) % 2 ? '#e53935' : '#fafafa';
      g.fillRect(i * 32, j * 32, 32, 32);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const ball = new THREE.Mesh(
  new THREE.SphereGeometry(BALL_R, 32, 24),
  new THREE.MeshStandardMaterial({ map: makeBallTexture(), roughness: 0.35 })
);
ball.castShadow = true;
scene.add(ball);

const vel = new THREE.Vector3();
const checkpoint = START.clone();

// ---------------- Input ----------------
const keys = new Set();
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyR') restart();
  if ((e.code === 'Enter' || e.code === 'Space') && state !== 'playing') restart();
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  releaseStick();
});

// Floating joystick: press anywhere (touch or mouse) and drag to roll.
const STICK_RADIUS = 60;  // px the knob can travel from the centre
const STICK_DEADZONE = 0.12;
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
const joyEl = document.getElementById('joystick');
const knobEl = document.getElementById('knob');
const canvas = renderer.domElement;

function stickStart(id, x, y) {
  if (state !== 'playing' || stick.id !== null) return;
  stick.id = id;
  stick.ox = x;
  stick.oy = y;
  stick.x = stick.y = 0;
  joyEl.style.left = `${x}px`;
  joyEl.style.top = `${y}px`;
  knobEl.style.transform = '';
  joyEl.classList.add('show');
}

function stickMove(id, x, y) {
  if (id !== stick.id) return;
  let dx = x - stick.ox;
  let dy = y - stick.oy;
  const dist = Math.hypot(dx, dy);
  if (dist > STICK_RADIUS) {
    dx *= STICK_RADIUS / dist;
    dy *= STICK_RADIUS / dist;
  }
  stick.x = dx / STICK_RADIUS;
  stick.y = dy / STICK_RADIUS;
  knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
}

function releaseStick(id) {
  if (id !== undefined && id !== stick.id) return;
  stick.id = null;
  stick.x = stick.y = 0;
  joyEl.classList.remove('show');
}

// Fingers: use touch events and preventDefault so mobile browsers (iOS Safari
// especially) don't claim the drag as a scroll/zoom and cancel it.
const touchOpts = { passive: false };
canvas.addEventListener('touchstart', (e) => {
  e.preventDefault();
  const t = e.changedTouches[0];
  stickStart(`t${t.identifier}`, t.clientX, t.clientY);
}, touchOpts);
canvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) stickMove(`t${t.identifier}`, t.clientX, t.clientY);
}, touchOpts);
const onTouchEnd = (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) releaseStick(`t${t.identifier}`);
};
canvas.addEventListener('touchend', onTouchEnd, touchOpts);
canvas.addEventListener('touchcancel', onTouchEnd, touchOpts);

// Mouse and pen: pointer events (touch is handled above).
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  stickStart(`p${e.pointerId}`, e.clientX, e.clientY);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'touch') stickMove(`p${e.pointerId}`, e.clientX, e.clientY);
});
canvas.addEventListener('pointerup', (e) => {
  if (e.pointerType !== 'touch') releaseStick(`p${e.pointerId}`);
});
canvas.addEventListener('pointercancel', (e) => {
  if (e.pointerType !== 'touch') releaseStick(`p${e.pointerId}`);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function readInput() {
  let x = 0, z = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) z -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) z += 1;
  if (x || z) {
    const len = Math.hypot(x, z);
    return { x: x / len, z: z / len };
  }
  // Joystick is analog: a small drag gives a gentle push. Screen-down = toward camera (+z).
  if (Math.hypot(stick.x, stick.y) > STICK_DEADZONE) return { x: stick.x, z: stick.y };
  return { x: 0, z: 0 };
}

// ---------------- UI ----------------
const ui = {
  time: document.getElementById('time'),
  falls: document.getElementById('falls'),
  overlay: document.getElementById('overlay'),
  title: document.getElementById('title'),
  message: document.getElementById('message'),
  button: document.getElementById('playBtn'),
};
ui.button.addEventListener('click', restart);
document.getElementById('restartBtn').addEventListener('click', (e) => {
  restart();
  e.currentTarget.blur();
});

let state = 'menu'; // 'menu' | 'playing' | 'won'
let elapsed = 0;
let falls = 0;

function restart() {
  state = 'playing';
  elapsed = 0;
  falls = 0;
  checkpoint.copy(START);
  respawn();
  ui.overlay.classList.remove('show');
  ui.button.blur();
}

function respawn() {
  ball.position.copy(checkpoint);
  vel.set(0, 0, 0);
}

function win() {
  state = 'won';
  releaseStick();
  ui.title.textContent = 'You made it!';
  ui.message.textContent = `Time: ${elapsed.toFixed(2)}s · Falls: ${falls}`;
  ui.button.textContent = 'Play again';
  ui.overlay.classList.add('show');
}

// ---------------- Physics ----------------
function supportUnder(p) {
  for (const seg of TRACK) {
    if (Math.abs(p.x - seg.x) <= seg.w / 2 && Math.abs(p.z - seg.z) <= seg.l / 2) return seg;
  }
  return null;
}

function updatePlatforms(t) {
  for (const seg of TRACK) {
    if (!seg.move) continue;
    const nx = seg.baseX + Math.sin(t * seg.move.speed) * seg.move.amp;
    seg.dx = nx - seg.x;
    seg.x = nx;
    seg.mesh.position.x = nx;
  }
}

const rollAxis = new THREE.Vector3();
const rollQuat = new THREE.Quaternion();

function step(dt) {
  const input = state === 'playing' ? readInput() : { x: 0, z: 0 };
  const seg = supportUnder(ball.position);
  const grounded = seg && ball.position.y >= BALL_R - 0.05;
  const control = grounded ? 1 : AIR_CONTROL;

  vel.x += input.x * ACCEL * control * dt;
  vel.z += input.z * ACCEL * control * dt;

  if (grounded) {
    ball.position.y = BALL_R;
    vel.y = 0;
    ball.position.x += seg.dx; // ride moving platforms

    const damp = Math.exp(-DAMPING * dt);
    vel.x *= damp;
    vel.z *= damp;
    const speed = Math.hypot(vel.x, vel.z);
    if (speed > MAX_SPEED) {
      vel.x *= MAX_SPEED / speed;
      vel.z *= MAX_SPEED / speed;
    }

    if (seg.checkpoint) checkpoint.set(seg.x, BALL_R, seg.z);
    if (seg.goal && state === 'playing') win();
  } else {
    vel.y -= GRAVITY * dt;
  }

  ball.position.addScaledVector(vel, dt);

  // Spin the ball to match how far it rolled.
  const hSpeed = Math.hypot(vel.x, vel.z);
  if (hSpeed > 1e-4) {
    rollAxis.set(vel.z, 0, -vel.x).normalize();
    rollQuat.setFromAxisAngle(rollAxis, (hSpeed * dt) / BALL_R);
    ball.quaternion.premultiply(rollQuat);
  }

  if (ball.position.y < FALL_LIMIT) {
    if (state === 'playing') falls++;
    respawn();
  }
}

// ---------------- Camera ----------------
const camGoal = new THREE.Vector3();
const lookAt = new THREE.Vector3();

function updateCamera(dt, snap = false) {
  const p = ball.position;
  camGoal.set(p.x, Math.max(p.y, -3) + 6, p.z + 9);
  if (snap) camera.position.copy(camGoal);
  else camera.position.lerp(camGoal, 1 - Math.exp(-5 * dt));
  lookAt.set(p.x, Math.max(p.y, -3), p.z - 4);
  camera.lookAt(lookAt);

  sun.position.set(p.x + 8, 20, p.z + 6);
  sun.target.position.copy(p);
}

// ---------------- Loop ----------------
const clock = new THREE.Clock();
let worldTime = 0;

respawn();
updateCamera(0, true);

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  worldTime += dt;

  updatePlatforms(worldTime);
  step(dt);
  updateCamera(dt);

  goalRing.rotation.y += dt * 1.5;

  if (state === 'playing') elapsed += dt;
  ui.time.textContent = elapsed.toFixed(2);
  ui.falls.textContent = falls;

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
