import { json, err, getUser, readJson, now, activePrizes, getLayout, saveLayout, describeLayout, pickPrize, SLOTS, GRAB_RADIUS } from '../../lib/util.js';

// POST /api/play { x, z }  — 서버가 결과를 결정
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err('로그인이 필요해요', 401);
  const { x, z } = await readJson(request);
  const inRange = (v) => typeof v === 'number' && v >= 0 && v <= 1;
  if (!inRange(x) || !inRange(z)) return err('잘못된 위치예요');

  const paid = await env.DB.prepare('UPDATE users SET credits = credits - 1 WHERE id = ? AND credits > 0').bind(user.id).run();
  if (!paid.meta.changes) return err('코인이 부족해요', 402);

  const prizes = await activePrizes(env);
  const layout = await getLayout(env, user.id, prizes);

  // 가장 가까운 인형 찾기
  let slot = null, dist = Infinity;
  SLOTS.forEach((s, i) => {
    const d = Math.hypot(s.x - x, s.z - z);
    if (layout[i] && d < dist) { dist = d; slot = i; }
  });
  if (dist > GRAB_RADIUS) slot = null;

  let win = false, grabbed = false, prize = null;
  if (slot !== null) {
    const p = prizes.find((q) => q.id === layout[slot]);
    grabbed = true;
    const chance = p ? p.win_rate * (1 - (dist / GRAB_RADIUS) * 0.7) : 0;
    if (p && Math.random() < chance) {
      const stock = await env.DB.prepare('UPDATE prizes SET stock = stock - 1 WHERE id = ? AND stock > 0').bind(p.id).run();
      if (stock.meta.changes) {
        win = true;
        prize = { id: p.id, name: p.name, emoji: p.emoji, color: p.color };
        await env.DB.prepare('INSERT INTO wins (user_id, prize_id, created_at) VALUES (?, ?, ?)').bind(user.id, p.id, now()).run();
        if (p.stock - 1 <= 0) prizes.splice(prizes.indexOf(p), 1);
        layout[slot] = pickPrize(prizes);
        await saveLayout(env, user.id, layout);
      }
    }
  }

  await env.DB.prepare('INSERT INTO plays (user_id, x, slot, prize_id, win, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(user.id, x, slot, prize?.id ?? null, win ? 1 : 0, now()).run();
  const after = await env.DB.prepare('SELECT credits FROM users WHERE id = ?').bind(user.id).first();
  return json({ win, grabbed, slot, prize, credits: after.credits, layout: describeLayout(layout, prizes) });
}
