import {
  CURRENCIES, CATEGORIES, formatMoney, parseAmount, amountToInput, shareOf, allocate,
  computeBalances, suggestSettlements, guessCategory, decimalsOf,
} from './money.js';
import {h, icon, avatar, toast, sheet, confirmSheet, promptSheet, copyText} from './ui.js';

const app = document.getElementById('app');
const POLL_MS = 4000;

// ======================= Lưu trên máy =======================
const local = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* chế độ riêng tư */ }
  },
};

function recentTrips() { return local.get('dc.recent', []); }
function rememberTrip(trip) {
  const list = recentTrips().filter((t) => t.id !== trip.id);
  list.unshift({id: trip.id, name: trip.name, at: Date.now()});
  local.set('dc.recent', list.slice(0, 20));
}
function forgetTrip(id) { local.set('dc.recent', recentTrips().filter((t) => t.id !== id)); }
function myId(tripId) { return local.get('dc.me.' + tripId, null); }
function setMyId(tripId, id) { local.set('dc.me.' + tripId, id); }

// ======================= Gọi API =======================
class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body ? {'content-type': 'application/json'} : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('Không có kết nối mạng. Kiểm tra Wi-Fi/4G rồi thử lại.', 0, 'OFFLINE');
  }
  let data = null;
  try { data = await res.json(); } catch { /* không phải JSON */ }
  if (!res.ok) {
    const fallback = res.status === 404 && !data ? 'Máy chủ chưa có API. Kiểm tra lại bản deploy.' : `Lỗi máy chủ (${res.status}).`;
    throw new ApiError(data?.error || fallback, res.status, data?.code);
  }
  return data;
}

// ======================= Trạng thái =======================
const state = {
  tripId: null,
  trip: null,
  members: [],
  expenses: [],
  tab: 'expenses',
  query: '',
  sync: 'ok',
  busy: 0,
  pollTimer: null,
  loadError: null,
};

function applyState(data) {
  if (!data || data.unchanged) return false;
  state.trip = data.trip;
  state.members = data.members;
  state.expenses = data.expenses;
  rememberTrip(data.trip);
  document.title = `${data.trip.name} · Đi Chung`;
  return true;
}

const cur = () => state.trip?.currency || 'VND';
const money = (v, opts) => formatMoney(v, cur(), opts);
const memberName = (id) => state.members.find((m) => m.id === id)?.name || 'Người đã rời';
const memberById = (id) => state.members.find((m) => m.id === id) || {id, name: '?'};

function todayISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function inviteLink(id = state.tripId) {
  return `${location.origin}/#/t/${id}`;
}

function extractTripId(text) {
  const s = String(text || '').trim();
  const m = s.match(/#\/t\/([A-Za-z0-9_-]{16,40})/) || s.match(/^([A-Za-z0-9_-]{16,40})$/);
  return m ? m[1] : null;
}

// Thao tác ghi: hiện "Đang lưu…", báo lỗi thân thiện, cập nhật giao diện ngay.
async function mutate(method, path, body, {success} = {}) {
  state.busy++;
  setSync('saving');
  try {
    const data = await api(method, path, body);
    applyState(data);
    setSync('ok');
    render();
    if (success) toast(success);
    return data;
  } catch (err) {
    setSync(err.code === 'OFFLINE' ? 'offline' : 'ok');
    toast(err.message, {error: true});
    throw err;
  } finally {
    state.busy--;
  }
}

function setSync(s) {
  state.sync = s;
  const el = document.querySelector('.sync');
  if (!el) return;
  el.className = 'sync ' + s;
  el.textContent = {ok: 'Đã đồng bộ', saving: 'Đang lưu…', offline: 'Mất kết nối'}[s];
}

// ======================= Đồng bộ định kỳ =======================
async function poll() {
  if (!state.tripId || document.hidden || state.busy) return;
  try {
    const data = await api('GET', `/api/trips?id=${encodeURIComponent(state.tripId)}&v=${state.trip?.version ?? ''}`);
    if (state.sync === 'offline') setSync('ok');
    if (applyState(data)) render({keepScroll: true});
  } catch (err) {
    if (err.code === 'OFFLINE') setSync('offline');
  }
}

function startPolling() {
  stopPolling();
  state.pollTimer = setInterval(poll, POLL_MS);
}
function stopPolling() {
  clearInterval(state.pollTimer);
  state.pollTimer = null;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
window.addEventListener('online', poll);

// ======================= Điều hướng =======================
async function route() {
  const id = extractTripId(location.hash);
  closeMenus();
  if (!id) {
    state.tripId = null;
    state.trip = null;
    stopPolling();
    document.title = 'Đi Chung · Chia tiền chuyến đi';
    renderHome();
    return;
  }
  if (id !== state.tripId) {
    state.tripId = id;
    state.trip = null;
    state.loadError = null;
    state.tab = 'expenses';
    state.query = '';
    app.replaceChildren(h('div', {class: 'boot'}, h('span', {class: 'spinner', 'aria-hidden': 'true'}), 'Đang tải chuyến đi…'));
    try {
      applyState(await api('GET', `/api/trips?id=${encodeURIComponent(id)}`));
    } catch (err) {
      state.loadError = err;
    }
  }
  render();
  if (state.trip) startPolling();
}
window.addEventListener('hashchange', route);

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function render(opts = {}) {
  if (!state.tripId) return renderHome();
  // Không vẽ lại khi người dùng đang gõ trong ô tìm kiếm/ô nhập trên trang (tránh mất con trỏ).
  const active = document.activeElement;
  if (opts.keepScroll && active && app.contains(active) && active.matches('input, textarea, select')) return;
  const y = window.scrollY;
  renderTrip();
  if (opts.keepScroll) window.scrollTo(0, y);
}

// ======================= Trang chủ =======================
let health = null;

async function renderHome() {
  const recent = recentTrips();
  const banner = h('div');
  const page = h('main', {id: 'main', class: 'page home stack-lg'},
    h('header', {class: 'hero'},
      h('img', {class: 'logo', src: '/icon.svg', alt: ''}),
      h('h1', {text: 'Đi Chung'}),
      h('p', {class: 'muted', text: 'Ghi chi tiêu chung của nhóm, app tự tính ai cần trả ai bao nhiêu.'})),
    banner,
    recent.length ? recentCard(recent) : null,
    createTripCard(),
    joinCard(),
    howItWorks(),
  );
  app.replaceChildren(page);

  if (!health) {
    try { health = await api('GET', '/api/health'); } catch (err) { health = {ok: false, error: err.message, api: false}; }
  }
  if (!health.ok) banner.replaceWith(setupBanner(health));
}

function setupBanner(hp) {
  const noDb = hp.database === false;
  return h('div', {class: 'banner stack', role: 'alert'},
    h('strong', {text: noDb ? 'Chưa kết nối chỗ lưu dữ liệu' : 'Chưa kết nối được máy chủ'}),
    h('p', {text: noDb
      ? 'Trang đã chạy nhưng chưa lưu được chuyến đi. Trong Vercel: Storage → Create Database → Neon → Connect Project, rồi Redeploy bản Production.'
      : (hp.error || 'Hãy thử tải lại trang sau ít phút.')}));
}

function recentCard(recent) {
  return h('section', {class: 'card stack', 'aria-labelledby': 'recent-h'},
    h('div', {class: 'card-title'}, h('h2', {id: 'recent-h', text: 'Chuyến đi của bạn'}),
      h('span', {class: 'muted small', text: 'Lưu trên máy này'})),
    h('div', {class: 'stack'}, recent.map((t) =>
      h('a', {class: 'trip-link', href: `#/t/${t.id}`},
        avatar({id: t.id, name: t.name}),
        h('div', {class: 'grow'},
          h('div', {class: 'title', text: t.name}),
          h('div', {class: 'muted small', text: 'Mở lần cuối ' + relTime(t.at)})),
        icon('back', 'icon flip')))));
}

function relTime(ts) {
  const diff = Date.now() - ts;
  const min = Math.round(diff / 60000);
  if (min < 1) return 'vừa xong';
  if (min < 60) return `${min} phút trước`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} giờ trước`;
  const d = Math.round(hr / 24);
  if (d < 30) return `${d} ngày trước`;
  return new Date(ts).toLocaleDateString('vi-VN');
}

function createTripCard() {
  const names = [];
  const nameInput = h('input', {class: 'input', id: 'trip-name', maxlength: 60, placeholder: 'VD: Đà Lạt tháng 12', autocomplete: 'off', required: true});
  const currency = h('select', {class: 'input', id: 'trip-currency'},
    Object.entries(CURRENCIES).map(([code, c]) => h('option', {value: code, text: c.label})));
  const memberInput = h('input', {class: 'input', placeholder: 'Tên thành viên', maxlength: 60, autocomplete: 'off', enterkeyhint: 'enter', 'aria-label': 'Tên thành viên'});
  const chips = h('div', {class: 'chips', 'aria-live': 'polite'});
  const error = h('p', {class: 'error-text', role: 'alert'});
  const submit = h('button', {type: 'submit', class: 'btn primary block', text: 'Tạo chuyến đi'});

  const drawChips = () => chips.replaceChildren(...names.map((n, i) =>
    h('span', {class: 'chip removable'}, n,
      h('button', {type: 'button', class: 'x', 'aria-label': `Bỏ ${n}`, text: '×', onclick: () => { names.splice(i, 1); drawChips(); }}))));

  const addNames = () => {
    // Cho phép dán nhiều tên cách nhau bởi dấu phẩy hoặc xuống dòng.
    const parts = memberInput.value.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
    for (const p of parts) if (!names.some((n) => n.toLowerCase() === p.toLowerCase())) names.push(p.slice(0, 60));
    memberInput.value = '';
    drawChips();
    return parts.length > 0;
  };
  memberInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addNames(); }
  });
  memberInput.addEventListener('paste', () => setTimeout(() => { if (/[,;\n]/.test(memberInput.value)) addNames(); }));

  const form = h('form', {class: 'stack', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    addNames();
    error.textContent = '';
    if (!nameInput.value.trim()) { error.textContent = 'Hãy đặt tên cho chuyến đi.'; nameInput.focus(); return; }
    if (!names.length) { error.textContent = 'Thêm ít nhất một thành viên (có thể thêm sau).'; memberInput.focus(); return; }
    submit.disabled = true;
    submit.textContent = 'Đang tạo…';
    try {
      const data = await api('POST', '/api/trips', {name: nameInput.value, currency: currency.value, members: names});
      applyState(data);
      state.tripId = data.trip.id;
      state.tab = 'expenses';
      state.query = '';
      state.loadError = null;
      if (data.members[0]) setMyId(data.trip.id, data.members[0].id);
      location.hash = `#/t/${data.trip.id}`;
      setTimeout(() => openShare(true), 300);
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
      submit.textContent = 'Tạo chuyến đi';
    }
  }},
    h('label', {class: 'field', for: 'trip-name'}, 'Tên chuyến đi'), nameInput,
    h('label', {class: 'field', for: 'trip-currency'}, 'Loại tiền'), currency,
    h('div', {class: 'field'}, h('span', {text: 'Thành viên'}),
      h('span', {class: 'field-hint', text: 'Thêm bạn trước, rồi tới các bạn đi cùng. Có thể dán nhiều tên cách nhau bởi dấu phẩy.'})),
    h('div', {class: 'inline-form'}, memberInput, h('button', {type: 'button', class: 'btn', onclick: () => { addNames(); memberInput.focus(); }}, icon('plus'), 'Thêm')),
    chips, error, submit);

  return h('section', {class: 'card', 'aria-labelledby': 'create-h'},
    h('div', {class: 'card-title'}, h('h2', {id: 'create-h', text: 'Tạo chuyến mới'})), form);
}

function joinCard() {
  const input = h('input', {class: 'input', placeholder: 'Dán link mời vào đây', autocomplete: 'off', 'aria-label': 'Link mời'});
  const error = h('p', {class: 'error-text', role: 'alert'});
  return h('section', {class: 'card flat stack', 'aria-labelledby': 'join-h'},
    h('h2', {id: 'join-h', text: 'Được bạn bè mời?'}),
    h('form', {class: 'inline-form', onsubmit: (e) => {
      e.preventDefault();
      const id = extractTripId(input.value);
      if (!id) { error.textContent = 'Link mời không đúng. Link có dạng …/#/t/xxxx'; return; }
      go(`#/t/${id}`);
    }}, input, h('button', {type: 'submit', class: 'btn', text: 'Mở'})),
    error);
}

function howItWorks() {
  return h('section', {class: 'card flat stack', 'aria-labelledby': 'how-h'},
    h('h2', {id: 'how-h', text: 'Dùng thế nào?'}),
    h('ol', {class: 'steps muted'},
      h('li', {text: 'Tạo chuyến và thêm tên mọi người.'}),
      h('li', {text: 'Gửi link mời vào nhóm chat. Ai có link đều xem và ghi được.'}),
      h('li', {text: 'Ai trả tiền thì ghi lại — gõ nhanh kiểu 150k, 1tr2, 50k+30k.'}),
      h('li', {text: 'Cuối chuyến, mở tab Cân bằng để biết ai chuyển cho ai.'})));
}

// ======================= Trang chuyến đi =======================
function renderTrip() {
  if (state.loadError) return renderTripError(state.loadError);
  if (!state.trip) return;
  const me = myId(state.tripId);
  const meValid = state.members.some((m) => m.id === me) ? me : null;

  const main = h('main', {id: 'main', class: 'page stack-lg'});
  if (state.tab === 'expenses') main.append(...expensesTab(meValid));
  if (state.tab === 'balances') main.append(...balancesTab(meValid));
  if (state.tab === 'members') main.append(...membersTab(meValid));

  app.replaceChildren(topbar(), main, tabbar(),
    state.tab !== 'members'
      ? h('button', {type: 'button', class: 'btn primary fab', onclick: () => openExpenseEditor()}, icon('plus'), 'Thêm khoản chi')
      : null);
}

function renderTripError(err) {
  stopPolling();
  const notFound = err.status === 404;
  app.replaceChildren(h('main', {id: 'main', class: 'page home stack-lg'},
    h('div', {class: 'empty card'},
      h('div', {class: 'big', text: notFound ? '🧭' : '📡'}),
      h('h1', {text: notFound ? 'Không tìm thấy chuyến đi' : 'Không tải được chuyến đi'}),
      h('p', {class: 'muted', text: err.message}),
      h('div', {class: 'row wrap'},
        notFound ? null : h('button', {type: 'button', class: 'btn primary', text: 'Thử lại', onclick: () => { state.tripId = null; route(); }}),
        h('button', {type: 'button', class: 'btn', text: 'Về trang chủ', onclick: () => {
          if (notFound) forgetTrip(state.tripId);
          go('#/');
        }})))));
}

function topbar() {
  const menuBtn = h('button', {type: 'button', class: 'btn ghost icon-btn', 'aria-label': 'Tuỳ chọn khác', 'aria-haspopup': 'menu', 'aria-expanded': 'false'}, icon('more'));
  const menu = h('div', {class: 'menu'}, menuBtn);
  menuBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(menu, menuBtn); });

  return h('header', {class: 'topbar'}, h('div', {class: 'topbar-inner'},
    h('a', {class: 'btn ghost icon-btn', href: '#/', 'aria-label': 'Về trang chủ'}, icon('back')),
    h('button', {type: 'button', class: 'title-btn', title: 'Đổi tên chuyến', onclick: renameTrip},
      h('h1', {text: state.trip.name}),
      h('span', {class: 'sync ' + state.sync, text: {ok: 'Đã đồng bộ', saving: 'Đang lưu…', offline: 'Mất kết nối'}[state.sync]})),
    h('button', {type: 'button', class: 'btn ghost icon-btn', 'aria-label': 'Mời bạn bè', onclick: () => openShare()}, icon('share')),
    menu));
}

function closeMenus() {
  document.querySelectorAll('.menu-list').forEach((m) => m.remove());
  document.querySelectorAll('[aria-haspopup="menu"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}
document.addEventListener('click', closeMenus);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

function toggleMenu(menu, btn) {
  const open = menu.querySelector('.menu-list');
  closeMenus();
  if (open) return;
  const item = (ic, label, fn) => h('button', {type: 'button', role: 'menuitem', onclick: () => { closeMenus(); fn(); }}, icon(ic), label);
  const list = h('div', {class: 'menu-list', role: 'menu'},
    item('share', 'Mời bạn bè', () => openShare()),
    item('pencil', 'Đổi tên chuyến đi', renameTrip),
    state.expenses.length ? null : item('swap', 'Đổi loại tiền', changeCurrency),
    item('copy', 'Sao chép tóm tắt', copySummary),
    item('download', 'Tải bảng chi tiêu (CSV)', exportCsv),
    item('x', 'Bỏ khỏi danh sách trên máy này', async () => {
      if (await confirmSheet({title: 'Bỏ chuyến khỏi máy này?', message: 'Dữ liệu chuyến đi vẫn còn. Bạn có thể mở lại bằng link mời.', ok: 'Bỏ khỏi danh sách'})) {
        forgetTrip(state.tripId);
        go('#/');
      }
    }));
  menu.append(list);
  btn.setAttribute('aria-expanded', 'true');
  list.querySelector('button')?.focus();
}

function tabbar() {
  const tab = (id, ic, label) => h('button', {
    type: 'button', class: 'tab', 'aria-current': state.tab === id ? 'page' : null,
    onclick: () => { state.tab = id; render(); window.scrollTo(0, 0); },
  }, icon(ic), label);
  return h('nav', {class: 'tabbar', 'aria-label': 'Mục chính'}, h('div', {class: 'tabbar-inner'},
    tab('expenses', 'receipt', 'Khoản chi'),
    tab('balances', 'scale', 'Cân bằng'),
    tab('members', 'users', 'Thành viên')));
}

// ---------- Tab Khoản chi ----------
function totals() {
  const spending = state.expenses.filter((e) => e.kind !== 'transfer');
  return {total: spending.reduce((s, e) => s + e.amount, 0), count: spending.length};
}

function summaryCards(me) {
  const {total, count} = totals();
  const balances = computeBalances(state.members, state.expenses);
  const mine = balances.find((b) => b.id === me);
  const cards = [
    h('div', {class: 'stat'}, h('div', {class: 'label', text: 'Tổng chi tiêu'}), h('div', {class: 'value num', text: money(total)}),
      h('div', {class: 'muted small', text: `${count} khoản · ${state.members.length} người`})),
  ];
  if (mine) {
    const b = mine.balance;
    cards.push(h('div', {class: 'stat ' + (b > 0 ? 'you-pos' : b < 0 ? 'you-neg' : '')},
      h('div', {class: 'label', text: b > 0 ? 'Bạn được nhận lại' : b < 0 ? 'Bạn cần trả thêm' : 'Bạn đã cân bằng'}),
      h('div', {class: 'value num ' + (b > 0 ? 'pos' : b < 0 ? 'neg' : ''), text: b ? money(Math.abs(b)) : '✓'}),
      h('div', {class: 'action'}, h('button', {type: 'button', class: 'link small', text: 'Xem chi tiết', onclick: () => { state.tab = 'balances'; render(); }}))));
    cards.push(h('div', {class: 'stat'}, h('div', {class: 'label', text: 'Phần chi của bạn'}), h('div', {class: 'value num', text: money(mine.owed)}),
      h('div', {class: 'muted small', text: `Bạn đã trả ${money(mine.paid)}`})));
  } else {
    cards.push(h('div', {class: 'stat'}, h('div', {class: 'label', text: 'Trung bình mỗi người'}),
      h('div', {class: 'value num', text: money(state.members.length ? Math.round(total / state.members.length) : 0)})));
  }
  return h('section', {class: 'summary', 'aria-label': 'Tổng quan'}, cards);
}

function whoAmICard() {
  return h('section', {class: 'banner info stack', 'aria-labelledby': 'who-h'},
    h('div', {}, h('strong', {id: 'who-h', text: 'Bạn là ai trong nhóm?'}),
      h('p', {class: 'small muted', text: 'Chọn tên của bạn để xem nhanh bạn đang nợ hay được nhận lại bao nhiêu. Chỉ lưu trên máy này.'})),
    h('div', {class: 'chips'}, state.members.map((m) =>
      h('button', {type: 'button', class: 'chip', onclick: () => { setMyId(state.tripId, m.id); render(); toast(`Chào ${m.name}!`); }}, avatar(m, true), m.name))),
  );
}

function expensesTab(me) {
  const out = [];
  if (!me && state.members.length > 1) out.push(whoAmICard());
  out.push(summaryCards(me));

  if (!state.expenses.length) {
    out.push(h('div', {class: 'card empty'},
      h('div', {class: 'big', text: '🧾'}),
      h('h2', {text: 'Chưa có khoản chi nào'}),
      h('p', {text: 'Ai trả tiền ăn, xe, phòng… thì bấm “Thêm khoản chi”. Chỉ mất vài giây.'}),
      h('button', {type: 'button', class: 'btn primary', onclick: () => openExpenseEditor()}, icon('plus'), 'Thêm khoản chi đầu tiên'),
      state.members.length < 2 ? h('button', {type: 'button', class: 'link', text: 'Hoặc mời bạn bè trước', onclick: () => openShare()}) : null));
    return out;
  }

  const search = h('input', {class: 'input', type: 'search', placeholder: 'Tìm theo nội dung hoặc người trả', value: state.query, 'aria-label': 'Tìm khoản chi'});
  const listHost = h('div', {class: 'stack'});
  search.addEventListener('input', () => { state.query = search.value; drawList(listHost, me); });
  if (state.expenses.length > 4) out.push(h('div', {class: 'search'}, icon('search'), search));
  drawList(listHost, me);
  out.push(listHost);
  return out;
}

function drawList(host, me) {
  const q = state.query.trim().toLowerCase();
  const items = state.expenses.filter((e) => !q
    || e.description.toLowerCase().includes(q)
    || memberName(e.payer_id).toLowerCase().includes(q)
    || CATEGORIES[e.category]?.label.toLowerCase().includes(q));
  if (!items.length) {
    host.replaceChildren(h('p', {class: 'muted empty', text: 'Không có khoản nào khớp tìm kiếm.'}));
    return;
  }
  const groups = new Map();
  for (const e of items) {
    if (!groups.has(e.spent_on)) groups.set(e.spent_on, []);
    groups.get(e.spent_on).push(e);
  }
  host.replaceChildren(...[...groups].map(([day, list]) => h('section', {},
    h('h3', {class: 'day-head'}, h('span', {text: formatDay(day)}),
      h('span', {class: 'num', text: money(list.filter((e) => e.kind !== 'transfer').reduce((s, e) => s + e.amount, 0))})),
    h('div', {class: 'list'}, list.map((e) => expenseItem(e, me))))));
}

function formatDay(iso) {
  const d = new Date(iso + 'T00:00:00');
  const today = todayISO();
  const y = new Date(Date.now() - 86400000);
  const yISO = new Date(y.getTime() - y.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const label = d.toLocaleDateString('vi-VN', {weekday: 'long', day: 'numeric', month: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'});
  if (iso === today) return 'Hôm nay · ' + label;
  if (iso === yISO) return 'Hôm qua · ' + label;
  return label;
}

function expenseItem(e, me) {
  const cat = CATEGORIES[e.category] || CATEGORIES.other;
  const shares = shareOf(e);
  let title;
  let sub;
  if (e.kind === 'transfer') {
    const to = e.splits[0]?.m;
    title = e.description || `${memberName(e.payer_id)} chuyển cho ${memberName(to)}`;
    sub = `${memberName(e.payer_id)} → ${memberName(to)}`;
  } else {
    title = e.description || cat.label;
    const n = shares.size;
    sub = `${memberName(e.payer_id)} trả · ${n === state.members.length && n > 1 ? 'chia cả nhóm' : `chia ${n} người`}`;
  }
  let mine = null;
  if (me) {
    const myShare = shares.get(me) || 0;
    if (e.payer_id === me && e.amount - myShare > 0) mine = h('div', {class: 'sub pos', text: `bạn cho ứng ${money(e.amount - myShare)}`});
    else if (e.payer_id !== me && myShare > 0) mine = h('div', {class: 'sub neg', text: e.kind === 'transfer' ? `bạn nhận ${money(myShare)}` : `phần bạn ${money(myShare)}`});
    else mine = h('div', {class: 'sub', text: 'không liên quan'});
  }
  return h('button', {type: 'button', class: 'item', onclick: () => openExpenseEditor(e), 'aria-label': `${title}, ${money(e.amount)}. Bấm để sửa.`},
    h('span', {class: 'cat', 'aria-hidden': 'true', text: cat.icon}),
    h('div', {class: 'grow'}, h('div', {class: 'title', text: title}), h('div', {class: 'sub', text: sub})),
    h('div', {class: 'right'}, h('div', {class: 'num title', text: money(e.amount)}), mine));
}

// ---------- Tab Cân bằng ----------
function balancesTab(me) {
  const balances = computeBalances(state.members, state.expenses);
  const max = Math.max(1, ...balances.map((b) => Math.abs(b.balance)));
  const plan = suggestSettlements(balances);

  const balRows = balances.map((b) => {
    const bar = h('span', {class: b.balance >= 0 ? 'pos' : 'neg'});
    bar.style.width = `${(Math.abs(b.balance) / max) * 50}%`;
    return h('div', {class: 'bal-row'},
      avatar(b),
      h('div', {class: 'grow'},
        h('div', {}, h('strong', {text: b.name}), b.id === me ? h('span', {class: 'me-tag', text: 'Bạn'}) : null),
        h('div', {class: 'muted small', text: `Đã trả ${money(b.paid)} · Phần chi ${money(b.owed)}`}),
        h('div', {class: 'bar', 'aria-hidden': 'true'}, bar)),
      h('div', {class: 'num ' + (b.balance > 0 ? 'pos' : b.balance < 0 ? 'neg' : 'muted')},
        h('strong', {text: b.balance ? money(b.balance, {signed: true}) : '0'})));
  });

  const settleCard = h('section', {class: 'card', 'aria-labelledby': 'settle-h'},
    h('div', {class: 'card-title'}, h('h2', {id: 'settle-h', text: 'Cách thanh toán gọn nhất'}),
      plan.length ? h('button', {type: 'button', class: 'btn sm', onclick: copySummary}, icon('copy'), 'Sao chép') : null),
    plan.length
      ? h('div', {}, plan.map((p) => h('div', {class: 'settle'},
        h('div', {},
          h('div', {class: 'who'},
            h('strong', {text: memberName(p.from)}), p.from === me ? h('span', {class: 'me-tag', text: 'Bạn'}) : null,
            h('span', {class: 'arrow', text: 'chuyển cho'}),
            h('strong', {text: memberName(p.to)}), p.to === me ? h('span', {class: 'me-tag', text: 'Bạn'}) : null),
          h('div', {class: 'num neg', text: money(p.amount)})),
        h('button', {type: 'button', class: 'btn sm', onclick: () => markPaid(p)}, icon('check'), 'Đã trả'))))
      : h('div', {class: 'empty'}, h('div', {class: 'big', text: '🎉'}),
        h('p', {text: state.expenses.length ? 'Mọi người đã cân bằng, không ai nợ ai.' : 'Thêm khoản chi để xem ai cần trả ai.'})));

  return [
    settleCard,
    h('section', {class: 'card', 'aria-labelledby': 'bal-h'},
      h('div', {class: 'card-title'}, h('h2', {id: 'bal-h', text: 'Số dư từng người'})),
      h('p', {class: 'muted small', text: 'Số dương: được nhận lại. Số âm: cần trả thêm.'}),
      h('div', {}, balRows)),
    h('button', {type: 'button', class: 'btn block', onclick: () => openExpenseEditor(null, {kind: 'transfer'})}, icon('swap'), 'Ghi nhận một lần chuyển tiền'),
  ];
}

async function markPaid(p) {
  const ok = await confirmSheet({
    title: 'Ghi nhận đã chuyển tiền?',
    message: `${memberName(p.from)} đã chuyển ${money(p.amount)} cho ${memberName(p.to)}. App sẽ thêm một khoản “chuyển tiền” để cân bằng sổ.`,
    ok: 'Ghi nhận',
  });
  if (!ok) return;
  await mutate('POST', `/api/expenses?trip=${state.tripId}`, {
    kind: 'transfer', amount: p.amount, payer_id: p.from, split_mode: 'equal', splits: [{m: p.to, v: 1}],
    description: '', spent_on: todayISO(),
  }, {success: 'Đã ghi nhận chuyển tiền'}).catch(() => {});
}

function summaryText() {
  const balances = computeBalances(state.members, state.expenses);
  const plan = suggestSettlements(balances);
  const {total} = totals();
  const lines = [`💰 ${state.trip.name}`, `Tổng chi: ${money(total)}`, ''];
  if (plan.length) {
    lines.push('Cần chuyển:');
    for (const p of plan) lines.push(`• ${memberName(p.from)} → ${memberName(p.to)}: ${money(p.amount)}`);
  } else {
    lines.push('Mọi người đã cân bằng 🎉');
  }
  lines.push('', `Xem chi tiết: ${inviteLink()}`);
  return lines.join('\n');
}

async function copySummary() {
  toast(await copyText(summaryText()) ? 'Đã sao chép tóm tắt, dán vào nhóm chat nhé!' : 'Không sao chép được.', {});
}

// ---------- Tab Thành viên ----------
function membersTab(me) {
  const balances = new Map(computeBalances(state.members, state.expenses).map((b) => [b.id, b]));
  const input = h('input', {class: 'input', placeholder: 'Tên thành viên mới', maxlength: 60, autocomplete: 'off', 'aria-label': 'Tên thành viên mới'});
  const addForm = h('form', {class: 'inline-form', onsubmit: async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    try {
      await mutate('POST', `/api/members?trip=${state.tripId}`, {name}, {success: `Đã thêm ${name}`});
      document.querySelector('input[aria-label="Tên thành viên mới"]')?.focus();
    } catch { /* đã báo lỗi */ }
  }}, input, h('button', {type: 'submit', class: 'btn primary'}, icon('plus'), 'Thêm'));

  const rows = state.members.map((m) => {
    const b = balances.get(m.id);
    const isMe = m.id === me;
    return h('div', {class: 'item'},
      avatar(m),
      h('div', {class: 'grow'},
        h('div', {class: 'title'}, m.name, isMe ? h('span', {class: 'me-tag', text: 'Bạn'}) : null),
        h('div', {class: 'sub', text: `Đã trả ${money(b.paid)} · Phần chi ${money(b.owed)}`})),
      isMe ? null : h('button', {type: 'button', class: 'btn sm ghost', text: 'Đây là tôi', onclick: () => { setMyId(state.tripId, m.id); render(); }}),
      h('button', {type: 'button', class: 'btn ghost icon-btn', 'aria-label': `Đổi tên ${m.name}`, onclick: () => renameMember(m)}, icon('pencil')),
      h('button', {type: 'button', class: 'btn ghost icon-btn danger', 'aria-label': `Xoá ${m.name}`, onclick: () => removeMember(m)}, icon('trash')));
  });

  return [
    h('section', {class: 'card stack', 'aria-labelledby': 'mem-h'},
      h('div', {class: 'card-title'}, h('h2', {id: 'mem-h', text: `Thành viên (${state.members.length})`})),
      addForm,
      h('div', {class: 'list'}, rows)),
    shareCard(),
  ];
}

async function renameMember(m) {
  const name = await promptSheet({title: 'Đổi tên thành viên', label: 'Tên mới', value: m.name});
  if (!name || name === m.name) return;
  await mutate('PATCH', `/api/members?trip=${state.tripId}&id=${m.id}`, {name}, {success: 'Đã đổi tên'}).catch(() => {});
}

async function removeMember(m) {
  const ok = await confirmSheet({title: `Xoá ${m.name}?`, message: 'Chỉ xoá được thành viên chưa có trong khoản chi nào.', ok: 'Xoá', danger: true});
  if (!ok) return;
  await mutate('DELETE', `/api/members?trip=${state.tripId}&id=${m.id}`, null, {success: `Đã xoá ${m.name}`}).catch(() => {});
}

function shareCard() {
  const link = inviteLink();
  return h('section', {class: 'card stack', 'aria-labelledby': 'share-h'},
    h('h2', {id: 'share-h', text: 'Mời cả nhóm'}),
    h('p', {class: 'muted small', text: 'Ai có link này đều xem và ghi được chi tiêu. Chỉ gửi trong nhóm của bạn.'}),
    shareControls(link));
}

function shareControls(link) {
  const field = h('input', {class: 'input', value: link, readonly: true, 'aria-label': 'Link mời', onfocus: (e) => e.target.select()});
  const copyBtn = h('button', {type: 'button', class: 'btn primary', onclick: async () => {
    const ok = await copyText(link);
    toast(ok ? 'Đã sao chép link mời' : 'Không sao chép được, hãy giữ và chọn “Sao chép”.', {error: !ok});
  }}, icon('copy'), 'Sao chép link mời');
  const shareBtn = navigator.share
    ? h('button', {type: 'button', class: 'btn', onclick: () => navigator.share({title: state.trip.name, text: `Cùng ghi chi tiêu chuyến “${state.trip.name}” nhé:`, url: link}).catch(() => {})}, icon('share'), 'Gửi…')
    : null;
  return h('div', {class: 'stack'}, h('div', {class: 'share-link'}, field), h('div', {class: 'row wrap'}, copyBtn, shareBtn));
}

function openShare(justCreated = false) {
  if (!state.trip) return;
  sheet({
    title: justCreated ? 'Đã tạo chuyến đi 🎉' : 'Mời bạn bè',
    body: h('div', {class: 'stack'},
      h('p', {text: justCreated
        ? 'Gửi link này vào nhóm chat để mọi người cùng ghi chi tiêu. Bạn có thể mở lại bằng nút chia sẻ ở góc trên.'
        : 'Gửi link này cho người đi cùng. Ai có link đều xem và ghi được chi tiêu.'}),
      shareControls(inviteLink())),
  });
}

// ---------- Tuỳ chọn chuyến đi ----------
async function renameTrip() {
  const name = await promptSheet({title: 'Đổi tên chuyến đi', label: 'Tên chuyến đi', value: state.trip.name});
  if (!name || name === state.trip.name) return;
  await mutate('PATCH', `/api/trips?id=${state.tripId}`, {name}, {success: 'Đã đổi tên chuyến đi'}).catch(() => {});
}

function changeCurrency() {
  const select = h('select', {class: 'input'}, Object.entries(CURRENCIES).map(([code, c]) =>
    h('option', {value: code, text: c.label, selected: code === cur() ? true : null})));
  const s = sheet({
    title: 'Đổi loại tiền',
    body: h('label', {class: 'field'}, 'Loại tiền', select, h('span', {class: 'field-hint', text: 'Chỉ đổi được khi chưa có khoản chi.'})),
    foot: [h('button', {type: 'button', class: 'btn', text: 'Huỷ', onclick: () => s.close()}),
      h('button', {type: 'button', class: 'btn primary', text: 'Lưu', onclick: async () => {
        s.close();
        await mutate('PATCH', `/api/trips?id=${state.tripId}`, {currency: select.value}, {success: 'Đã đổi loại tiền'}).catch(() => {});
      }})],
  });
}

function exportCsv() {
  const dec = decimalsOf(cur());
  const fmt = (v) => (v / 10 ** dec).toFixed(dec);
  const header = ['Ngày', 'Loại', 'Nhóm', 'Nội dung', 'Số tiền', 'Người trả', ...state.members.map((m) => `Phần của ${m.name}`)];
  const rows = [...state.expenses].reverse().map((e) => {
    const shares = shareOf(e);
    return [e.spent_on, e.kind === 'transfer' ? 'Chuyển tiền' : 'Chi tiêu', CATEGORIES[e.category]?.label || '', e.description,
      fmt(e.amount), memberName(e.payer_id), ...state.members.map((m) => fmt(shares.get(m.id) || 0))];
  });
  const balances = computeBalances(state.members, state.expenses);
  rows.push([], ['', '', '', 'Số dư cuối (+ được nhận, − cần trả)', '', '', ...balances.map((b) => fmt(b.balance))]);
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n;]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s;
  };
  const csv = '﻿' + [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
  const a = h('a', {href: url, download: `${state.trip.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'di-chung'}.csv`});
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Đã tải bảng chi tiêu (mở được bằng Excel/Google Sheets)');
}

// ======================= Thêm / sửa khoản chi =======================
function openExpenseEditor(existing = null, preset = {}) {
  if (!state.members.length) { toast('Hãy thêm thành viên trước.', {error: true}); return; }
  const me = myId(state.tripId);
  const memberIds = state.members.map((m) => m.id);
  const lastPayer = local.get('dc.lastPayer.' + state.tripId, null);
  const defaultPayer = [me, lastPayer, memberIds[0]].find((id) => memberIds.includes(id));

  const f = {
    kind: existing?.kind || preset.kind || 'expense',
    amount: existing ? existing.amount : null,
    description: existing?.description || '',
    category: existing?.category && existing.category !== 'transfer' ? existing.category : null,
    categoryTouched: Boolean(existing && existing.category !== 'other'),
    payer: existing?.payer_id && memberIds.includes(existing.payer_id) ? existing.payer_id : defaultPayer,
    date: existing?.spent_on || todayISO(),
    mode: existing?.kind === 'expense' ? existing.split_mode : 'equal',
    included: new Set(memberIds),
    values: new Map(), // giá trị đang gõ cho chế độ "theo phần" / "số tiền cụ thể"
    to: null,
  };
  if (existing?.kind === 'expense') {
    f.included = new Set(existing.splits.filter((s) => s.v > 0).map((s) => s.m));
    for (const s of existing.splits) {
      f.values.set(s.m, existing.split_mode === 'exact' ? amountToInput(s.v, cur()) : String(s.v));
    }
  }
  if (existing?.kind === 'transfer') f.to = existing.splits[0]?.m;
  if (f.kind === 'transfer' && !f.to) f.to = memberIds.find((id) => id !== f.payer) || null;

  // ----- Các ô nhập -----
  const amountInput = h('input', {
    class: 'input amount num', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'next',
    placeholder: decimalsOf(cur()) ? '0,00' : 'VD: 150k', 'aria-describedby': 'amount-preview',
    value: f.amount ? amountToInput(f.amount, cur()) : '',
  });
  const amountPreview = h('div', {class: 'amount-preview', id: 'amount-preview'});
  const descInput = h('input', {class: 'input', maxlength: 120, autocomplete: 'off', enterkeyhint: 'done', value: f.description, placeholder: 'VD: Lẩu gà lá é, taxi ra sân bay…'});
  const dateInput = h('input', {class: 'input', type: 'date', value: f.date, max: '2100-12-31'});
  const errorBox = h('p', {class: 'error-text', role: 'alert'});

  const kindSeg = h('div', {class: 'segmented', role: 'group', 'aria-label': 'Loại'});
  const catChips = h('div', {class: 'chips', role: 'radiogroup', 'aria-label': 'Nhóm chi tiêu'});
  const payerChips = h('div', {class: 'chips', role: 'radiogroup'});
  const toChips = h('div', {class: 'chips', role: 'radiogroup', 'aria-label': 'Người nhận'});
  const modeSeg = h('div', {class: 'segmented', role: 'group', 'aria-label': 'Cách chia'});
  const splitRows = h('div', {});
  const splitStatus = h('div', {class: 'split-status'});

  const payerLabel = h('span', {});
  const sectionCategory = h('div', {class: 'field'}, h('span', {text: 'Nhóm'}), catChips);
  const sectionTo = h('div', {class: 'field'}, h('span', {text: 'Người nhận'}), toChips);
  const sectionSplit = h('div', {class: 'field'},
    h('div', {class: 'row between'}, h('span', {text: 'Chia cho'}),
      h('div', {class: 'row'},
        h('button', {type: 'button', class: 'link small', text: 'Cả nhóm', onclick: () => { f.included = new Set(memberIds); drawSplit(); }}),
        h('button', {type: 'button', class: 'link small', text: 'Bỏ chọn', onclick: () => { f.included.clear(); drawSplit(); }}))),
    modeSeg, splitRows, splitStatus);

  const amountValue = () => parseAmount(amountInput.value, cur());

  function drawAmount() {
    const raw = amountInput.value.trim();
    const v = amountValue();
    amountInput.classList.toggle('invalid', Boolean(raw) && v == null);
    if (!raw) amountPreview.textContent = decimalsOf(cur()) ? 'Nhập số tiền' : 'Gõ nhanh: 150k · 1tr2 · 2,5tr · 50k+30k';
    else if (v == null) amountPreview.textContent = 'Chưa hiểu số tiền này. Thử 150000 hoặc 150k.';
    else amountPreview.textContent = '= ' + money(v);
  }

  function chipRadio(host, value, options, onPick) {
    host.replaceChildren(...options.map((o) => h('button', {
      type: 'button', class: 'chip', role: 'radio', 'aria-checked': String(value === o.id),
      onclick: () => onPick(o.id),
    }, o.avatar ? avatar(o.avatar, true) : (o.icon ? h('span', {'aria-hidden': 'true', text: o.icon}) : null), o.label)));
  }

  function drawKind() {
    kindSeg.replaceChildren(
      h('button', {type: 'button', 'aria-pressed': String(f.kind === 'expense'), text: '🧾 Khoản chi', onclick: () => { f.kind = 'expense'; drawAll(); }}),
      h('button', {type: 'button', 'aria-pressed': String(f.kind === 'transfer'), text: '💸 Chuyển tiền', onclick: () => {
        f.kind = 'transfer';
        if (!f.to || f.to === f.payer) f.to = memberIds.find((id) => id !== f.payer) || null;
        drawAll();
      }}));
  }

  function drawCategory() {
    const opts = Object.entries(CATEGORIES).filter(([k]) => k !== 'transfer').map(([id, c]) => ({id, label: c.label, icon: c.icon}));
    chipRadio(catChips, f.category || 'other', opts, (id) => { f.category = id; f.categoryTouched = true; drawCategory(); });
  }

  function drawPeople() {
    payerLabel.textContent = f.kind === 'transfer' ? 'Người chuyển' : 'Ai trả tiền?';
    const opts = state.members.map((m) => ({id: m.id, label: m.id === me ? `${m.name} (bạn)` : m.name, avatar: m}));
    chipRadio(payerChips, f.payer, opts, (id) => {
      f.payer = id;
      if (f.kind === 'transfer' && f.to === id) f.to = memberIds.find((x) => x !== id) || null;
      drawPeople();
    });
    payerChips.setAttribute('aria-label', payerLabel.textContent);
    chipRadio(toChips, f.to, opts.filter((o) => o.id !== f.payer), (id) => { f.to = id; drawPeople(); });
  }

  function drawMode() {
    const b = (id, label) => h('button', {type: 'button', 'aria-pressed': String(f.mode === id), text: label, onclick: () => {
      if (f.mode === id) return;
      f.mode = id;
      f.values.clear();
      if (id === 'exact') prefillExact();
      drawMode();
      drawSplit();
    }});
    modeSeg.replaceChildren(b('equal', 'Chia đều'), b('shares', 'Theo phần'), b('exact', 'Theo số tiền'));
  }

  function prefillExact() {
    // Gợi ý sẵn số tiền chia đều để người dùng chỉ cần chỉnh.
    const amount = amountValue();
    if (!amount || !f.included.size) return;
    const shares = allocate(amount, [...f.included].map((m) => ({m, w: 1})));
    for (const [m, v] of shares) f.values.set(m, amountToInput(v, cur()));
  }

  // Phần của từng người theo ô nhập hiện tại
  function currentSplits() {
    return state.members.map((m) => {
      const on = f.included.has(m.id);
      if (f.mode === 'equal') return {m: m.id, v: on ? 1 : 0};
      const raw = (f.values.get(m.id) ?? '').trim();
      if (f.mode === 'shares') {
        const n = raw === '' ? (on ? 1 : 0) : Number(raw.replace(',', '.'));
        return {m: m.id, v: on && Number.isInteger(n) && n >= 0 ? n : (on ? NaN : 0)};
      }
      const v = raw === '' ? 0 : parseAmount(raw, cur());
      return {m: m.id, v: on ? (v == null ? NaN : v) : 0};
    });
  }

  const portionEls = new Map();

  function drawSplit() {
    portionEls.clear();
    splitRows.replaceChildren(...state.members.map((m) => {
      const cb = h('input', {type: 'checkbox', checked: f.included.has(m.id), onchange: (e) => {
        if (e.target.checked) f.included.add(m.id); else f.included.delete(m.id);
        if (f.mode !== 'equal' && valueInput) valueInput.disabled = !e.target.checked;
        updatePortions();
      }});
      let valueInput = null;
      if (f.mode !== 'equal') {
        valueInput = h('input', {
          class: 'input small-num num', inputmode: f.mode === 'shares' ? 'numeric' : 'decimal', autocomplete: 'off',
          'aria-label': `${f.mode === 'shares' ? 'Số phần' : 'Số tiền'} của ${m.name}`,
          value: f.values.get(m.id) ?? (f.mode === 'shares' ? '1' : ''),
          placeholder: f.mode === 'shares' ? '1' : '0', disabled: !f.included.has(m.id),
          oninput: (e) => { f.values.set(m.id, e.target.value); updatePortions(); },
        });
      }
      const portion = h('span', {class: 'portion num'});
      portionEls.set(m.id, portion);
      return h('div', {class: 'split-row'},
        h('label', {}, cb, avatar(m, true), h('span', {class: 'grow', text: m.id === me ? `${m.name} (bạn)` : m.name})),
        valueInput, f.mode === 'exact' ? null : portion);
    }));
    updatePortions();
  }

  function updatePortions() {
    const amount = amountValue();
    const splits = currentSplits();
    const included = splits.filter((s) => s.v > 0 || Number.isNaN(s.v));
    splitStatus.className = 'split-status';
    if (f.mode === 'exact') {
      const sum = splits.reduce((s, x) => s + (Number.isNaN(x.v) ? 0 : x.v), 0);
      if (splits.some((s) => Number.isNaN(s.v))) { splitStatus.textContent = 'Có ô số tiền chưa đúng.'; splitStatus.classList.add('neg'); return; }
      if (!amount) { splitStatus.textContent = `Đã chia ${money(sum)}`; return; }
      const diff = amount - sum;
      if (diff === 0) { splitStatus.textContent = '✓ Khớp với tổng số tiền'; splitStatus.classList.add('pos'); }
      else if (diff > 0) { splitStatus.textContent = `Còn ${money(diff)} chưa chia`; splitStatus.classList.add('neg'); }
      else { splitStatus.textContent = `Đang chia dư ${money(-diff)}`; splitStatus.classList.add('neg'); }
      return;
    }
    if (splits.some((s) => Number.isNaN(s.v))) { splitStatus.textContent = 'Số phần phải là số nguyên.'; splitStatus.classList.add('neg'); return; }
    const shares = amount ? shareOf({amount, split_mode: f.mode, splits}) : new Map();
    for (const [m, el] of portionEls) el.textContent = amount && shares.get(m) ? money(shares.get(m)) : '—';
    if (!included.length) { splitStatus.textContent = 'Chọn ít nhất một người.'; splitStatus.classList.add('neg'); }
    else if (f.mode === 'equal') splitStatus.textContent = `${included.length} người${amount ? ` · khoảng ${money(Math.round(amount / included.length))} mỗi người` : ''}`;
    else splitStatus.textContent = `Tổng ${included.reduce((s, x) => s + x.v, 0)} phần`;
  }

  function drawAll() {
    drawKind();
    drawAmount();
    drawPeople();
    const transfer = f.kind === 'transfer';
    sectionCategory.classList.toggle('hidden', transfer);
    sectionSplit.classList.toggle('hidden', transfer);
    sectionTo.classList.toggle('hidden', !transfer);
    descInput.placeholder = transfer ? 'VD: Chuyển khoản trả tiền phòng (không bắt buộc)' : 'VD: Lẩu gà lá é, taxi ra sân bay…';
    if (!transfer) { drawCategory(); drawMode(); drawSplit(); }
  }

  amountInput.addEventListener('input', () => { drawAmount(); if (f.kind === 'expense') updatePortions(); });
  amountInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); descInput.focus(); } });
  amountInput.addEventListener('blur', () => {
    const v = amountValue();
    if (v && !/[+]/.test(amountInput.value)) amountInput.value = amountToInput(v, cur());
  });
  descInput.addEventListener('input', () => {
    if (f.categoryTouched || f.kind !== 'expense') return;
    const g = guessCategory(descInput.value);
    if (g && g !== f.category) { f.category = g; drawCategory(); }
  });
  descInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });

  // ----- Lưu -----
  const saveBtn = h('button', {type: 'button', class: 'btn primary', text: existing ? 'Lưu thay đổi' : 'Lưu khoản chi', onclick: () => save()});

  function buildPayload() {
    const amount = amountValue();
    if (!amount) return {error: 'Hãy nhập số tiền hợp lệ.', focus: amountInput};
    if (!f.payer) return {error: 'Hãy chọn người trả tiền.'};
    if (!dateInput.value) return {error: 'Hãy chọn ngày.', focus: dateInput};
    const base = {amount, payer_id: f.payer, description: descInput.value.trim(), spent_on: dateInput.value};
    if (f.kind === 'transfer') {
      if (!f.to) return {error: 'Hãy chọn người nhận.'};
      return {payload: {...base, kind: 'transfer', split_mode: 'equal', splits: [{m: f.to, v: 1}]}};
    }
    const splits = currentSplits();
    if (splits.some((s) => Number.isNaN(s.v))) return {error: f.mode === 'shares' ? 'Số phần phải là số nguyên.' : 'Có ô số tiền chưa đúng.'};
    if (!splits.some((s) => s.v > 0)) return {error: 'Hãy chọn ít nhất một người cùng chia.'};
    if (f.mode === 'exact') {
      const sum = splits.reduce((s, x) => s + x.v, 0);
      if (sum !== amount) return {error: `Tổng các phần (${money(sum)}) phải bằng số tiền (${money(amount)}).`};
    }
    return {payload: {...base, kind: 'expense', category: f.category || guessCategory(base.description) || 'other', split_mode: f.mode, splits}};
  }

  async function save() {
    errorBox.textContent = '';
    const {payload, error, focus} = buildPayload();
    if (error) { errorBox.textContent = error; focus?.focus(); return; }
    saveBtn.disabled = true;
    saveBtn.textContent = 'Đang lưu…';
    try {
      if (existing) await mutate('PUT', `/api/expenses?trip=${state.tripId}&id=${existing.id}`, payload, {success: 'Đã lưu thay đổi'});
      else await mutate('POST', `/api/expenses?trip=${state.tripId}`, payload, {success: f.kind === 'transfer' ? 'Đã ghi nhận chuyển tiền' : 'Đã thêm khoản chi'});
      local.set('dc.lastPayer.' + state.tripId, f.payer);
      s.close();
    } catch (err) {
      errorBox.textContent = err.message;
      saveBtn.disabled = false;
      saveBtn.textContent = existing ? 'Lưu thay đổi' : 'Lưu khoản chi';
    }
  }

  async function remove() {
    const ok = await confirmSheet({title: 'Xoá khoản này?', message: `“${existing.description || CATEGORIES[existing.category]?.label}” · ${money(existing.amount)}`, ok: 'Xoá', danger: true});
    if (!ok) return;
    s.close();
    try {
      await mutate('DELETE', `/api/expenses?trip=${state.tripId}&id=${existing.id}`);
      const {id, created_at, updated_at, ...copy} = existing;
      toast('Đã xoá khoản chi', {action: {label: 'Hoàn tác', run: () => mutate('POST', `/api/expenses?trip=${state.tripId}`, copy, {success: 'Đã khôi phục'}).catch(() => {})}});
    } catch { /* đã báo lỗi */ }
  }

  const body = h('form', {class: 'stack-lg', novalidate: true, onsubmit: (e) => { e.preventDefault(); save(); }},
    kindSeg,
    h('label', {class: 'field'}, `Số tiền (${cur()})`, amountInput, amountPreview),
    h('label', {class: 'field'}, h('span', {}, 'Nội dung ', h('span', {class: 'field-hint', text: '(không bắt buộc)'})), descInput),
    h('div', {class: 'field'}, payerLabel, payerChips),
    sectionTo,
    sectionSplit,
    sectionCategory,
    h('label', {class: 'field'}, 'Ngày', dateInput),
    errorBox);

  const s = sheet({
    title: existing ? (existing.kind === 'transfer' ? 'Sửa chuyển tiền' : 'Sửa khoản chi') : (f.kind === 'transfer' ? 'Ghi nhận chuyển tiền' : 'Thêm khoản chi'),
    body,
    foot: [
      existing ? h('button', {type: 'button', class: 'btn danger', 'aria-label': 'Xoá khoản này', onclick: remove}, icon('trash'), 'Xoá') : h('button', {type: 'button', class: 'btn', text: 'Huỷ', onclick: () => s.close()}),
      saveBtn,
    ],
  });
  drawAll();
  if (!existing) amountInput.focus();
}

// ======================= Khởi động =======================
route();
