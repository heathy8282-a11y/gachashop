import { json, err, isAdmin, readJson } from '../../../lib/util.js';

export async function onRequestGet({ request, env }) {
  if (!isAdmin(request, env)) return err('권한이 없어요', 401);
  const { results } = await env.DB.prepare('SELECT * FROM prizes ORDER BY rowid').all();
  return json({ prizes: results });
}

// POST /api/admin/prizes { id, name, emoji, color, win_rate, stock, active } → 추가 또는 수정
export async function onRequestPost({ request, env }) {
  if (!isAdmin(request, env)) return err('권한이 없어요', 401);
  const p = await readJson(request);
  if (!/^[a-z0-9_-]{1,30}$/.test(p.id || '')) return err('id는 영문 소문자/숫자로 입력하세요');
  const rate = Number(p.win_rate), stock = Number(p.stock);
  if (!(rate >= 0 && rate <= 1) || !Number.isInteger(stock) || stock < 0) return err('확률(0~1)과 재고를 확인하세요');
  await env.DB.prepare(
    `INSERT INTO prizes (id, name, emoji, color, win_rate, stock, active) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name, emoji=excluded.emoji, color=excluded.color,
       win_rate=excluded.win_rate, stock=excluded.stock, active=excluded.active`
  ).bind(p.id, String(p.name || p.id), String(p.emoji || '🧸'), String(p.color || '#cccccc'), rate, stock, p.active ? 1 : 0).run();
  return json({ ok: true });
}
