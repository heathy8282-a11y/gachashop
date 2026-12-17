import { json, err, getUser, readJson } from '../../../lib/util.js';

// POST /api/pay/confirm { paymentKey, orderId, amount } → 토스페이먼츠 결제 승인 후 코인 지급
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err('로그인이 필요해요', 401);
  const { paymentKey, orderId, amount } = await readJson(request);
  const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').bind(String(orderId), user.id).first();
  if (!order) return err('주문을 찾을 수 없어요', 404);
  if (order.status === 'paid') return json({ ok: true, already: true });
  if (Number(amount) !== order.amount) return err('결제 금액이 주문과 달라요');

  const res = await fetch('https://api.tosspayments.com/v1/payments/confirm', {
    method: 'POST',
    headers: {
      authorization: 'Basic ' + btoa(env.TOSS_SECRET_KEY + ':'),
      'content-type': 'application/json',
    },
    body: JSON.stringify({ paymentKey, orderId: order.id, amount: order.amount }),
  });
  const data = await res.json();
  if (!res.ok) return err(data.message || '결제 승인에 실패했어요', 400);

  const upd = await env.DB.prepare("UPDATE orders SET status = 'paid', payment_key = ? WHERE id = ? AND status = 'pending'")
    .bind(paymentKey, order.id).run();
  if (upd.meta.changes) {
    await env.DB.prepare('UPDATE users SET credits = credits + ? WHERE id = ?').bind(order.credits, user.id).run();
  }
  return json({ ok: true, credits: order.credits });
}
