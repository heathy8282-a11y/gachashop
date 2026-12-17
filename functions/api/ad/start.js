import { json, err, getUser, randomId, now, kstDayStart, AD } from '../../../lib/util.js';

// POST /api/ad/start → 광고 시청 시작 기록
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err('로그인이 필요해요', 401);
  const done = await env.DB.prepare('SELECT COUNT(*) AS n FROM ad_views WHERE user_id = ? AND claimed_at >= ?')
    .bind(user.id, kstDayStart()).first();
  if (done.n >= AD.dailyLimit) return err('오늘 광고 보상을 모두 받았어요', 429);
  const id = randomId(12);
  await env.DB.prepare('INSERT INTO ad_views (id, user_id, started_at) VALUES (?, ?, ?)').bind(id, user.id, now()).run();
  return json({ adId: id, seconds: AD.seconds });
}
