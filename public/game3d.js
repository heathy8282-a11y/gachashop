// 3D 인형뽑기 기계 (Three.js). 판정은 서버가 하고, 이 파일은 화면과 연출만 담당합니다.
import * as THREE from 'three';

// 인형 위치(x, z: 0~1)와 자세는 서버가 정해서 보내줘요 (lib/util.js 의 getLayout)

const SIZE = 3.6; // 기계 안쪽 가로/세로 (월드 단위)
const TOP_Y = 3.7; // 집게 대기 높이
const GRAB_R = 0.1; // 잡을 수 있는 범위 (서버 lib/util.js 의 GRAB_RADIUS 와 같게)
const GRAB_ABOVE = 0.25; // 집게가 인형 윗면보다 이만큼 위까지 내려감
const GRAB_EMPTY_Y = 0.65; // 아래에 인형이 없을 때 내려가는 높이
const HOLD_OFFSET = 1.05; // 집게에 매달린 인형의 아래쪽 위치
const RAIL_Y = 4.15;
const CHUTE = { x: 0.1, z: 0.85 };
const LIMIT = { min: 0.06, max: 0.94 };
// 집게 속도 (숫자를 바꾸면 쉽게 조절할 수 있어요)
const MOVE_SPEED = 0.28; // 좌우·앞뒤 이동: 초당 기계 폭의 비율
const LOWER_MS = 2200; // 내려가는 시간
const RAISE_MS = 1600; // 올라오는 시간
const CARRY_MS_PER_UNIT = 2600; // 자동 이동(배출구로/복귀) 시간: 거리 1당 ms
const START = CHUTE; // 시작·복귀 위치: 배출구 위
const PIVOT_Y = RAIL_Y - 0.16; // 줄이 매달린 지점
// 흔들림(진자) 설정
const G = 9.8, SWAY_GAIN = 0.6, SWAY_DAMP = 1.2, SWAY_MAX = 0.4, CLAW_MASS_OFFSET = 0.6;
const CAM_DIST = 9.6, CAM_Y = 3.1;
const YAW_MAX = (100 * Math.PI) / 180; // 좌우로 돌 수 있는 최대 각도
const CAM_Y_MIN = 1.6, CAM_Y_MAX = 6.5;
const DRAG_YAW = 0.008, DRAG_Y = 0.02; // 드래그 1px당 회전/높이 변화
const LOOK = new THREE.Vector3(0, 2.15, 0);

const wx = (fx) => (fx - 0.5) * SIZE;
const wz = (fz) => (fz - 0.5) * SIZE;

const STACK_Y = 0.38; // 다른 인형 위에 얹힌 인형의 바닥 높이
const DROP_FROM_Y = 4.0; // 새 인형이 떨어지기 시작하는 높이

// 자세별 기울기 [x, z]. 작은 흔들림(j)은 uid 로 정해서 매번 같게
export function poseRotation(item) {
  const j = ((((item.uid * 9301 + 49297) % 233280) / 233280) - 0.5) * 0.16;
  switch (item.pose) {
    case 'lean': return [-0.42 + j, j];
    case 'back': return [-1.45, j * 2];
    case 'face': return [1.4, j * 2];
    case 'side': return [j, (item.uid % 2 ? 1 : -1) * 1.42];
    default: return [j * 0.5, j * 0.5]; // sit
  }
}

const bounce = (k) => {
  const n = 7.5625, d = 2.75;
  if (k < 1 / d) return n * k * k;
  if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75;
  if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375;
  return n * (k -= 2.625 / d) * k + 0.984375;
};

const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
function tween(obj, key, to, ms, easing = ease) {
  return new Promise((done) => {
    const from = obj[key], t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      obj[key] = from + (to - from) * easing(k);
      k < 1 ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
}

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...opts });
function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  return m;
}

// ───────── 인형 만들기 ─────────
function darker(hex, f = 0.7) {
  return new THREE.Color(hex).multiplyScalar(f);
}

function makePlush(prize) {
  const g = new THREE.Group();
  const kind = prize.id;
  const fur = mat(kind === 'panda' ? '#f4f4f4' : prize.color, { roughness: 0.95 });
  const black = mat('#1b1b22', { roughness: 0.4 });
  const white = mat('#ffffff', { roughness: 0.9 });
  const pink = mat('#ff9ec4', { roughness: 0.9 });
  const sphere = (r) => new THREE.SphereGeometry(r, 24, 16);

  // 몸통, 팔, 발
  const body = mesh(sphere(0.27), fur, 0, 0.27, 0);
  body.scale.set(1, 0.95, 0.9);
  body.userData.core = true; // 몸통 중심 계산용
  g.add(body);
  for (const s of [-1, 1]) {
    g.add(mesh(sphere(0.085), kind === 'panda' ? black : fur, s * 0.25, 0.3, 0.06));
    g.add(mesh(sphere(0.09), kind === 'panda' ? black : fur, s * 0.13, 0.07, 0.16));
  }
  // 머리
  const head = new THREE.Group();
  head.position.set(0, 0.64, 0.02);
  head.userData.core = true;
  g.add(head);
  head.add(mesh(sphere(0.23), fur));

  // 얼굴
  const eyeY = kind === 'frog' ? 0.02 : 0.03;
  for (const s of [-1, 1]) {
    if (kind === 'panda') {
      const patch = mesh(sphere(0.065), black, s * 0.085, 0.03, 0.18);
      patch.scale.set(1, 1.25, 0.5);
      head.add(patch);
      head.add(mesh(sphere(0.022), white, s * 0.085, 0.04, 0.215));
    } else {
      head.add(mesh(sphere(0.03), black, s * 0.085, eyeY, 0.2));
    }
    const cheek = mesh(sphere(0.04), pink, s * 0.14, -0.05, 0.17);
    cheek.scale.set(1, 0.6, 0.4);
    head.add(cheek);
  }
  if (kind === 'penguin') {
    const beak = mesh(new THREE.ConeGeometry(0.045, 0.1, 12), mat('#ffa53b'), 0, -0.03, 0.24);
    beak.rotation.x = Math.PI / 2;
    head.add(beak);
    const belly = mesh(sphere(0.2), white, 0, 0.26, 0.1);
    belly.scale.set(0.9, 1, 0.7);
    g.add(belly);
  } else if (kind === 'fox') {
    const muzzle = mesh(sphere(0.09), white, 0, -0.06, 0.17);
    muzzle.scale.set(1.1, 0.8, 0.9);
    head.add(muzzle);
    head.add(mesh(sphere(0.025), black, 0, -0.04, 0.26));
  } else if (kind !== 'frog') {
    head.add(mesh(sphere(0.026), black, 0, -0.03, 0.22));
  }

  // 귀
  for (const s of [-1, 1]) {
    switch (kind) {
      case 'bunny': {
        const ear = mesh(new THREE.CapsuleGeometry(0.055, 0.26, 6, 12), fur, s * 0.09, 0.3, -0.02);
        ear.rotation.z = -s * 0.15;
        head.add(ear);
        const inner = mesh(new THREE.CapsuleGeometry(0.03, 0.2, 6, 12), pink, s * 0.09, 0.3, 0.025);
        inner.rotation.z = -s * 0.15;
        head.add(inner);
        break;
      }
      case 'cat':
      case 'fox': {
        const r = kind === 'fox' ? 0.09 : 0.075;
        const ear = mesh(new THREE.ConeGeometry(r, r * 2, 4), fur, s * 0.13, 0.2, 0);
        ear.rotation.z = -s * 0.35;
        head.add(ear);
        break;
      }
      case 'pup': {
        const ear = mesh(sphere(0.08), mat(darker(prize.color, 0.75), { roughness: 0.95 }), s * 0.21, 0.02, 0);
        ear.scale.set(0.55, 1.3, 0.6);
        ear.rotation.z = s * 0.3;
        head.add(ear);
        break;
      }
      case 'penguin':
        break;
      case 'frog': {
        head.add(mesh(sphere(0.085), fur, s * 0.11, 0.18, 0.06));
        head.add(mesh(sphere(0.05), white, s * 0.11, 0.2, 0.12));
        head.add(mesh(sphere(0.028), black, s * 0.11, 0.2, 0.165));
        break;
      }
      default: // bear, panda, 그 외
        head.add(mesh(sphere(0.075), kind === 'panda' ? black : fur, s * 0.16, 0.17, -0.02));
        if (kind !== 'panda') head.add(mesh(sphere(0.04), pink, s * 0.16, 0.17, 0.03));
    }
  }

  g.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  g.userData.id = prize.id;
  return g;
}

/**
 * 자세를 적용했을 때 몸통 한가운데가 기준점(서버 좌표)에 오도록 안쪽 모델을 옮길 거리(ox, oz)와
 * 바닥에 딱 닿는 높이(y) 계산. 눕힌 인형도 보이는 몸통 위치 = 판정 위치가 됨
 */
export function fitPose(m, item, rx, rz) {
  const box = new THREE.Box3();
  const { inner } = m.userData;
  const saved = [m.position.clone(), m.rotation.clone(), inner.rotation.clone(), inner.position.clone()];
  m.position.set(0, 0, 0);
  m.rotation.set(0, 0, 0);
  inner.rotation.set(rx, 0, rz);
  inner.position.set(0, 0, 0);
  m.updateMatrixWorld(true);
  // 몸통과 머리 가운데 = 보이는 인형의 중심 (회전해도 변하지 않음)
  const center = new THREE.Vector3();
  const cores = inner.children.filter((c) => c.userData.core);
  for (const c of cores) center.add(c.getWorldPosition(new THREE.Vector3()));
  center.divideScalar(cores.length || 1);
  const ox = -center.x;
  const oz = -center.z;
  box.setFromObject(m);
  const y = (item.layer ? STACK_Y : 0) - box.min.y;
  m.position.copy(saved[0]);
  m.rotation.copy(saved[1]);
  inner.rotation.copy(saved[2]);
  inner.position.copy(saved[3]);
  return { ox, oz, y };
}

/** 인형 모델(안쪽)과 위치·방향(바깥)을 묶은 그룹 */
export function buildMesh(item) {
  const outer = new THREE.Group();
  const inner = makePlush(item);
  outer.add(inner);
  outer.userData = { uid: item.uid, id: item.id, inner };
  return outer;
}

// ───────── 간판 ─────────
function signTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const x = c.getContext('2d');
  x.fillStyle = '#2a1d4a';
  x.fillRect(0, 0, 512, 112);
  x.font = 'bold 64px "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.shadowColor = '#ff6fae';
  x.shadowBlur = 24;
  x.fillStyle = '#ffd1e6';
  x.fillText('🕹️ 뽑기상점', 256, 60);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ───────── 게임 ─────────
export function createGame(container, { onView } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch {
    container.innerHTML = '<div class="nogl">이 기기에서는 3D 화면을 지원하지 않아요 😢</div>';
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1b1530');
  const camera = new THREE.PerspectiveCamera(40, 3 / 4, 0.1, 50);

  // 조명
  scene.add(new THREE.HemisphereLight('#fff0ff', '#3a2a66', 1.6));
  const spot = new THREE.SpotLight('#ffffff', 90, 20, 0.75, 0.5, 1.6);
  spot.position.set(0.5, 7.5, 2.5);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.0005;
  scene.add(spot, spot.target);
  const pinkL = new THREE.PointLight('#ff6fae', 10, 9);
  pinkL.position.set(-1.6, 3.6, 1.6);
  const mintL = new THREE.PointLight('#5ce1c6', 10, 9);
  mintL.position.set(1.6, 3.6, -1.6);
  scene.add(pinkL, mintL);

  // 기계 몸체
  const H = SIZE / 2;
  scene.add(mesh(new THREE.BoxGeometry(SIZE + 0.36, 1.1, SIZE + 0.36), mat('#3b2a6b'), 0, -0.57, 0));
  const floor = mesh(new THREE.PlaneGeometry(SIZE, SIZE), mat('#f6dcff', { roughness: 0.95 }), 0, 0, 0);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const back = mesh(new THREE.PlaneGeometry(SIZE, 4.6), mat('#4a3a86'), 0, 2.3, -H);
  back.receiveShadow = true;
  scene.add(back);
  // 뒷벽 물방울 무늬
  const dotMat = mat('#6c58b8');
  for (let i = 0; i < 24; i++) {
    const d = mesh(new THREE.CircleGeometry(0.08, 16), dotMat, -1.5 + (i % 6) * 0.6 + ((Math.floor(i / 6) % 2) * 0.3), 0.6 + Math.floor(i / 6) * 0.9, -H + 0.01);
    scene.add(d);
  }

  // 배출구 (앞쪽 왼쪽)
  const cw = 0.2 * SIZE, cd = 0.3 * SIZE;
  const hole = mesh(new THREE.PlaneGeometry(cw, cd), mat('#0b0716', { roughness: 1 }), wx(CHUTE.x), 0.006, wz(CHUTE.z));
  hole.rotation.x = -Math.PI / 2;
  scene.add(hole);
  const acrylic = new THREE.MeshPhysicalMaterial({ color: '#9ff5e3', transparent: true, opacity: 0.35, roughness: 0.1 });
  scene.add(mesh(new THREE.BoxGeometry(cw, 0.5, 0.03), acrylic, wx(CHUTE.x), 0.25, wz(0.7)));
  scene.add(mesh(new THREE.BoxGeometry(0.03, 0.5, cd), acrylic, wx(0.2), 0.25, wz(CHUTE.z)));

  // 기둥 (네온)
  const neon = [mat('#ff6fae', { emissive: '#ff6fae', emissiveIntensity: 0.7 }), mat('#5ce1c6', { emissive: '#5ce1c6', emissiveIntensity: 0.7 })];
  [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([sx, sz], i) => {
    scene.add(mesh(new THREE.BoxGeometry(0.16, 6.1, 0.16), neon[i % 2], sx * (H + 0.08), 1.95, sz * (H + 0.08)));
  });
  // 윗부분 + 간판
  scene.add(mesh(new THREE.BoxGeometry(SIZE + 0.4, 0.8, SIZE + 0.4), mat('#2a1d4a'), 0, 4.6, 0));
  scene.add(mesh(new THREE.PlaneGeometry(3.2, 0.7), new THREE.MeshBasicMaterial({ map: signTexture() }), 0, 4.62, H + 0.21));
  const bulbs = [];
  for (let i = 0; i < 11; i++) {
    const b = mesh(new THREE.SphereGeometry(0.05, 10, 8), mat('#ffd45c', { emissive: '#ffd45c', emissiveIntensity: 1 }), -1.75 + i * 0.35, 4.24, H + 0.22);
    bulbs.push(b);
    scene.add(b);
  }
  // 유리
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#cdeeff', transparent: true, opacity: 0.07, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false,
  });
  const front = mesh(new THREE.PlaneGeometry(SIZE, 4.2), glass, 0, 2.1, H);
  const left = mesh(new THREE.PlaneGeometry(SIZE, 4.2), glass, -H, 2.1, 0);
  left.rotation.y = Math.PI / 2;
  const right = left.clone();
  right.position.x = H;
  scene.add(front, left, right);

  // 레일과 집게
  const metal = mat('#e9e4ff', { metalness: 0.7, roughness: 0.3 });
  const rail = mat('#8f80c9', { metalness: 0.5, roughness: 0.4 });
  for (const s of [-1, 1]) scene.add(mesh(new THREE.BoxGeometry(SIZE, 0.08, 0.08), rail, 0, RAIL_Y, s * (H - 0.05)));
  const gantry = mesh(new THREE.BoxGeometry(0.1, 0.1, SIZE), rail, 0, RAIL_Y, 0);
  const carriage = mesh(new THREE.BoxGeometry(0.3, 0.16, 0.3), metal, 0, RAIL_Y - 0.08, 0);
  const rope = mesh(new THREE.CylinderGeometry(0.015, 0.015, 1, 8), mat('#cfc6ee'));
  scene.add(gantry, carriage, rope);

  const clawG = new THREE.Group();
  clawG.add(mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.18, 20), metal));
  const hinges = [];
  for (let k = 0; k < 3; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (k * Math.PI * 2) / 3;
    const hinge = new THREE.Group();
    hinge.position.set(0, -0.07, 0.11);
    const upper = mesh(new THREE.BoxGeometry(0.05, 0.42, 0.05), metal, 0, -0.21, 0);
    const tip = mesh(new THREE.BoxGeometry(0.05, 0.2, 0.05), metal, 0, -0.47, -0.05);
    tip.rotation.x = 0.8;
    hinge.add(upper, tip);
    pivot.add(hinge);
    clawG.add(pivot);
    hinges.push(hinge);
  }
  clawG.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  scene.add(clawG);

  const ring = mesh(
    new THREE.RingGeometry(0.2, 0.27, 40),
    new THREE.MeshBasicMaterial({ color: '#5ce1c6', transparent: true, opacity: 0.75, depthWrite: false }),
    0, 0.012, 0
  );
  ring.rotation.x = -Math.PI / 2;
  scene.add(ring);

  // 상태
  const claw = { x: START.x, z: START.z, y: TOP_Y, open: 1 };
  const meshes = new Map(); // uid → 인형(바깥 그룹: 위치·방향, 안쪽: 자세)
  const particles = [];
  let held = null;
  let locked = false;
  const input = { sx: 0, sy: 0 };
  // 카메라: 지금 값이 목표 값을 부드럽게 따라감
  let yaw = 0, targetYaw = 0, camY = CAM_Y, targetCamY = CAM_Y;
  let lastSide = false;
  const isSide = () => Math.abs(targetYaw) > Math.PI / 4;
  function viewChanged() {
    const side = isSide();
    if (side !== lastSide) {
      lastSide = side;
      onView?.(side);
    }
  }
  function resetView() {
    targetYaw = 0;
    targetCamY = CAM_Y;
    viewChanged();
  }
  // 흔들림 상태: 각도(x, z)와 각속도(vx, vz), 직전 프레임 받침 위치/속도
  const swing = { x: 0, z: 0, vx: 0, vz: 0 };
  const prev = { x: null, z: null, vx: 0, vz: 0 };
  const holdPoint = new THREE.Vector3();
  function kick(power) {
    const a = Math.random() * Math.PI * 2;
    swing.vx += Math.cos(a) * power;
    swing.vz += Math.sin(a) * power;
  }

  function resize() {
    const w = container.clientWidth || 360;
    const h = Math.round((w * 4) / 3);
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  let last = performance.now();
  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;

    // 이동: 화면 기준 방향 → 기계 좌표 (옆 시점이면 축이 바뀜)
    if (!locked && (input.sx || input.sy)) {
      // 지금 보는 각도 기준: ▶는 항상 화면 오른쪽, ▲는 화면 안쪽
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const dx = input.sx * c - input.sy * s;
      const dz = -input.sx * s - input.sy * c;
      claw.x = THREE.MathUtils.clamp(claw.x + dx * MOVE_SPEED * dt, LIMIT.min, LIMIT.max);
      claw.z = THREE.MathUtils.clamp(claw.z + dz * MOVE_SPEED * dt, LIMIT.min, LIMIT.max);
    }

    // 카메라
    const follow = Math.min(1, dt * 8);
    yaw += (targetYaw - yaw) * follow;
    camY += (targetCamY - camY) * follow;
    camera.position.set(Math.sin(yaw) * CAM_DIST, camY, Math.cos(yaw) * CAM_DIST);
    camera.lookAt(LOOK);

    // 집게: 받침(carriage)에 줄로 매달린 진자
    const cx = wx(claw.x), cz = wz(claw.z);
    const r = Math.max(0.05, PIVOT_Y - claw.y); // 받침 ~ 집게 거리
    if (dt > 0) {
      const L = r + CLAW_MASS_OFFSET;
      const vx = prev.x === null ? 0 : (cx - prev.x) / dt;
      const vz = prev.z === null ? 0 : (cz - prev.z) / dt;
      // 받침이 가속하면 집게는 반대로 뒤처짐
      swing.vx -= (SWAY_GAIN * (vx - prev.vx)) / L;
      swing.vz -= (SWAY_GAIN * (vz - prev.vz)) / L;
      Object.assign(prev, { x: cx, z: cz, vx, vz });
      for (const [a, v] of [['x', 'vx'], ['z', 'vz']]) {
        swing[v] += (-(G / L) * Math.sin(swing[a]) - SWAY_DAMP * swing[v]) * dt;
        swing[a] = THREE.MathUtils.clamp(swing[a] + swing[v] * dt, -SWAY_MAX, SWAY_MAX);
      }
    }
    const hubX = cx + r * Math.sin(swing.x);
    const hubZ = cz + r * Math.sin(swing.z);
    const hubY = PIVOT_Y - r * Math.cos(swing.x) * Math.cos(swing.z);
    clawG.position.set(hubX, hubY, hubZ);
    clawG.rotation.set(-swing.z, 0, swing.x);
    const jiggle = Math.min(1, Math.hypot(swing.vx, swing.vz)) * 0.12;
    hinges.forEach((h, k) => {
      h.rotation.x = -(0.12 + claw.open * 0.5) + jiggle * Math.sin(t / 55 + k * 2.1);
    });
    gantry.position.x = cx;
    carriage.position.set(cx, RAIL_Y - 0.08, cz);
    const ropeLen = Math.max(0.01, r - 0.09);
    rope.scale.y = ropeLen;
    rope.rotation.copy(clawG.rotation);
    rope.position.set((cx + hubX) / 2, (PIVOT_Y + hubY + 0.09) / 2, (cz + hubZ) / 2);
    if (held) {
      clawG.updateMatrixWorld();
      clawG.localToWorld(holdPoint.set(0, -HOLD_OFFSET, 0));
      held.position.copy(holdPoint);
      held.position.y = Math.max(0, held.position.y);
      held.rotation.x = -swing.z;
      held.rotation.z = swing.x;
    }
    // 조준 표시: 잡을 수 있는 범위에 인형이 있으면 핑크 + 인형이 은은하게 빛남
    const aim = locked ? null : targetUnderClaw();
    if (aim !== aimed) {
      setGlow(aimed, false);
      setGlow(aim, true);
      aimed = aim;
      ring.material.color.set(aim ? '#ff6fae' : '#5ce1c6');
      ring.scale.setScalar(aim ? 1.2 : 1);
    }
    ring.visible = !locked;
    ring.position.set(cx, 0.012, cz);

    // 조명 깜빡임
    bulbs.forEach((b, i) => {
      b.material.emissiveIntensity = Math.floor(t / 280 + i) % 3 === 0 ? 1.6 : 0.25;
    });

    // 반짝이
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.v.y -= 9 * dt;
      p.m.position.addScaledVector(p.v, dt);
      p.life -= dt;
      if (p.life <= 0) {
        scene.remove(p.m);
        particles.splice(i, 1);
      }
    }

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // 화면 끌어서 돌려보기 (터치/마우스), 두 번 탭하면 정면
  const el = renderer.domElement;
  let drag = null, lastTap = 0;
  el.addEventListener('pointerdown', (e) => {
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    targetYaw = THREE.MathUtils.clamp(targetYaw - dx * DRAG_YAW, -YAW_MAX, YAW_MAX);
    targetCamY = THREE.MathUtils.clamp(targetCamY + dy * DRAG_Y, CAM_Y_MIN, CAM_Y_MAX);
    viewChanged();
  });
  const endDrag = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (drag.moved < 8) {
      const now = performance.now();
      if (now - lastTap < 320) resetView();
      lastTap = now;
    }
    drag = null;
  };
  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);
  el.style.cursor = 'grab';

  const box = new THREE.Box3();
  /** 인형을 서버가 정한 자리·자세로 (animate 면 굴러가듯 이동) */
  function placeMesh(m, item, animate) {
    const [rx, rz] = poseRotation(item);
    const { ox, oz, y } = fitPose(m, item, rx, rz);
    const { inner } = m.userData;
    m.userData.layer = item.layer;
    if (!animate) {
      m.position.set(wx(item.x), y, wz(item.z));
      m.rotation.set(0, item.yaw, 0);
      inner.rotation.set(rx, 0, rz);
      inner.position.set(ox, 0, oz);
      return Promise.resolve();
    }
    const ms = 450;
    m.rotation.x = m.rotation.z = 0;
    return Promise.all([
      tween(m.position, 'x', wx(item.x), ms), tween(m.position, 'y', y, ms), tween(m.position, 'z', wz(item.z), ms),
      tween(m.rotation, 'y', item.yaw, ms), tween(inner.rotation, 'x', rx, ms), tween(inner.rotation, 'z', rz, ms),
      tween(inner.position, 'x', ox, ms), tween(inner.position, 'z', oz, ms),
    ]);
  }

  /** 집게 바로 아래(잡을 수 있는 범위)의 인형. 위에 얹힌 인형 우선 (서버 판정과 같은 규칙) */
  function targetUnderClaw() {
    let best = null, bestScore = Infinity;
    for (const m of meshes.values()) {
      if (!m.visible) continue;
      const d = Math.hypot((m.position.x - wx(claw.x)) / SIZE, (m.position.z - wz(claw.z)) / SIZE);
      if (d > GRAB_R) continue;
      const score = d - (m.userData.layer || 0) * 0.05;
      if (score < bestScore) { bestScore = score; best = m; }
    }
    return best;
  }
  let aimed = null;
  function setGlow(m, on) {
    m?.userData.inner.traverse((o) => {
      if (o.isMesh && o.material.emissive) o.material.emissive.setHex(on ? 0x3a2030 : 0x000000);
    });
  }

  /** 새 인형이 위에서 떨어져 자리에 놓임 */
  async function dropIn(m, item, delay) {
    placeMesh(m, item, false);
    const restY = m.position.y;
    m.visible = false;
    m.position.y = DROP_FROM_Y;
    m.rotation.y = item.yaw + 2.5;
    await new Promise((r) => setTimeout(r, delay));
    m.visible = true;
    await Promise.all([tween(m.position, 'y', restY, 1100, bounce), tween(m.rotation, 'y', item.yaw, 1100)]);
  }

  const moveTo = (x, z, ms) => Promise.all([tween(claw, 'x', x, ms), tween(claw, 'z', z, ms)]);

  return {
    /**
     * 서버가 준 인형 목록으로 기계 안을 맞춤.
     * shouldDrop(item) 이 true 인 새 인형은 위에서 떨어지는 연출로 등장
     */
    setLayout(items = [], shouldDrop = () => false) {
      const keep = new Set(items.map((i) => i.uid));
      for (const [uid, m] of meshes) {
        if (!keep.has(uid)) {
          scene.remove(m);
          meshes.delete(uid);
        }
      }
      let drops = 0;
      for (const it of items) {
        const key = [it.id, it.x, it.z, it.yaw, it.pose, it.layer].join('|');
        let m = meshes.get(it.uid);
        if (m && m.userData.key === key) continue;
        if (m && m.userData.id === it.id) {
          m.userData.key = key;
          placeMesh(m, it, true);
          continue;
        }
        if (m) scene.remove(m);
        m = buildMesh(it);
        m.userData.key = key;
        meshes.set(it.uid, m);
        scene.add(m);
        if (shouldDrop(it)) dropIn(m, it, drops++ * 350);
        else placeMesh(m, it, false);
      }
    },
    setInput(sx, sy) {
      input.sx = sx;
      input.sy = sy;
    },
    lock(v) {
      locked = v;
    },
    clawPos: () => ({ x: claw.x, z: claw.z }),
    holding: () => Boolean(held),
    /** 정면 ↔ 옆 전환. 옆 시점이 되면 true */
    toggleCamera() {
      targetYaw = isSide() ? 0 : Math.PI / 2;
      targetCamY = CAM_Y;
      viewChanged();
      return isSide();
    },
    /** 집게 아래 인형의 윗면 높이까지 내려감 (화면 연출, 판정은 서버) */
    lower() {
      const t = targetUnderClaw();
      let y = GRAB_EMPTY_Y;
      if (t) {
        t.updateMatrixWorld(true);
        y = Math.max(GRAB_EMPTY_Y, box.setFromObject(t).max.y + GRAB_ABOVE);
      }
      return tween(claw, 'y', y, LOWER_MS);
    },
    raise() {
      kick(0.5);
      return tween(claw, 'y', TOP_Y, RAISE_MS);
    },
    close() {
      kick(0.35);
      return tween(claw, 'open', 0, 350);
    },
    open: () => tween(claw, 'open', 1, 250),
    /** 인형을 집게에 매달기 (똑바로 선 자세로) */
    take(uid) {
      const m = meshes.get(uid);
      if (!m) return false;
      meshes.delete(uid);
      setGlow(m, false);
      if (aimed === m) aimed = null;
      m.userData.inner.rotation.set(0, 0, 0);
      m.userData.inner.position.set(0, 0, 0);
      held = m;
      return true;
    },
    /** 집게에서 미끄러져 떨어진 뒤, 서버가 정한 새 자리·자세로 굴러감 */
    async slip(items) {
      const m = held;
      if (!m) return;
      held = null;
      m.rotation.x = m.rotation.z = 0;
      await tween(m.position, 'y', 0.05, 450);
      const it = items.find((i) => i.uid === m.userData.uid);
      if (!it) {
        scene.remove(m);
        return;
      }
      m.userData.key = [it.id, it.x, it.z, it.yaw, it.pose, it.layer].join('|');
      meshes.set(it.uid, m);
      await placeMesh(m, it, true);
    },
    toChute() {
      const d = Math.hypot(claw.x - CHUTE.x, claw.z - CHUTE.z);
      return moveTo(CHUTE.x, CHUTE.z, d * CARRY_MS_PER_UNIT + 300);
    },
    /** 매달린 인형을 배출구로 떨어뜨리기 */
    async dropHeld() {
      const m = held;
      if (!m) return;
      held = null;
      await tween(m.position, 'y', -1.4, 600);
      scene.remove(m);
    },
    home() {
      const d = Math.hypot(claw.x - START.x, claw.z - START.z);
      return moveTo(START.x, START.z, d * CARRY_MS_PER_UNIT + 300);
    },
    burst() {
      const colors = ['#ff6fae', '#5ce1c6', '#ffd45c', '#ffffff'];
      const geo = new THREE.SphereGeometry(0.035, 6, 4);
      for (let i = 0; i < 70; i++) {
        const c = colors[i % 4];
        const m = mesh(geo, new THREE.MeshBasicMaterial({ color: c }), wx(CHUTE.x), 0.6, wz(CHUTE.z));
        scene.add(m);
        particles.push({
          m,
          v: new THREE.Vector3((Math.random() - 0.3) * 3, 3 + Math.random() * 3.5, (Math.random() - 0.5) * 3),
          life: 1.4,
        });
      }
    },
  };
}
