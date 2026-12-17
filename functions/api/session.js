import { json, err, randomId, now, readJson, kstDayStart } from '../../lib/util.js';

// POST /api/session  → 새 계정 발급, 또는 { code } 로 기존 계정 복구
export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (body.code) {
    const code = String(body.code).trim().toLowerCase();
    const user = /^[a-f0-9]{32}$/.test(code)
      ? await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(code).first()
      : null;
    if (!user) return err('복구코드를 찾을 수 없어요', 404);
    return json({ token: user.id });
  }
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const made = await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE ip = ? AND created_at >= ?')
    .bind(ip, kstDayStart())
    .first();
  if (made.n >= 5) return err('오늘 이 네트워크에서 만들 수 있는 계정 수를 넘었어요', 429);
  const id = randomId(16);
  await env.DB.prepare('INSERT INTO users (id, credits, ip, created_at) VALUES (?, 0, ?, ?)').bind(id, ip, now()).run();
  return json({ token: id });
}
