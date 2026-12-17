// ───────── API ─────────
const api = {
  token: localStorage.getItem('gs_token'),
  async call(path, { method = 'GET', body } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (this.token) headers.authorization = 'Bearer ' + this.token;
    const res = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || '요청에 실패했어요'), { status: res.status });
    return data;
  },
  setToken(t) {
    this.token = t;
    localStorage.setItem('gs_token', t);
  },
};

const $ = (s) => document.querySelector(s);
const state = { me: null, config: null, selected: new Set() };

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ───────── 탭 ─────────
function goto(name) {
  document.querySelectorAll('.tab').forEach((el) => el.classList.toggle('active', el.id === 'tab-' + name));
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.goto === name));
  window.scrollTo({ top: 0 });
}
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto]');
  if (g) goto(g.dataset.goto);
  const c = e.target.closest('[data-close]');
  if (c) c.closest('dialog').close();
});

// ───────── 세션 / 내 정보 ─────────
async function ensureSession() {
  if (api.token) {
    try {
      return await refresh();
    } catch (e) {
      if (e.status !== 401) throw e;
    }
  }
  const s = await api.call('/session', { method: 'POST' });
  api.setToken(s.token);
  await refresh();
}

async function refresh() {
  const me = await api.call('/me');
  state.me = me;
  if (!game.busy) game.layout = me.layout;
  render();
}

function render() {
  const me = state.me;
  if (!me) return;
  $('#credits').textContent = me.credits;
  $('#code').textContent = me.code;
  $('#ads-left').textContent = me.adsLeft;
  const stored = me.wins.filter((w) => w.status === 'stored');
  $('#box-badge').hidden = !stored.length;

  const statusText = { stored: '보관 중', requested: '배송 준비', shipped: '발송 완료' };
  $('#wins').innerHTML = me.wins.length
    ? me.wins
        .map(
          (w) => `<div class="win ${state.selected.has(w.id) ? 'sel' : ''}" data-id="${w.id}" data-status="${w.status}">
            <span class="e" style="background:${w.color}55">${w.emoji}</span>${esc(w.name)}
            <span class="tag">${statusText[w.status]}</span></div>`
        )
        .join('')
    : '<div class="empty">아직 뽑은 인형이 없어요 🥲</div>';
  $('#ship-btn').disabled = !state.selected.size;
  $('#ship-btn').textContent = state.selected.size ? `선택한 인형 ${state.selected.size}개 배송 신청` : '배송할 인형을 선택하세요';

  const shipText = { requested: '배송 준비 중', shipped: '발송 완료' };
  $('#ships').innerHTML = me.shipments.length
    ? me.shipments
        .map(
          (s) => `<div class="ship"><span class="st">${shipText[s.status]}</span>
            <b>#${s.id}</b> ${esc(s.name)} · ${new Date(s.created_at).toLocaleDateString('ko-KR')}
            <div class="sub small">${esc(s.address)}${s.tracking ? ` · 송장 ${esc(s.tracking)}` : ''}</div></div>`
        )
        .join('')
    : '<div class="sub">배송 신청 내역이 없어요.</div>';
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

$('#wins').addEventListener('click', (e) => {
  const el = e.target.closest('.win[data-status="stored"]');
  if (!el) return;
  const id = Number(el.dataset.id);
  state.selected.has(id) ? state.selected.delete(id) : state.selected.add(id);
  render();
});

$('#copy-code').onclick = async () => {
  await navigator.clipboard.writeText(state.me.code);
  toast('복구코드를 복사했어요');
};
$('#restore-btn').onclick = async () => {
  const code = $('#restore-input').value.trim();
  try {
    const r = await api.call('/session', { method: 'POST', body: { code } });
    api.setToken(r.token);
    state.selected.clear();
    await refresh();
    toast('계정을 불러왔어요');
  } catch (e) {
    toast(e.message);
  }
};

// ───────── 배송 신청 ─────────
$('#ship-btn').onclick = () => {
  $('#ship-summary').textContent = `인형 ${state.selected.size}개를 배송합니다.`;
  $('#ship-modal').showModal();
};
$('#find-addr').onclick = () => {
  if (!window.daum?.Postcode) return toast('주소 검색을 불러오지 못했어요');
  new daum.Postcode({
    oncomplete(d) {
      const f = $('#ship-form');
      f.zipcode.value = d.zonecode;
      f.address.value = d.roadAddress || d.jibunAddress;
      f.address2.focus();
    },
  }).open();
};
$('#ship-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = Object.fromEntries(new FormData(f));
  body.winIds = [...state.selected];
  try {
    await api.call('/ship', { method: 'POST', body });
    $('#ship-modal').close();
    f.reset();
    state.selected.clear();
    await refresh();
    toast('배송 신청이 완료됐어요!');
  } catch (err) {
    toast(err.message);
  }
});

// ───────── 광고 보상 ─────────
async function watchAd() {
  let ad;
  try {
    ad = await api.call('/ad/start', { method: 'POST' });
  } catch (e) {
    return toast(e.message);
  }
  const modal = $('#ad-modal');
  const claim = $('#ad-claim');
  let left = ad.seconds;
  claim.disabled = true;
  $('#ad-count').textContent = left;
  modal.showModal();
  const timer = setInterval(() => {
    left -= 1;
    $('#ad-count').textContent = Math.max(0, left);
    if (left <= 0) {
      clearInterval(timer);
      claim.disabled = false;
    }
  }, 1000);
  modal.onclose = () => clearInterval(timer);
  claim.onclick = async () => {
    try {
      const r = await api.call('/ad/claim', { method: 'POST', body: { adId: ad.adId } });
      state.me.credits = r.credits;
      modal.close();
      toast('코인 1개를 받았어요! 🪙');
      refresh();
    } catch (e) {
      toast(e.message);
    }
  };
}
$('#ad-btn').onclick = watchAd;
$('#ad-btn-2').onclick = watchAd;

// ───────── 결제 (토스페이먼츠) ─────────
function renderPackages() {
  $('#packages').innerHTML = state.config.packages
    .map((p) => `<button class="pkg" data-pkg="${p.id}"><b>🪙 ${p.label}</b><span class="price">${p.price.toLocaleString()}원</span></button>`)
    .join('');
}
$('#packages').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-pkg]');
  if (!b) return;
  if (!state.config.tossClientKey || !window.TossPayments) return toast('결제가 아직 준비되지 않았어요');
  try {
    const order = await api.call('/pay/order', { method: 'POST', body: { packageId: b.dataset.pkg } });
    const toss = TossPayments(state.config.tossClientKey);
    const payment = toss.payment({ customerKey: TossPayments.ANONYMOUS });
    await payment.requestPayment({
      method: 'CARD',
      amount: { currency: 'KRW', value: order.amount },
      orderId: order.orderId,
      orderName: order.orderName,
      successUrl: location.origin + '/pay-success.html',
      failUrl: location.origin + '/pay-fail.html',
    });
  } catch (err) {
    if (err.code !== 'USER_CANCEL') toast(err.message || '결제를 시작하지 못했어요');
  }
});

// ───────── 인형뽑기 게임 ─────────
const canvas = $('#stage');
const ctx = canvas.getContext('2d');
const W = 360, H = 480;
const IX = 12, IW = 336, RAIL_Y = 46, FLOOR_Y = 444, R = 25;
const SLOT_X = [0.26, 0.38, 0.5, 0.62, 0.74, 0.86];
const CHUTE_X = 0.075, MIN_X = 0.075, MAX_X = 0.94;
const CLAW_TOP = 80, CLAW_GRAB = FLOOR_Y - R - 34;

const game = {
  layout: [],
  busy: false,
  claw: { x: 0.5, y: CLAW_TOP, open: 1 },
  held: null, // 집게에 매달린 인형
  falling: null, // 떨어지는 인형 {x, y, prize}
  dir: 0,
  sparkles: [],
};

function fitCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
fitCanvas();

const px = (fx) => IX + fx * IW;
const slotY = (i) => FLOOR_Y - R - (i % 2 ? 6 : 0);
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
function tween(obj, key, to, ms) {
  return new Promise((done) => {
    const from = obj[key], t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      obj[key] = from + (to - from) * ease(k);
      k < 1 ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function drawPrize(p, x, y, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(0,0,0,.25)';
  ctx.beginPath();
  ctx.ellipse(0, R - 2, R * 0.9, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(-8, -10, 4, 0, 0, R);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.35, p.color);
  g.addColorStop(1, shade(p.color));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '28px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(p.emoji, 0, 2);
  ctx.restore();
}
function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.floor(v * 0.7));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function drawClaw() {
  const { x, y, open } = game.claw;
  const cx = px(x);
  // 레일
  ctx.fillStyle = '#4b3f78';
  ctx.fillRect(IX, RAIL_Y - 6, IW, 8);
  ctx.fillStyle = '#8f80c9';
  ctx.fillRect(cx - 16, RAIL_Y - 10, 32, 14);
  // 줄
  ctx.strokeStyle = '#cfc6ee';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, RAIL_Y + 4);
  ctx.lineTo(cx, y);
  ctx.stroke();
  // 조준선
  if (!game.busy) {
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = 'rgba(92,225,198,.45)';
    ctx.beginPath();
    ctx.moveTo(cx, y + 40);
    ctx.lineTo(cx, FLOOR_Y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (game.held) drawPrize(game.held, cx, y + 44);
  // 집게
  ctx.fillStyle = '#e9e4ff';
  ctx.beginPath();
  ctx.roundRect(cx - 14, y - 6, 28, 14, 5);
  ctx.fill();
  ctx.strokeStyle = '#e9e4ff';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  const a = 0.25 + open * 0.55;
  for (const s of [-1, 1]) {
    const ex = cx + s * Math.sin(a) * 26, ey = y + 8 + Math.cos(a) * 26;
    ctx.beginPath();
    ctx.moveTo(cx + s * 8, y + 6);
    ctx.lineTo(ex, ey);
    ctx.lineTo(ex - s * 9, ey + 14);
    ctx.stroke();
  }
}

function draw(t) {
  ctx.clearRect(0, 0, W, H);
  // 배경
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#22184a');
  bg.addColorStop(1, '#120e22');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // 조명
  for (let i = 0; i < 12; i++) {
    const on = Math.floor(t / 300 + i) % 3 === 0;
    ctx.fillStyle = on ? '#ffd45c' : '#5a4a8a';
    ctx.beginPath();
    ctx.arc(24 + i * 28.5, 18, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  // 바닥
  ctx.fillStyle = '#2d2456';
  ctx.fillRect(IX, FLOOR_Y, IW, H - FLOOR_Y);
  // 배출구
  const cx0 = IX, cw = px(0.15) - IX;
  ctx.fillStyle = '#0a0714';
  ctx.fillRect(cx0, FLOOR_Y - 70, cw, H - FLOOR_Y + 70);
  ctx.fillStyle = 'rgba(255,255,255,.12)';
  ctx.fillRect(cx0 + cw - 4, FLOOR_Y - 70, 4, 70);
  ctx.fillStyle = '#ff6fae';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('OUT', cx0 + cw / 2, FLOOR_Y + 20);
  // 인형들
  game.layout.forEach((p, i) => p && drawPrize(p, px(SLOT_X[i]), slotY(i)));
  if (game.falling) drawPrize(game.falling.prize, px(game.falling.x), game.falling.y);
  drawClaw();
  // 반짝이
  game.sparkles = game.sparkles.filter((s) => s.life > 0);
  for (const s of game.sparkles) {
    s.x += s.vx; s.y += s.vy; s.vy += 0.15; s.life -= 1;
    ctx.globalAlpha = Math.max(0, s.life / 60);
    ctx.fillStyle = s.c;
    ctx.fillRect(s.x, s.y, 4, 4);
  }
  ctx.globalAlpha = 1;
  // 유리 반사
  ctx.fillStyle = 'rgba(255,255,255,.05)';
  ctx.beginPath();
  ctx.moveTo(W * 0.62, 0); ctx.lineTo(W * 0.78, 0); ctx.lineTo(W * 0.48, H); ctx.lineTo(W * 0.32, H);
  ctx.fill();
}

let last = performance.now();
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  if (!game.busy && game.dir) game.claw.x = Math.max(MIN_X, Math.min(MAX_X, game.claw.x + game.dir * 0.45 * dt));
  draw(t);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

function burst() {
  const colors = ['#ff6fae', '#5ce1c6', '#ffd45c', '#fff'];
  for (let i = 0; i < 60; i++) {
    game.sparkles.push({ x: px(CHUTE_X), y: FLOOR_Y - 60, vx: (Math.random() - 0.3) * 6, vy: -Math.random() * 7, life: 60, c: colors[i % 4] });
  }
}

async function drop() {
  if (game.busy || !state.me) return;
  if (state.me.credits < 1) {
    toast('코인이 부족해요. 광고를 보거나 충전해주세요!');
    goto('charge');
    return;
  }
  game.busy = true;
  game.dir = 0;
  $('#drop').disabled = true;
  const claw = game.claw;
  const result = api.call('/play', { method: 'POST', body: { x: Number(claw.x.toFixed(4)) } }).catch((e) => e);

  await tween(claw, 'y', CLAW_GRAB, 1100);
  await tween(claw, 'open', 0, 350);
  const r = await result;
  if (r instanceof Error) {
    toast(r.message);
    await tween(claw, 'open', 1, 200);
    await tween(claw, 'y', CLAW_TOP, 700);
    return finish();
  }
  state.me.credits = r.credits;
  $('#credits').textContent = r.credits;

  if (r.slot !== null && r.slot !== undefined && game.layout[r.slot]) {
    game.held = game.layout[r.slot];
    game.layout[r.slot] = null;
  }
  await tween(claw, 'y', CLAW_TOP, 1000);

  if (game.held && !r.win) {
    // 흔들리다 놓침
    const slip = game.held;
    await wait(150);
    game.held = null;
    game.falling = { x: claw.x, y: CLAW_TOP + 44, prize: slip };
    await tween(game.falling, 'y', slotY(r.slot), 500);
    game.falling = null;
    game.layout = r.layout;
    toast(['아깝다! 😢', '거의 다 왔는데…', '살짝 미끄러졌어요!'][Math.floor(Math.random() * 3)]);
    await tween(claw, 'open', 1, 250);
    return finish();
  }

  await tween(claw, 'x', CHUTE_X, Math.abs(claw.x - CHUTE_X) * 1600 + 200);
  await tween(claw, 'open', 1, 250);
  if (game.held) {
    const p = game.held;
    game.held = null;
    game.falling = { x: CHUTE_X, y: CLAW_TOP + 44, prize: p };
    await tween(game.falling, 'y', H + 40, 600);
    game.falling = null;
    burst();
    game.layout = r.layout;
    $('#win-emoji').textContent = r.prize.emoji;
    $('#win-name').textContent = r.prize.name;
    $('#win-modal').showModal();
    refresh();
  } else {
    toast('빈 집게… 인형 정중앙을 노려보세요!');
    game.layout = r.layout;
  }
  return finish();
}

async function finish() {
  await tween(game.claw, 'x', 0.5, 600);
  game.busy = false;
  $('#drop').disabled = false;
}

// 조작
function hold(btn, dir) {
  const start = (e) => { e.preventDefault(); game.dir = dir; btn.classList.add('held'); };
  const stop = () => { if (game.dir === dir) game.dir = 0; btn.classList.remove('held'); };
  btn.addEventListener('pointerdown', start);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, stop));
}
hold($('#left'), -1);
hold($('#right'), 1);
$('#drop').onclick = drop;
document.addEventListener('keydown', (e) => {
  if (!$('#tab-game').classList.contains('active') || document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowLeft') game.dir = -1;
  else if (e.key === 'ArrowRight') game.dir = 1;
  else if (e.key === ' ') { e.preventDefault(); drop(); }
});
document.addEventListener('keyup', (e) => {
  if ((e.key === 'ArrowLeft' && game.dir === -1) || (e.key === 'ArrowRight' && game.dir === 1)) game.dir = 0;
});

// ───────── 시작 ─────────
(async () => {
  try {
    state.config = await api.call('/config');
    renderPackages();
    await ensureSession();
  } catch (e) {
    toast(e.message || '서버에 연결하지 못했어요');
  }
})();
