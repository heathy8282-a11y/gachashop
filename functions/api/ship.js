import { json, err, getUser, readJson, now } from '../../lib/util.js';

// POST /api/ship { winIds, name, phone, zipcode, address, address2, memo }
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err('로그인이 필요해요', 401);
  const b = await readJson(request);
  const clean = (v, max) => String(v ?? '').trim().slice(0, max);
  const name = clean(b.name, 30), phone = clean(b.phone, 20), zipcode = clean(b.zipcode, 10);
  const address = clean(b.address, 200), address2 = clean(b.address2, 100), memo = clean(b.memo, 200);
  if (!name || !/^[0-9-]{9,14}$/.test(phone) || !zipcode || !address) return err('받는 분, 연락처, 주소를 정확히 입력해주세요');
  const ids = Array.isArray(b.winIds) ? [...new Set(b.winIds.map(Number).filter(Number.isInteger))] : [];
  if (!ids.length || ids.length > 50) return err('배송할 인형을 선택해주세요');

  const ph = ids.map(() => '?').join(',');
  const owned = await env.DB.prepare(`SELECT COUNT(*) AS n FROM wins WHERE user_id = ? AND status = 'stored' AND id IN (${ph})`)
    .bind(user.id, ...ids).first();
  if (owned.n !== ids.length) return err('이미 신청했거나 없는 인형이 포함돼 있어요');

  const res = await env.DB.prepare(
    'INSERT INTO shipments (user_id, name, phone, zipcode, address, address2, memo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(user.id, name, phone, zipcode, address, address2, memo, now()).run();
  const shipId = res.meta.last_row_id;
  await env.DB.prepare(`UPDATE wins SET status = 'requested', shipment_id = ? WHERE user_id = ? AND status = 'stored' AND id IN (${ph})`)
    .bind(shipId, user.id, ...ids).run();
  return json({ ok: true, shipmentId: shipId });
}
