import { json, err, getUser, now, kstDayStart, FREE } from '../../lib/util.js';

// POST /api/free → 하루 FREE.dailyLimit 번까지 무료 코인 지급
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err('로그인이 필요해요', 401);
  const count = () =>
    env.DB.prepare('SELECT COUNT(*) AS n FROM free_claims WHERE user_id = ? AND claimed_at >= ?')
      .bind(user.id, kstDayStart()).first();
  if ((await count()).n >= FREE.dailyLimit) return err('오늘 무료 충전을 다 썼어요', 429);
  await env.DB.prepare('INSERT INTO free_claims (user_id, claimed_at) VALUES (?, ?)').bind(user.id, now()).run();
  // 동시에 여러 번 눌러 한도를 넘었으면 방금 기록을 취소
  const used = (await count()).n;
  if (used > FREE.dailyLimit) {
    await env.DB.prepare(
      'DELETE FROM free_claims WHERE id = (SELECT MAX(id) FROM free_claims WHERE user_id = ?)'
    ).bind(user.id).run();
    return err('오늘 무료 충전을 다 썼어요', 429);
  }
  await env.DB.prepare('UPDATE users SET credits = credits + ? WHERE id = ?').bind(FREE.reward, user.id).run();
  const u = await env.DB.prepare('SELECT credits FROM users WHERE id = ?').bind(user.id).first();
  return json({ credits: u.credits, freeLeft: FREE.dailyLimit - used });
}
