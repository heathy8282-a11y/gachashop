// 3D 인형뽑기 기계 (Three.js). 판정은 서버가 하고, 이 파일은 화면과 연출만 담당합니다.
import * as THREE from 'three';

// 인형 위치(x, z: 0~1)와 자세는 서버가 정해서 보내줘요 (lib/util.js 의 getLayout)

const SIZE = 3.6; // 기계 안쪽 가로/세로 (월드 단위)
const TOP_Y = 3.7; // 집게 대기 높이
const GRAB_R = 0.1; // 잡을 수 있는 범위 (서버 lib/util.js 의 GRAB_RADIUS 와 같게)
const CLAW_PAD = 0.03; // 집게 발톱 두께: 인형 표면과 이만큼 떨어져 멈춤
const SQUISH = 0.05; // 얹힌 인형이 아래 인형을 살짝 누르는 정도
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
  const y = -box.min.y;
  m.position.copy(saved[0]);
  m.rotation.copy(saved[1]);
  inner.rotation.copy(saved[2]);
  inner.position.copy(saved[3]);
  return { ox, oz, y };
}

/** 서버가 정한 자리·자세로 놓였을 때의 최종 상태 (바닥에 놓인 높이 기준) */
export function restFor(m, item) {
  const [rx, rz] = poseRotation(item);
  const { ox, oz, y } = fitPose(m, item, rx, rz);
  return { x: wx(item.x), y, z: wz(item.z), yaw: item.yaw, rx, rz, ox, oz };
}
export function applyRest(m, r) {
  const { inner } = m.userData;
  m.position.set(r.x, r.y, r.z);
  m.rotation.set(0, r.yaw, 0);
  inner.rotation.set(r.rx, 0, r.rz);
  inner.position.set(r.ox, 0, r.oz);
  m.updateMatrixWorld(true);
}

/** 인형을 이루는 덩어리들: 구는 정확한 모양, 나머지(귀·부리 등)는 상자로 */
export function solidsOf(m) {
  m.updateMatrixWorld(true);
  const out = [];
  m.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const sc = o.getWorldScale(new THREE.Vector3());
    const ws = g.boundingBox.getBoundingSphere(new THREE.Sphere()).applyMatrix4(o.matrixWorld);
    out.push({
      c: ws.center,
      rad2: (ws.radius + 0.1) ** 2, // 빠른 거리 검사용 (여유 0.1)
      inv: o.matrixWorld.clone().invert(),
      r: g.type === 'SphereGeometry' ? g.parameters.radius : 0,
      box: g.boundingBox,
      scale: Math.min(sc.x, sc.y, sc.z),
    });
  });
  return out;
}
const _p = new THREE.Vector3();
/** 점이 인형 덩어리 안에 있는지. shrink > 0 이면 표면을 그만큼 안쪽으로(눌림 허용), < 0 이면 바깥으로 */
export function insideSolids(solids, p, shrink = 0) {
  for (const s of solids) {
    if (p.distanceToSquared(s.c) > s.rad2) continue;
    _p.copy(p).applyMatrix4(s.inv);
    const k = shrink / s.scale;
    if (s.r) {
      if (_p.length() < s.r - k) return true;
    } else {
      const b = s.box;
      if (_p.x > b.min.x + k && _p.x < b.max.x - k && _p.y > b.min.y + k && _p.y < b.max.y - k &&
        _p.z > b.min.z + k && _p.z < b.max.z - k) return true;
    }
  }
  return false;
}
/** 인형 겉면의 점들 (겹침 검사용) */
export function surfacePoints(m, step = 4) {
  m.updateMatrixWorld(true);
  const pts = [];
  m.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += step) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
  });
  return pts;
}
/**
 * 위에 얹힌 인형을 아래 인형들과 겹치지 않는 가장 낮은 높이까지 올림 (살짝 눌린 정도는 허용).
 * m 과 supports 는 최종 자세(applyRest)로 놓여 있어야 함. 올릴 높이를 돌려줌
 */
export function stackLift(m, supports) {
  const near = supports.filter((o) => Math.hypot(o.position.x - m.position.x, o.position.z - m.position.z) < 1.6);
  const solids = near.flatMap(solidsOf);
  const pts = surfacePoints(m, 2);
  const own = solidsOf(m);
  const theirs = near.flatMap((o) => surfacePoints(o, 2));
  const q = new THREE.Vector3();
  // 양쪽 모두 검사: 위 인형의 겉면이 아래 인형 속에, 아래 인형의 겉면이 위 인형 속에 들어가면 겹침
  const hits = (dy) =>
    pts.some((p) => insideSolids(solids, q.set(p.x, p.y + dy, p.z), SQUISH)) ||
    theirs.some((p) => insideSolids(own, q.set(p.x, p.y - dy, p.z), SQUISH));
  if (!hits(0)) return 0;
  let lo = 0, hi = 1.6;
  for (let k = 0; k < 12; k++) {
    const mid = (lo + hi) / 2;
    if (hits(mid)) lo = mid;
    else hi = mid;
  }
  return hi;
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
  const hub = mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.18, 20), metal);
  clawG.add(hub);
  // 충돌 검사에 쓰는 집게 위의 점들 [부품, 부품 기준 위치]
  const clawSamples = [[hub, new THREE.Vector3(0, -0.09, 0)]];
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    clawSamples.push([hub, new THREE.Vector3(Math.cos(a) * 0.16, -0.09, Math.sin(a) * 0.16)]);
  }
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
    for (const part of [upper, tip]) {
      const hh = part.geometry.parameters.height / 2;
      for (let k = 0; k <= 4; k++) clawSamples.push([part, new THREE.Vector3(0, -hh + (hh * k) / 2, 0)]);
    }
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
  /** 인형을 최종 상태(rest)로. animate 면 굴러가듯 이동, fall 이면 위에서 떨어지듯 */
  function placeMesh(m, r, animate, fall = false) {
    const { inner } = m.userData;
    if (!animate) {
      applyRest(m, r);
      return Promise.resolve();
    }
    const ms = fall ? 700 : 450;
    // 각도는 가까운 쪽으로 돌기
    const yaw = m.rotation.y + Math.atan2(Math.sin(r.yaw - m.rotation.y), Math.cos(r.yaw - m.rotation.y));
    return Promise.all([
      tween(m.position, 'x', r.x, ms), tween(m.position, 'y', r.y, ms, fall ? bounce : undefined), tween(m.position, 'z', r.z, ms),
      tween(m.rotation, 'x', 0, ms), tween(m.rotation, 'z', 0, ms), tween(m.rotation, 'y', yaw, ms),
      tween(inner.rotation, 'x', r.rx, ms), tween(inner.rotation, 'z', r.rz, ms),
      tween(inner.position, 'x', r.ox, ms), tween(inner.position, 'z', r.oz, ms),
    ]);
  }

  /**
   * 모든 인형의 최종 상태 계산: 바닥 인형은 바닥에, 얹힌 인형은 아래 인형 위에 실제로 닿는 높이에.
   * 계산하는 동안만 잠깐 최종 자세로 옮겼다가 되돌림
   */
  function computeRests(entries) {
    const saved = entries.map(([m]) => [m, m.position.clone(), m.rotation.clone(), m.userData.inner.position.clone(), m.userData.inner.rotation.clone()]);
    const floor = [];
    for (const [m, it] of entries) {
      m.userData.next = restFor(m, it);
      applyRest(m, m.userData.next);
      if (!it.layer) floor.push(m);
    }
    for (const [m, it] of entries) {
      if (!it.layer) continue;
      // 자기 자신과 주변 바닥 인형이 그대로면 지난번 계산 재사용
      const near = floor.filter((o) => Math.hypot(o.position.x - m.position.x, o.position.z - m.position.z) < 1.6);
      const key = [m.userData.uid, JSON.stringify(m.userData.next), ...near.map((o) => o.userData.uid + JSON.stringify(o.userData.next))].join('|');
      if (m.userData.liftKey !== key) {
        m.userData.liftKey = key;
        m.userData.lift = stackLift(m, near);
      }
      m.userData.next.y += m.userData.lift;
    }
    for (const [m, p, r, ip, ir] of saved) {
      m.position.copy(p);
      m.rotation.copy(r);
      m.userData.inner.position.copy(ip);
      m.userData.inner.rotation.copy(ir);
      m.updateMatrixWorld(true);
    }
  }
  const sameRest = (a, b) => a && b && ['x', 'y', 'z', 'yaw', 'rx', 'rz', 'ox', 'oz'].every((k) => Math.abs(a[k] - b[k]) < 0.005);

  /** 집게가 (x,z 위치, 높이 y, 벌린 정도 open)일 때 인형이나 바닥에 닿는지 */
  const _q = new THREE.Vector3();
  function clawTouches(y, open, solids) {
    const saved = [clawG.position.clone(), clawG.rotation.clone(), hinges.map((h) => h.rotation.x)];
    clawG.position.set(wx(claw.x), y, wz(claw.z));
    clawG.rotation.set(0, 0, 0);
    for (const h of hinges) h.rotation.x = -(0.12 + open * 0.5);
    clawG.updateMatrixWorld(true);
    let hit = false;
    for (const [o, lp] of clawSamples) {
      _q.copy(lp).applyMatrix4(o.matrixWorld);
      if (_q.y < 0.02 || insideSolids(solids, _q, -CLAW_PAD)) {
        hit = true;
        break;
      }
    }
    clawG.position.copy(saved[0]);
    clawG.rotation.copy(saved[1]);
    hinges.forEach((h, k) => (h.rotation.x = saved[2][k]));
    clawG.updateMatrixWorld(true);
    return hit;
  }
  /** 집게가 신경 쓸 인형: 잡을 인형이 있으면 그 인형만, 없으면 주변 전부 */
  function solidsNearClaw() {
    const t = targetUnderClaw();
    if (t) return solidsOf(t);
    const cx = wx(claw.x), cz = wz(claw.z);
    return [...meshes.values()]
      .filter((m) => m.visible && Math.hypot(m.position.x - cx, m.position.z - cz) < 1.6)
      .flatMap(solidsOf);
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
  async function dropIn(m, r, delay, yaw) {
    placeMesh(m, r, false);
    const restY = m.position.y;
    m.visible = false;
    m.position.y = DROP_FROM_Y;
    m.rotation.y = yaw + 2.5;
    await new Promise((res) => setTimeout(res, delay));
    m.visible = true;
    await Promise.all([tween(m.position, 'y', restY, 1100, bounce), tween(m.rotation, 'y', yaw, 1100)]);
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
      const entries = [];
      const fresh = new Set();
      for (const it of items) {
        let m = meshes.get(it.uid);
        if (m && m.userData.id !== it.id) {
          scene.remove(m);
          m = null;
        }
        if (!m) {
          m = buildMesh(it);
          meshes.set(it.uid, m);
          scene.add(m);
          fresh.add(m);
        }
        entries.push([m, it]);
      }
      // 바닥 인형을 먼저 놓고, 얹힌 인형은 그 위에 닿는 높이로
      entries.sort((a, b) => a[1].layer - b[1].layer);
      computeRests(entries);
      let drops = 0;
      for (const [m, it] of entries) {
        const r = m.userData.next;
        if (fresh.has(m)) {
          if (shouldDrop(it)) dropIn(m, r, drops++ * 350, it.yaw);
          else placeMesh(m, r, false);
        } else if (!sameRest(r, m.userData.rest)) {
          placeMesh(m, r, true);
        }
        m.userData.rest = r;
        m.userData.layer = it.layer;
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
    /** 집게를 벌린 채 내려가다 인형(또는 바닥)에 닿기 직전에 멈춤 (화면 연출, 판정은 서버) */
    lower() {
      const solids = solidsNearClaw();
      let y = TOP_Y;
      for (let yy = TOP_Y; yy > -0.6; yy -= 0.02) {
        if (clawTouches(yy, claw.open, solids)) break;
        y = yy;
      }
      return tween(claw, 'y', y, LOWER_MS);
    },
    raise() {
      kick(0.5);
      return tween(claw, 'y', TOP_Y, RAISE_MS);
    },
    /** 발톱을 오므리다 인형 표면에 닿으면 멈춤 (아무것도 없으면 끝까지) */
    close() {
      kick(0.35);
      const solids = solidsNearClaw();
      let open = claw.open;
      for (let o = claw.open; o >= 0; o -= 0.04) {
        if (clawTouches(claw.y, o, solids)) break;
        open = Math.max(0, o);
      }
      if (open < 0.04) open = 0;
      return tween(claw, 'open', open, 350);
    },
    open: () => tween(claw, 'open', 1, 250),
    /** 인형을 지금 모습 그대로 집게에 붙여 함께 들어 올림 */
    take(uid) {
      const m = meshes.get(uid);
      if (!m) return false;
      meshes.delete(uid);
      setGlow(m, false);
      if (aimed === m) aimed = null;
      clawG.attach(m);
      held = m;
      return true;
    },
    /** 집게에서 미끄러져 떨어진 뒤, 서버가 정한 새 자리·자세로 */
    async slip(items) {
      const m = held;
      if (!m) return;
      held = null;
      scene.attach(m);
      const it = items.find((i) => i.uid === m.userData.uid);
      if (!it) {
        scene.remove(m);
        return;
      }
      meshes.set(it.uid, m);
      m.userData.layer = it.layer;
      const entries = items.filter((i) => meshes.has(i.uid)).map((i) => [meshes.get(i.uid), i]).sort((a, b) => a[1].layer - b[1].layer);
      computeRests(entries);
      m.userData.rest = m.userData.next;
      await placeMesh(m, m.userData.rest, true, true);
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
      scene.attach(m);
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
