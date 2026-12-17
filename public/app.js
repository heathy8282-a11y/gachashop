import { createGame } from './game3d.js';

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
  if (!game.busy) showLayout(me.layout);
  render();
}

// 기계 안 인형 표시. 전에 못 본 새 인형(12시간 뒤 충전된 인형)은 위에서 떨어지며 등장
let firstLayout = true;
const seenKey = () => 'gs_seen_' + (api.token || '').slice(0, 8);
function showLayout(items) {
  let shouldDrop = () => true;
  if (firstLayout) {
    firstLayout = false;
    const raw = localStorage.getItem(seenKey());
    const seen = raw ? new Set(JSON.parse(raw)) : null;
    shouldDrop = (it) => Boolean(seen) && !seen.has(it.uid); // 처음 방문이면 연출 없이
  }
  g3?.setLayout(items, shouldDrop);
  localStorage.setItem(seenKey(), JSON.stringify(items.map((i) => i.uid)));
}

function render() {
  const me = state.me;
  if (!me) return;
  $('#credits').textContent = me.credits;
  $('#code').textContent = me.code;
  $('#ads-left').textContent = me.adsLeft;
  $('#free-left').textContent = me.freeLeft;
  $('#charge-btn').textContent = me.freeLeft > 0 ? `🪙 무료 코인 받기 (C) · ${me.freeLeft}회` : '📺 광고 보고 코인 2개 (C)';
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
    firstLayout = true;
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
      toast(`코인 ${state.config.ad.reward}개를 받았어요! 🪙`);
      refresh();
    } catch (e) {
      toast(e.message);
    }
  };
}
$('#ad-btn').onclick = watchAd;

// C키 / 코인 받기 버튼: 오늘 무료 횟수가 남았으면 무료 코인, 아니면 광고
let charging = false;
async function chargeKey() {
  if (charging || !state.me) return;
  if (state.me.freeLeft <= 0) return watchAd();
  charging = true;
  try {
    const r = await api.call('/free', { method: 'POST' });
    state.me.credits = r.credits;
    state.me.freeLeft = r.freeLeft;
    render();
    toast(r.freeLeft ? `무료 코인 +1 🪙 (오늘 남은 무료 ${r.freeLeft}회)` : '무료 코인 +1 🪙 이제부터는 광고를 보면 2개씩 받아요');
  } catch (e) {
    if (e.status === 429) {
      state.me.freeLeft = 0;
      render();
      watchAd();
    } else toast(e.message);
  } finally {
    charging = false;
  }
}
$('#charge-btn').onclick = chargeKey;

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

// ───────── 인형뽑기 게임 (3D) ─────────
const updateCamLabel = (side) => {
  $('#cam').textContent = side ? '📷 앞에서 보기' : '📷 옆에서 보기';
};
const g3 = createGame($('#stage'), { onView: updateCamLabel });
const game = { busy: false };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function drop() {
  if (game.busy || !state.me || !g3) return;
  if (!state.me.layout?.length) {
    toast('인형이 다시 채워질 때까지 기다려 주세요');
    return;
  }
  if (state.me.credits < 1) {
    toast('코인이 부족해요. 광고를 보거나 충전해주세요!');
    goto('charge');
    return;
  }
  game.busy = true;
  g3.lock(true);
  $('#drop').disabled = true;
  const { x, z } = g3.clawPos();
  const result = api
    .call('/play', { method: 'POST', body: { x: Number(x.toFixed(4)), z: Number(z.toFixed(4)) } })
    .catch((e) => e);

  await g3.lower();
  await g3.close();
  const r = await result;
  if (r instanceof Error) {
    toast(r.message);
    await g3.open();
    await g3.raise();
    return finish();
  }
  state.me.credits = r.credits;
  state.me.layout = r.layout;
  state.me.nextRefillAt = r.nextRefillAt;
  $('#credits').textContent = r.credits;

  if (r.uid !== null && r.uid !== undefined) g3.take(r.uid);
  await g3.raise();

  if (g3.holding() && !r.win) {
    // 흔들리다 놓침
    await wait(150);
    await g3.slip(r.layout);
    showLayout(r.layout);
    toast(['아깝다! 😢', '거의 다 왔는데…', '살짝 미끄러졌어요!'][Math.floor(Math.random() * 3)]);
    await g3.open();
    return finish();
  }

  await g3.toChute();
  await g3.open();
  if (r.win) {
    await g3.dropHeld();
    g3.burst();
    showLayout(r.layout);
    $('#win-emoji').textContent = r.prize.emoji;
    $('#win-name').textContent = r.prize.name;
    $('#win-modal').showModal();
    refresh();
  } else {
    toast('빈 집게… 인형 정중앙을 노려보세요!');
    showLayout(r.layout);
  }
  return finish();
}

async function finish() {
  await g3.home();
  game.busy = false;
  g3.lock(false);
  $('#drop').disabled = false;
}

// 조작: 화면 기준 방향 (sx: 좌우, sy: 위=안쪽). 스틱이 움직이는 중이면 스틱 우선
const dir = { sx: 0, sy: 0 }; // 키보드
const stick = { sx: 0, sy: 0, active: false };
const applyDir = () => (stick.active ? g3?.setInput(stick.sx, stick.sy) : g3?.setInput(dir.sx, dir.sy));

// 아날로그 스틱: 받침 중심에서 손가락까지의 방향과 거리 → -1~1
const stickEl = $('#stick');
const knob = stickEl.querySelector('.stick-knob');
const shaft = stickEl.querySelector('.stick-shaft');
const STICK_TRAVEL = 52; // 공이 움직일 수 있는 최대 거리(px)
const DEAD_ZONE = 0.15;
function setStick(px, py) {
  knob.style.transform = `translate(-50%, -50%) translate(${px}px, ${py}px)`;
  const len = Math.hypot(px, py);
  shaft.style.height = `${len}px`;
  shaft.style.transform = `translateX(-50%) rotate(${Math.atan2(-px, py)}rad)`;
}
function stickMove(e) {
  const r = stickEl.getBoundingClientRect();
  let px = e.clientX - (r.left + r.width / 2);
  let py = e.clientY - (r.top + r.height / 2);
  const len = Math.hypot(px, py);
  if (len > STICK_TRAVEL) {
    px = (px / len) * STICK_TRAVEL;
    py = (py / len) * STICK_TRAVEL;
  }
  setStick(px, py);
  const mag = Math.min(1, len / STICK_TRAVEL);
  const k = mag < DEAD_ZONE ? 0 : (mag - DEAD_ZONE) / (1 - DEAD_ZONE) / (mag || 1);
  stick.sx = (px / STICK_TRAVEL) * k;
  stick.sy = (-py / STICK_TRAVEL) * k;
  applyDir();
}
function stickEnd() {
  stick.active = false;
  stick.sx = stick.sy = 0;
  stickEl.classList.remove('active');
  setStick(0, 0);
  applyDir();
}
stickEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  stickEl.setPointerCapture(e.pointerId);
  stick.active = true;
  stickEl.classList.add('active');
  stickMove(e);
});
stickEl.addEventListener('pointermove', (e) => stick.active && stickMove(e));
stickEl.addEventListener('pointerup', stickEnd);
stickEl.addEventListener('pointercancel', stickEnd);
$('#drop').onclick = drop;
function toggleCamera() {
  if (!g3) return;
  updateCamLabel(g3.toggleCamera());
}
$('#cam').onclick = toggleCamera;

const KEYS = { ArrowLeft: ['sx', -1], ArrowRight: ['sx', 1], ArrowUp: ['sy', 1], ArrowDown: ['sy', -1] };
document.addEventListener('keydown', (e) => {
  if (!$('#tab-game').classList.contains('active') || document.querySelector('dialog[open]')) return;
  if (KEYS[e.key]) {
    e.preventDefault();
    const [k, v] = KEYS[e.key];
    dir[k] = v;
    applyDir();
  } else if (e.key === ' ') {
    e.preventDefault();
    drop();
  } else if (e.code === 'KeyC' && !e.repeat) {
    chargeKey();
  } else if (e.code === 'KeyV' && !e.repeat) {
    toggleCamera();
  }
});
document.addEventListener('keyup', (e) => {
  if (!KEYS[e.key]) return;
  const [k, v] = KEYS[e.key];
  if (dir[k] === v) dir[k] = 0;
  applyDir();
});

// 다음 인형 충전까지 남은 시간 (시간이 되면 새 인형을 받아와 위에서 떨어뜨림)
let lastRefillTry = 0;
setInterval(() => {
  const el = $('#refill');
  const at = state.me?.nextRefillAt;
  if (!at) return void (el.hidden = true);
  const left = at - Date.now();
  if (left <= 0) {
    el.hidden = true;
    if (!game.busy && Date.now() - lastRefillTry > 10000) {
      lastRefillTry = Date.now();
      refresh().catch(() => {});
    }
    return;
  }
  const s = Math.ceil(left / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  el.textContent = `🧸 다음 인형 충전까지 ${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  el.hidden = false;
}, 1000);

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
