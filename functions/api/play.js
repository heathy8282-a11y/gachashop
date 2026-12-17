import {
  json, err, getUser, readJson, now, activePrizes, getLayout, saveLayout, describeLayout,
  removeItem, dropItemNear, nextRefillAt, GRAB_RADIUS,
} from '../../lib/util.js';

// POST /api/play { x, z }  — 서버가 결과를 결정
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err('로그인이 필요해요', 401);
  const { x, z } = await readJson(request);
  const inRange = (v) => typeof v === 'number' && v >= 0 && v <= 1;
  if (!inRange(x) || !inRange(z)) return err('잘못된 위치예요');

  const prizes = await activePrizes(env);
  const state = await getLayout(env, user.id, prizes);
  if (!state.items.length) return err('인형이 다시 채워질 때까지 기다려 주세요', 409);

  const paid = await env.DB.prepare('UPDATE users SET credits = credits - 1 WHERE id = ? AND credits > 0').bind(user.id).run();
  if (!paid.meta.changes) return err('코인이 부족해요', 402);

  // 집게 범위 안의 인형 중 위에 얹힌 인형 먼저, 그다음 가까운 인형
  let target = null, dist = Infinity, best = Infinity;
  for (const it of state.items) {
    const d = Math.hypot(it.x - x, it.z - z);
    if (d > GRAB_RADIUS) continue;
    const score = d - it.layer * 0.05;
    if (score < best) { best = score; dist = d; target = it; }
  }

  let win = false, prize = null;
  const grabbed = Boolean(target);
  if (target) {
    const p = prizes.find((q) => q.id === target.prize);
    const chance = p ? p.win_rate * (1 - (dist / GRAB_RADIUS) * 0.7) : 0;
    if (p && Math.random() < chance) {
      const stock = await env.DB.prepare('UPDATE prizes SET stock = stock - 1 WHERE id = ? AND stock > 0').bind(p.id).run();
      if (stock.meta.changes) {
        win = true;
        prize = { id: p.id, name: p.name, emoji: p.emoji, color: p.color };
        await env.DB.prepare('INSERT INTO wins (user_id, prize_id, created_at) VALUES (?, ?, ?)').bind(user.id, p.id, now()).run();
        removeItem(state, target.uid);
      }
    }
    if (!win) dropItemNear(state, target.uid, { x, z });
    await saveLayout(env, user.id, state);
  }

  await env.DB.prepare('INSERT INTO plays (user_id, x, slot, prize_id, win, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(user.id, x, target?.uid ?? null, target?.prize ?? null, win ? 1 : 0, now()).run();
  const after = await env.DB.prepare('SELECT credits FROM users WHERE id = ?').bind(user.id).first();
  return json({
    win, grabbed, uid: target?.uid ?? null, prize, credits: after.credits,
    layout: describeLayout(state, prizes), nextRefillAt: nextRefillAt(state),
  });
}
