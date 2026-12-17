import { ensureSchema } from '../../lib/schema.js';

// 모든 /api 요청 전에 DB 테이블이 있는지 확인 (없으면 자동 생성)
export async function onRequest(context) {
  try {
    await ensureSchema(context.env);
  } catch (e) {
    return new Response(JSON.stringify({ error: 'DB 연결 실패: ' + e.message }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }
  return context.next();
}
