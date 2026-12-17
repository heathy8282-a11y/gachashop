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
export const MACHINE = { count: 12, stacked: 2, refillMs: 12 * 3600e3, minGap: 0.12 };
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

const AREA = { min: 0.1, max: 0.92 };
const POSES = [['sit', 35], ['lean', 20], ['side', 15], ['back', 15], ['face', 15]];
const clamp01 = (v) => Math.min(AREA.max, Math.max(AREA.min, v));
const r3 = (v) => Math.round(v * 1000) / 1000;
const inChute = (x, z) => x < 0.32 && z > 0.58; // 배출구 칸 + 누운 인형이 걸치지 않을 여유
const floorItems = (state) => state.items.filter((i) => i.layer === 0);

function randPose() {
  let r = Math.random() * 100;
  for (const [p, w] of POSES) if ((r -= w) <= 0) return p;
  return 'sit';
}
// 앞쪽(카메라 쪽)을 보는 인형이 조금 더 많게
const randYaw = () => r3(Math.random() < 0.6 ? (Math.random() - 0.5) * 2.2 : (Math.random() - 0.5) * Math.PI * 2);

/** 바닥의 빈 자리 찾기. near 가 있으면 그 근처(놓친 인형이 떨어지는 곳) */
function findFloorSpot(state, near, ignoreUid) {
  const others = floorItems(state).filter((i) => i.uid !== ignoreUid);
  for (let t = 0; t < 80; t++) {
    const spread = near ? 0.08 + t * 0.004 : 0;
    const x = near ? clamp01(near.x + (Math.random() - 0.5) * 2 * spread) : AREA.min + Math.random() * (AREA.max - AREA.min);
    const z = near ? clamp01(near.z + (Math.random() - 0.5) * 2 * spread) : AREA.min + Math.random() * (AREA.max - AREA.min);
    if (inChute(x, z)) continue;
    if (others.every((o) => Math.hypot(o.x - x, o.z - z) >= MACHINE.minGap)) return { x: r3(x), z: r3(z) };
  }
  return null;
}

/** 가까운 바닥 인형 두 개 사이 위에 얹을 자리 */
function findStackSpot(state) {
  const floor = floorItems(state);
  const used = new Set(state.items.filter((i) => i.layer === 1).flatMap((i) => i.on || []));
  const pairs = [];
  for (let a = 0; a < floor.length; a++)
    for (let b = a + 1; b < floor.length; b++) {
      const A = floor[a], B = floor[b];
      if (used.has(A.uid) || used.has(B.uid)) continue;
      if (Math.hypot(A.x - B.x, A.z - B.z) < 0.2) pairs.push([A, B]);
    }
  if (!pairs.length) return null;
  const [A, B] = pairs[Math.floor(Math.random() * pairs.length)];
  return { x: r3((A.x + B.x) / 2), z: r3((A.z + B.z) / 2), on: [A.uid, B.uid] };
}

function addItem(state, prizes, preferStack = false) {
  const prize = pickPrize(prizes);
  if (!prize) return false;
  let spot = preferStack ? findStackSpot(state) : null;
  let layer = spot ? 1 : 0;
  if (!spot) spot = findFloorSpot(state);
  if (!spot) {
    spot = findStackSpot(state);
    layer = 1;
  }
  if (!spot) return false;
  state.items.push({
    uid: state.seq++, prize, x: spot.x, z: spot.z, yaw: randYaw(),
    pose: layer ? ['side', 'back', 'face'][Math.floor(Math.random() * 3)] : randPose(),
    layer, ...(layer ? { on: spot.on } : {}),
  });
  return true;
}

/** 받치던 인형이 없어지거나 움직이면 위에 얹힌 인형은 바닥으로 */
function settleStacks(state) {
  const floorUids = new Set(floorItems(state).map((i) => i.uid));
  for (const it of state.items) {
    if (it.layer === 1 && !(it.on || []).every((u) => floorUids.has(u))) {
      it.layer = 0;
      delete it.on;
      const spot = findFloorSpot(state, it, it.uid);
      if (spot) Object.assign(it, spot);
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
  it.layer = 0;
  delete it.on;
  Object.assign(it, findFloorSpot(state, near, uid) || {});
  it.pose = randPose();
  it.yaw = randYaw();
  settleStacks(state);
}

/** 유저별 기계 상태 읽기. 없거나 옛 형식이면 새로 만들고, 시간이 된 빈자리는 채움 */
export async function getLayout(env, userId, prizes) {
  const row = await env.DB.prepare('SELECT layout FROM machine_state WHERE user_id = ?').bind(userId).first();
  let state = row ? JSON.parse(row.layout) : null;
  let changed = false;
  if (!state || Array.isArray(state) || !Array.isArray(state.items)) {
    state = { items: [], refills: [], seq: 1 };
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
  const fresh = state.items.length === 0 && state.refills.length === 0;
  while (state.items.length + state.refills.length < MACHINE.count) {
    const stackNow = fresh && state.items.length >= MACHINE.count - MACHINE.stacked;
    if (!addItem(state, prizes, stackNow)) break;
    changed = true;
  }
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
