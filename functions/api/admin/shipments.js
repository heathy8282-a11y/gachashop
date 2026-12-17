import { json, err, isAdmin, readJson } from '../../../lib/util.js';

// GET /api/admin/shipments → 배송 신청 목록
export async function onRequestGet({ request, env }) {
  if (!isAdmin(request, env)) return err('권한이 없어요', 401);
  const { results } = await env.DB.prepare('SELECT * FROM shipments ORDER BY id DESC LIMIT 500').all();
  const { results: items } = await env.DB.prepare(
    `SELECT w.shipment_id, p.name, p.emoji FROM wins w JOIN prizes p ON p.id = w.prize_id WHERE w.shipment_id IS NOT NULL`
  ).all();
  for (const s of results) s.items = items.filter((i) => i.shipment_id === s.id).map((i) => `${i.emoji} ${i.name}`);
  return json({ shipments: results });
}

// POST /api/admin/shipments { id, status, tracking }
export async function onRequestPost({ request, env }) {
  if (!isAdmin(request, env)) return err('권한이 없어요', 401);
  const { id, status, tracking } = await readJson(request);
  if (!['requested', 'shipped'].includes(status)) return err('잘못된 상태');
  await env.DB.prepare('UPDATE shipments SET status = ?, tracking = ? WHERE id = ?').bind(status, String(tracking || ''), Number(id)).run();
  await env.DB.prepare('UPDATE wins SET status = ? WHERE shipment_id = ?').bind(status, Number(id)).run();
  return json({ ok: true });
}
