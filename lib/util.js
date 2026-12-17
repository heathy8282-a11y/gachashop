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

// 기계 바닥의 인형 자리 (x: 왼→오, z: 뒤→앞, 0~1). 앞쪽 왼쪽 모서리는 배출구라 비워둠
export const SLOTS = [0.2, 0.45, 0.7].flatMap((z) => [0.4, 0.62, 0.84].map((x) => ({ x, z })));
export const GRAB_RADIUS = 0.08;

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

/** 유저별 기계 상태(슬롯별 인형) 읽기, 없으면 생성 */
export async function getLayout(env, userId, prizes) {
  const row = await env.DB.prepare('SELECT layout FROM machine_state WHERE user_id = ?').bind(userId).first();
  const valid = new Set(prizes.map((p) => p.id));
  let layout = row ? JSON.parse(row.layout) : [];
  let changed = !row;
  layout = SLOTS.map((_, i) => {
    const id = layout[i];
    if (id && valid.has(id)) return id;
    changed = true;
    return pickPrize(prizes);
  });
  if (changed) await saveLayout(env, userId, layout);
  return layout;
}

export function saveLayout(env, userId, layout) {
  return env.DB.prepare(
    'INSERT INTO machine_state (user_id, layout) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET layout = excluded.layout'
  )
    .bind(userId, JSON.stringify(layout))
    .run();
}

export function describeLayout(layout, prizes) {
  const byId = Object.fromEntries(prizes.map((p) => [p.id, p]));
  return layout.map((id) => {
    const p = byId[id];
    return p ? { id: p.id, name: p.name, emoji: p.emoji, color: p.color } : null;
  });
}
