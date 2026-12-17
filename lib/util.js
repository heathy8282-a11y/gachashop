export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export const err = (message, status = 400) => json({ error: message }, status);

export const randomId = (bytes = 16) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const now = () => Date.now();

/** 한국시간 기준 오늘 0시 (ms) */
export function kstDayStart(t = Date.now()) {
  const off = 9 * 3600e3;
  return Math.floor((t + off) / 86400e3) * 86400e3 - off;
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

export async function getUser(request, env) {
  const auth = request.headers.get('authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!/^[a-f0-9]{32}$/.test(token)) return null;
  return env.DB.prepare('SELECT id, credits FROM users WHERE id = ?').bind(token).first();
}

export function isAdmin(request, env) {
  const t = request.headers.get('x-admin-token') || '';
  return Boolean(env.ADMIN_TOKEN) && env.ADMIN_TOKEN.length >= 12 && t === env.ADMIN_TOKEN;
}

// 충전 상품 (원 → 코인)
export const PACKAGES = [
  { id: 'p1', price: 1000, credits: 1, label: '코인 1개' },
  { id: 'p5', price: 5000, credits: 6, label: '코인 6개 (+1 보너스)' },
  { id: 'p10', price: 10000, credits: 13, label: '코인 13개 (+3 보너스)' },
];

export const AD = { seconds: 15, dailyLimit: 10, reward: 2 };
export const FREE = { dailyLimit: 3, reward: 1 };

// 기계 설정: 인형 수, 뽑힌 자리 다시 채우는 시간, 인형 사이 최소 거리 (좌표는 0~1, x: 왼→오, z: 뒤→앞)
export const MACHINE = { count: 12, stacked: 3, refillMs: 12 * 3600e3, gap: 0.01, version: 2 };
export const GRAB_RADIUS = 0.1; // public/game3d.js 의 GRAB_R 과 같게

export async function activePrizes(env) {
  const { results } = await env.DB.prepare(
    'SELECT id, name, emoji, color, win_rate, stock FROM prizes WHERE active = 1 AND stock > 0'
  ).all();
  return results;
}

export function pickPrize(prizes) {
  if (!prizes.length) return null;
  const total = prizes.reduce((s, p) => s + p.stock, 0);
  let r = Math.random() * total;
  for (const p of prizes) {
    r -= p.stock;
    if (r <= 0) return p.id;
  }
  return prizes[prizes.length - 1].id;
}

// 자세별 바닥 면적(캡슐): r = 반지름, h = 몸 방향 반길이(원이면 0), axis = 길쭉한 방향(인형 기준 'x' 또는 'z')
// public/game3d.js 의 실제 3D 모델을 재서 정한 값 (기계 폭 = 1)
export const FOOTPRINTS = {
  sit: { r: 0.095, h: 0, axis: 'z' },
  lean: { r: 0.097, h: 0.024, axis: 'z' },
  side: { r: 0.087, h: 0.102, axis: 'x' },
  back: { r: 0.099, h: 0.091, axis: 'z' },
  face: { r: 0.099, h: 0.09, axis: 'z' },
};
const WALL = 0.02; // 벽과의 여유
const CHUTE_BOX = { x: 0.2, z: 0.7 }; // 배출구 칸: x < 0.2 && z > 0.7
const POSES = [['sit', 30], ['lean', 20], ['side', 17], ['back', 17], ['face', 16]];
const r3 = (v) => Math.round(v * 1000) / 1000;
const floorItems = (state) => state.items.filter((i) => i.layer === 0);

function randPose() {
  let r = Math.random() * 100;
  for (const [p, w] of POSES) if ((r -= w) <= 0) return p;
  return 'sit';
}
// 앞쪽(카메라 쪽)을 보는 인형이 조금 더 많게
const randYaw = () => r3(Math.random() < 0.6 ? (Math.random() - 0.5) * 2.2 : (Math.random() - 0.5) * Math.PI * 2);

/** 인형 바닥 면적 캡슐: 선분(a~b) + 반지름 r */
export function capsuleOf(it) {
  const f = FOOTPRINTS[it.pose] || FOOTPRINTS.sit;
  // 3D 에서 rotation.y = yaw 일 때 인형 기준 z축 → (sin, cos), x축 → (cos, -sin)
  const [dx, dz] = f.axis === 'z' ? [Math.sin(it.yaw), Math.cos(it.yaw)] : [Math.cos(it.yaw), -Math.sin(it.yaw)];
  return { ax: it.x - dx * f.h, az: it.z - dz * f.h, bx: it.x + dx * f.h, bz: it.z + dz * f.h, r: f.r };
}
function pointSegDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az, len2 = vx * vx + vz * vz;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / len2)) : 0;
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}
function segsCross(c, d) {
  const o = (px, pz, qx, qz, rx, rz) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  return o(c.ax, c.az, c.bx, c.bz, d.ax, d.az) * o(c.ax, c.az, c.bx, c.bz, d.bx, d.bz) < 0 &&
    o(d.ax, d.az, d.bx, d.bz, c.ax, c.az) * o(d.ax, d.az, d.bx, d.bz, c.bx, c.bz) < 0;
}
/** 두 캡슐 사이 빈 거리 (음수면 겹침) */
export function capsuleGap(c, d) {
  const segDist = segsCross(c, d) ? 0 : Math.min(
    pointSegDist(c.ax, c.az, d.ax, d.az, d.bx, d.bz), pointSegDist(c.bx, c.bz, d.ax, d.az, d.bx, d.bz),
    pointSegDist(d.ax, d.az, c.ax, c.az, c.bx, c.bz), pointSegDist(d.bx, d.bz, c.ax, c.az, c.bx, c.bz),
  );
  return segDist - c.r - d.r;
}
/** 캡슐이 벽 안쪽이고 배출구 칸을 침범하지 않는지 */
function insideMachine(c) {
  for (const [x, z] of [[c.ax, c.az], [c.bx, c.bz]]) {
    if (x - c.r < WALL || x + c.r > 1 - WALL || z - c.r < WALL || z + c.r > 1 - WALL) return false;
  }
  // 배출구 칸(사각형)과의 거리: 캡슐 축 위 점들로 검사
  for (let k = 0; k <= 4; k++) {
    const x = c.ax + ((c.bx - c.ax) * k) / 4, z = c.az + ((c.bz - c.az) * k) / 4;
    const dx = Math.max(0, x - CHUTE_BOX.x), dz = Math.max(0, CHUTE_BOX.z - z);
    if (Math.hypot(dx, dz) < c.r + WALL) return false;
  }
  return true;
}
const fits = (cand, others) => {
  const c = capsuleOf(cand);
  return insideMachine(c) && others.every((o) => capsuleGap(c, capsuleOf(o)) >= MACHINE.gap);
};

/** 바닥의 빈 자리 + 자세 찾기. near 가 있으면 그 근처(놓친 인형이 떨어지는 곳) */
function findFloorSpot(state, near, ignoreUid) {
  const others = floorItems(state).filter((i) => i.uid !== ignoreUid);
  for (let t = 0; t < 1200; t++) {
    // 자리가 잘 안 나면 작은 자세(앉음)를 더 자주 시도
    const pose = t > 600 && Math.random() < 0.6 ? 'sit' : randPose();
    const spread = near ? Math.min(0.5, 0.06 + t * 0.003) : 0;
    const cand = {
      pose, yaw: randYaw(),
      x: r3(near ? near.x + (Math.random() - 0.5) * 2 * spread : Math.random()),
      z: r3(near ? near.z + (Math.random() - 0.5) * 2 * spread : Math.random()),
    };
    if (fits(cand, others)) return cand;
  }
  return null;
}

/** 바닥 인형 두 개에 걸쳐 얹을 자리 (다른 얹힌 인형과는 겹치지 않게) */
function findStackSpot(state) {
  const floor = floorItems(state);
  const tops = state.items.filter((i) => i.layer === 1);
  const used = new Set(tops.flatMap((i) => i.on || []));
  const pairs = [];
  for (let a = 0; a < floor.length; a++)
    for (let b = a + 1; b < floor.length; b++) {
      const A = floor[a], B = floor[b];
      if (used.has(A.uid) || used.has(B.uid)) continue;
      if (capsuleGap(capsuleOf(A), capsuleOf(B)) < 0.08) pairs.push([A, B]);
    }
  for (let t = 0; t < 40 && pairs.length; t++) {
    const [A, B] = pairs[Math.floor(Math.random() * pairs.length)];
    const pose = ['side', 'back', 'face'][Math.floor(Math.random() * 3)];
    // 두 인형 중심을 잇는 방향으로 길게 눕힘
    const ang = Math.atan2(B.x - A.x, B.z - A.z);
    const yaw = r3(pose === 'side' ? ang - Math.PI / 2 : ang);
    const cand = { pose, yaw, x: r3((A.x + B.x) / 2), z: r3((A.z + B.z) / 2), on: [A.uid, B.uid] };
    if (fits(cand, tops)) return cand;
  }
  return null;
}

function addItem(state, prizes, preferStack = false) {
  const prize = pickPrize(prizes);
  if (!prize) return false;
  let spot = preferStack ? findStackSpot(state) : null;
  let layer = spot ? 1 : 0;
  if (!spot) {
    spot = findFloorSpot(state);
    layer = 0;
  }
  if (!spot) {
    spot = findStackSpot(state);
    layer = 1;
  }
  if (!spot) return false;
  state.items.push({ uid: state.seq++, prize, ...spot, layer });
  return true;
}

/** 받치던 인형이 없어지거나 움직이면 위에 얹힌 인형은 바닥 빈 곳으로 떨어짐 */
function settleStacks(state, movedUid) {
  const floorUids = new Set(floorItems(state).map((i) => i.uid));
  floorUids.delete(movedUid); // 받치던 인형이 움직였으면 위 인형도 떨어짐
  for (const it of [...state.items]) {
    if (it.layer === 1 && !(it.on || []).every((u) => floorUids.has(u))) {
      it.layer = 0;
      delete it.on;
      const spot = findFloorSpot(state, it, it.uid);
      if (spot) Object.assign(it, spot);
      else state.items = state.items.filter((i) => i !== it); // 자리가 없으면 다음 충전 때 다시
      if (!spot) state.refills.push(Date.now());
      floorUids.add(it.uid);
    }
  }
}

/** 인형 제거 (당첨): 12시간 뒤 다시 채우기 예약 */
export function removeItem(state, uid) {
  state.items = state.items.filter((i) => i.uid !== uid);
  state.refills.push(Date.now() + MACHINE.refillMs);
  settleStacks(state);
}

/** 놓친 인형: 집게 근처에 새 자세로 떨어짐 */
export function dropItemNear(state, uid, near) {
  const it = state.items.find((i) => i.uid === uid);
  if (!it) return;
  const wasTop = it.layer === 1;
  it.layer = 0;
  delete it.on;
  const spot = findFloorSpot(state, near, uid);
  if (spot) Object.assign(it, spot);
  else if (wasTop) Object.assign(it, findFloorSpot(state, null, uid) || {});
  settleStacks(state, uid);
}

/** 기계 하나를 처음부터 채움 (DB 없이, 테스트에도 사용) */
export function fillMachine(state, prizes) {
  const fresh = state.items.length === 0 && state.refills.length === 0;
  let added = false;
  while (state.items.length + state.refills.length < MACHINE.count) {
    const stackNow = fresh && state.items.length >= MACHINE.count - MACHINE.stacked;
    if (!addItem(state, prizes, stackNow)) break;
    added = true;
  }
  return added;
}
/** 새 기계: 몇 번 배치해 보고 가장 꽉 찬 것 사용 */
export function generateMachine(prizes, seq = 1) {
  let best = null;
  for (let k = 0; k < 8; k++) {
    const state = { v: MACHINE.version, items: [], refills: [], seq };
    fillMachine(state, prizes);
    if (!best || state.items.length > best.items.length) best = state;
    if (best.items.length >= MACHINE.count) break;
  }
  return best;
}

/** 예전 규칙으로 놓인 기계: 인형 종류·번호는 그대로, 자리만 새로 */
function relayout(state) {
  const old = state.items;
  let best = null;
  for (let k = 0; k < 8; k++) {
    const trial = { ...state, items: [], refills: [...state.refills] };
    relayoutOnce(trial, old);
    if (!best || trial.items.length > best.items.length) best = trial;
    if (best.items.length === old.length) break;
  }
  state.items = best.items;
  state.refills = best.refills;
  state.v = MACHINE.version;
}
function relayoutOnce(state, old) {
  const bottoms = old.filter((i) => i.layer === 0);
  const tops = old.filter((i) => i.layer === 1);
  for (const it of [...bottoms, ...tops]) {
    let spot = it.layer === 1 ? findStackSpot(state) : null;
    let layer = spot ? 1 : 0;
    if (!spot) { spot = findFloorSpot(state); layer = 0; }
    if (!spot) { spot = findStackSpot(state); layer = 1; }
    if (!spot) { state.refills.push(Date.now()); continue; }
    const { on, ...rest } = it;
    state.items.push({ ...rest, ...spot, layer });
  }
}

/** 유저별 기계 상태 읽기. 없거나 옛 형식이면 새로 만들고, 시간이 된 빈자리는 채움 */
export async function getLayout(env, userId, prizes) {
  const row = await env.DB.prepare('SELECT layout FROM machine_state WHERE user_id = ?').bind(userId).first();
  let state = null;
  try {
    state = row ? JSON.parse(row.layout) : null;
  } catch {
    state = null; // 저장된 값이 깨졌으면 새 기계로
  }
  let changed = false;
  if (!state || Array.isArray(state) || !Array.isArray(state.items)) {
    state = generateMachine(prizes);
    changed = true;
  }
  // 재고가 없어진 인형은 다른 종류로
  const valid = new Set(prizes.map((p) => p.id));
  for (const it of state.items) {
    if (!valid.has(it.prize)) {
      const p = pickPrize(prizes);
      if (p) it.prize = p;
      changed = true;
    }
  }
  state.items = state.items.filter((i) => valid.has(i.prize));
  if (state.v !== MACHINE.version) {
    relayout(state);
    changed = true;
  }
  const stacked = JSON.stringify(state.items.map((i) => i.layer));
  settleStacks(state);
  if (JSON.stringify(state.items.map((i) => i.layer)) !== stacked) changed = true;
  // 시간이 지난 빈자리 채우기
  const t = Date.now();
  const due = state.refills.filter((r) => r <= t).length;
  if (due) {
    state.refills = state.refills.filter((r) => r > t);
    changed = true;
  }
  if (fillMachine(state, prizes)) changed = true;
  if (changed) await saveLayout(env, userId, state);
  return state;
}

export function saveLayout(env, userId, state) {
  return env.DB.prepare(
    'INSERT INTO machine_state (user_id, layout) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET layout = excluded.layout'
  )
    .bind(userId, JSON.stringify(state))
    .run();
}

/** 화면에 보낼 인형 목록 */
export function describeLayout(state, prizes) {
  const byId = Object.fromEntries(prizes.map((p) => [p.id, p]));
  return state.items
    .filter((i) => byId[i.prize])
    .map((i) => {
      const p = byId[i.prize];
      return { uid: i.uid, id: p.id, name: p.name, emoji: p.emoji, color: p.color, x: i.x, z: i.z, yaw: i.yaw, pose: i.pose, layer: i.layer };
    });
}

export const nextRefillAt = (state) => (state.refills.length ? Math.min(...state.refills) : null);
