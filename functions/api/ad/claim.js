import { json, err, getUser, readJson, now, kstDayStart, AD } from '../../../lib/util.js';

// POST /api/ad/claim { adId } → 충분히 시청했으면 코인 AD.reward개 지급
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err('로그인이 필요해요', 401);
  const { adId } = await readJson(request);
  const ad = await env.DB.prepare('SELECT started_at, claimed_at FROM ad_views WHERE id = ? AND user_id = ?')
    .bind(String(adId || ''), user.id).first();
  if (!ad || ad.claimed_at) return err('유효하지 않은 광고예요');
  if (now() - ad.started_at < (AD.seconds - 1) * 1000) return err('광고를 끝까지 시청해주세요');
  const done = await env.DB.prepare('SELECT COUNT(*) AS n FROM ad_views WHERE user_id = ? AND claimed_at >= ?')
    .bind(user.id, kstDayStart()).first();
  if (done.n >= AD.dailyLimit) return err('오늘 광고 보상을 모두 받았어요', 429);
  const upd = await env.DB.prepare('UPDATE ad_views SET claimed_at = ? WHERE id = ? AND claimed_at IS NULL').bind(now(), adId).run();
  if (!upd.meta.changes) return err('이미 보상을 받았어요');
  await env.DB.prepare('UPDATE users SET credits = credits + ? WHERE id = ?').bind(AD.reward, user.id).run();
  const u = await env.DB.prepare('SELECT credits FROM users WHERE id = ?').bind(user.id).first();
  return json({ credits: u.credits });
}
