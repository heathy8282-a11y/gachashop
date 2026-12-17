import { json, err, getUser, readJson, randomId, now, PACKAGES } from '../../../lib/util.js';

// POST /api/pay/order { packageId } → 결제 전 주문 생성 (금액은 서버가 결정)
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err('로그인이 필요해요', 401);
  if (!env.TOSS_CLIENT_KEY || !env.TOSS_SECRET_KEY) return err('결제가 아직 설정되지 않았어요', 503);
  const { packageId } = await readJson(request);
  const pkg = PACKAGES.find((p) => p.id === packageId);
  if (!pkg) return err('없는 상품이에요');
  const orderId = 'GS' + randomId(12);
  await env.DB.prepare('INSERT INTO orders (id, user_id, amount, credits, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(orderId, user.id, pkg.price, pkg.credits, now()).run();
  return json({ orderId, amount: pkg.price, orderName: `뽑기상점 ${pkg.label}` });
}
