import { json, err, getUser, activePrizes, getLayout, describeLayout, nextRefillAt, AD, FREE, kstDayStart } from '../../lib/util.js';

// GET /api/me → 코인, 기계 상태, 보관함, 배송 내역
export async function onRequestGet({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err('로그인이 필요해요', 401);
  const prizes = await activePrizes(env);
  const machine = await getLayout(env, user.id, prizes);
  const [wins, ships, ads, free] = await Promise.all([
    env.DB.prepare(
      `SELECT w.id, w.status, w.created_at, p.name, p.emoji, p.color
       FROM wins w JOIN prizes p ON p.id = w.prize_id WHERE w.user_id = ? ORDER BY w.id DESC`
    ).bind(user.id).all(),
    env.DB.prepare(
      'SELECT id, name, address, status, tracking, created_at FROM shipments WHERE user_id = ? ORDER BY id DESC'
    ).bind(user.id).all(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM ad_views WHERE user_id = ? AND claimed_at >= ?')
      .bind(user.id, kstDayStart()).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM free_claims WHERE user_id = ? AND claimed_at >= ?')
      .bind(user.id, kstDayStart()).first(),
  ]);
  return json({
    credits: user.credits,
    code: user.id,
    layout: describeLayout(machine, prizes),
    nextRefillAt: nextRefillAt(machine),
    wins: wins.results,
    shipments: ships.results,
    adsLeft: Math.max(0, AD.dailyLimit - ads.n),
    freeLeft: Math.max(0, FREE.dailyLimit - free.n),
  });
}
