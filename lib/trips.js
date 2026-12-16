import {randomBytes} from 'node:crypto';
import {query, transaction} from './db.js';
import {HttpError} from './http.js';
import {CURRENCIES, CATEGORIES, MAX_AMOUNT} from '../public/js/money.js';

export const LIMITS = {members: 50, expenses: 3000, name: 60, description: 120};

export function newId(bytes = 9) {
  return randomBytes(bytes).toString('base64url');
}

/** Mã chuyến là "chìa khoá" bí mật trong link mời: 16 byte ngẫu nhiên. */
export function newTripId() {
  return newId(16);
}

export function checkTripId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{16,40}$/.test(id)) {
    throw new HttpError(404, 'Không tìm thấy chuyến đi. Hãy kiểm tra lại link mời.');
  }
  return id;
}

export function cleanText(value, max, field) {
  const s = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (field && !s) throw new HttpError(400, `Vui lòng nhập ${field}.`);
  if (s.length > max) throw new HttpError(400, `${field ? field[0].toUpperCase() + field.slice(1) : 'Nội dung'} quá dài (tối đa ${max} ký tự).`);
  return s;
}

function checkCurrency(c) {
  const cur = String(c || 'VND').toUpperCase();
  if (!CURRENCIES[cur]) throw new HttpError(400, 'Loại tiền không được hỗ trợ.');
  return cur;
}

const MEMBER_COLS = `id, name, position`;
const EXPENSE_COLS = `id, kind, category, description, amount::float8 as amount, payer_id, split_mode, splits,
  to_char(spent_on, 'YYYY-MM-DD') as spent_on, created_at, updated_at`;

export async function getState(tripId, knownVersion) {
  const [trip] = await query(`select id, name, currency, version::float8 as version, created_at from dc_trips where id = $1`, [tripId]);
  if (!trip) throw new HttpError(404, 'Không tìm thấy chuyến đi. Có thể link mời bị sai hoặc thiếu ký tự.');
  if (knownVersion != null && Number(knownVersion) === trip.version) return {unchanged: true, version: trip.version};
  const [members, expenses] = await Promise.all([
    query(`select ${MEMBER_COLS} from dc_members where trip_id = $1 order by position, created_at`, [tripId]),
    query(`select ${EXPENSE_COLS} from dc_expenses where trip_id = $1 order by spent_on desc, created_at desc`, [tripId]),
  ]);
  for (const e of expenses) if (typeof e.splits === 'string') e.splits = JSON.parse(e.splits);
  return {trip, members, expenses};
}

export async function createTrip(body) {
  const name = cleanText(body.name, LIMITS.name, 'tên chuyến đi');
  const currency = checkCurrency(body.currency);
  const names = Array.isArray(body.members) ? body.members : [];
  const seen = new Set();
  const memberNames = names.map((n) => cleanText(n, LIMITS.name)).filter((n) => {
    const key = n.toLowerCase();
    if (!n || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (memberNames.length < 1) throw new HttpError(400, 'Thêm ít nhất một thành viên.');
  if (memberNames.length > LIMITS.members) throw new HttpError(400, `Tối đa ${LIMITS.members} thành viên.`);

  const id = newTripId();
  await transaction([
    [`insert into dc_trips (id, name, currency) values ($1, $2, $3)`, [id, name, currency]],
    ...memberNames.map((n, i) => [`insert into dc_members (id, trip_id, name, position) values ($1, $2, $3, $4)`, [newId(), id, n, i]]),
  ]);
  return getState(id);
}

/** Chạy các thay đổi trong một giao dịch, tăng phiên bản để các máy khác biết cần tải lại. */
export async function mutate(tripId, statements) {
  await transaction([
    ...statements,
    [`update dc_trips set version = version + 1, updated_at = now() where id = $1`, [tripId]],
  ]);
  return getState(tripId);
}

export async function loadMembers(tripId) {
  const [trip] = await query(`select currency from dc_trips where id = $1`, [tripId]);
  if (!trip) throw new HttpError(404, 'Không tìm thấy chuyến đi.');
  const members = await query(`select id, name from dc_members where trip_id = $1`, [tripId]);
  return {currency: trip.currency, members};
}

export async function updateTrip(tripId, body) {
  const sets = [];
  const params = [tripId];
  if ('name' in body) {
    params.push(cleanText(body.name, LIMITS.name, 'tên chuyến đi'));
    sets.push(`name = $${params.length}`);
  }
  if ('currency' in body) {
    const cur = checkCurrency(body.currency);
    const [{n}] = await query(`select count(*)::int as n from dc_expenses where trip_id = $1`, [tripId]);
    const [trip] = await query(`select currency from dc_trips where id = $1`, [tripId]);
    if (!trip) throw new HttpError(404, 'Không tìm thấy chuyến đi.');
    if (n > 0 && cur !== trip.currency) throw new HttpError(409, 'Chỉ đổi được loại tiền khi chuyến chưa có khoản chi nào.');
    params.push(cur);
    sets.push(`currency = $${params.length}`);
  }
  if (!sets.length) throw new HttpError(400, 'Không có gì để cập nhật.');
  await assertTrip(tripId);
  return mutate(tripId, [[`update dc_trips set ${sets.join(', ')} where id = $1`, params]]);
}

async function assertTrip(tripId) {
  const [trip] = await query(`select id from dc_trips where id = $1`, [tripId]);
  if (!trip) throw new HttpError(404, 'Không tìm thấy chuyến đi.');
}

export async function addMember(tripId, body) {
  const name = cleanText(body.name, LIMITS.name, 'tên thành viên');
  const {members} = await loadMembers(tripId);
  if (members.length >= LIMITS.members) throw new HttpError(400, `Tối đa ${LIMITS.members} thành viên.`);
  if (members.some((m) => m.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `Đã có thành viên tên “${name}”.`);
  const id = newId();
  const state = await mutate(tripId, [[
    `insert into dc_members (id, trip_id, name, position)
     values ($1, $2, $3, coalesce((select max(position) + 1 from dc_members where trip_id = $2), 0))`,
    [id, tripId, name],
  ]]);
  return {...state, created: id};
}

export async function renameMember(tripId, memberId, body) {
  const name = cleanText(body.name, LIMITS.name, 'tên thành viên');
  const {members} = await loadMembers(tripId);
  if (!members.some((m) => m.id === memberId)) throw new HttpError(404, 'Không tìm thấy thành viên.');
  if (members.some((m) => m.id !== memberId && m.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `Đã có thành viên tên “${name}”.`);
  return mutate(tripId, [[`update dc_members set name = $3 where id = $2 and trip_id = $1`, [tripId, memberId, name]]]);
}

export async function removeMember(tripId, memberId) {
  const {members} = await loadMembers(tripId);
  if (!members.some((m) => m.id === memberId)) throw new HttpError(404, 'Không tìm thấy thành viên.');
  if (members.length <= 1) throw new HttpError(409, 'Chuyến đi cần ít nhất một thành viên.');
  const [{n}] = await query(
    `select count(*)::int as n from dc_expenses where trip_id = $1 and (payer_id = $2 or splits @> $3::jsonb)`,
    [tripId, memberId, JSON.stringify([{m: memberId}])],
  );
  if (n > 0) throw new HttpError(409, `Thành viên này đã có trong ${n} khoản chi nên không xoá được. Bạn có thể đổi tên thay vì xoá.`);
  return mutate(tripId, [[`delete from dc_members where id = $2 and trip_id = $1`, [tripId, memberId]]]);
}

function isInt(v) {
  return Number.isSafeInteger(v);
}

/** Kiểm tra và chuẩn hoá một khoản chi gửi từ trình duyệt. */
export function normalizeExpense(body, members) {
  const ids = new Set(members.map((m) => m.id));
  const kind = body.kind === 'transfer' ? 'transfer' : 'expense';
  const amount = Number(body.amount);
  if (!isInt(amount) || amount <= 0 || amount > MAX_AMOUNT) throw new HttpError(400, 'Số tiền không hợp lệ.');
  const payer = String(body.payer_id || '');
  if (!ids.has(payer)) throw new HttpError(400, 'Hãy chọn người trả tiền.');
  const description = cleanText(body.description, LIMITS.description);
  let category = kind === 'transfer' ? 'transfer' : String(body.category || 'other');
  if (!CATEGORIES[category] || (kind === 'expense' && category === 'transfer')) category = 'other';

  const spentOn = String(body.spent_on || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(spentOn) || Number.isNaN(Date.parse(spentOn + 'T00:00:00Z'))) {
    throw new HttpError(400, 'Ngày không hợp lệ.');
  }

  const mode = ['equal', 'shares', 'exact'].includes(body.split_mode) ? body.split_mode : 'equal';
  const raw = Array.isArray(body.splits) ? body.splits : [];
  const seen = new Set();
  const splits = [];
  for (const s of raw) {
    const m = String(s?.m || '');
    const v = Number(s?.v);
    if (!ids.has(m)) throw new HttpError(400, 'Có thành viên không còn trong chuyến. Hãy tải lại trang.');
    if (seen.has(m)) continue;
    seen.add(m);
    if (!isInt(v) || v < 0) throw new HttpError(400, 'Phần chia không hợp lệ.');
    if (mode === 'equal' && v > 1) throw new HttpError(400, 'Phần chia không hợp lệ.');
    if (mode === 'shares' && v > 1000) throw new HttpError(400, 'Mỗi người tối đa 1000 phần.');
    if (v > 0) splits.push({m, v});
  }
  if (!splits.length) throw new HttpError(400, kind === 'transfer' ? 'Hãy chọn người nhận tiền.' : 'Hãy chọn ít nhất một người cùng chia.');

  if (kind === 'transfer') {
    if (splits.length !== 1 || mode !== 'equal') throw new HttpError(400, 'Chuyển tiền chỉ có một người nhận.');
    if (splits[0].m === payer) throw new HttpError(400, 'Người gửi và người nhận phải khác nhau.');
  }
  if (mode === 'exact') {
    const sum = splits.reduce((a, s) => a + s.v, 0);
    if (sum !== amount) throw new HttpError(400, 'Tổng các phần chia phải bằng đúng số tiền.');
  }
  return {kind, category, description, amount, payer_id: payer, split_mode: mode, splits, spent_on: spentOn};
}

export async function addExpense(tripId, body) {
  const {members} = await loadMembers(tripId);
  const e = normalizeExpense(body, members);
  const [{n}] = await query(`select count(*)::int as n from dc_expenses where trip_id = $1`, [tripId]);
  if (n >= LIMITS.expenses) throw new HttpError(400, `Chuyến đi đã đạt tối đa ${LIMITS.expenses} khoản.`);
  const id = newId();
  const state = await mutate(tripId, [[
    `insert into dc_expenses (id, trip_id, kind, category, description, amount, payer_id, split_mode, splits, spent_on)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::date)`,
    [id, tripId, e.kind, e.category, e.description, e.amount, e.payer_id, e.split_mode, JSON.stringify(e.splits), e.spent_on],
  ]]);
  return {...state, created: id};
}

export async function updateExpense(tripId, expenseId, body) {
  const {members} = await loadMembers(tripId);
  const [exists] = await query(`select id from dc_expenses where id = $1 and trip_id = $2`, [expenseId, tripId]);
  if (!exists) throw new HttpError(404, 'Khoản chi này đã bị xoá bởi người khác.');
  const e = normalizeExpense(body, members);
  return mutate(tripId, [[
    `update dc_expenses set kind = $3, category = $4, description = $5, amount = $6, payer_id = $7,
       split_mode = $8, splits = $9::jsonb, spent_on = $10::date, updated_at = now()
     where id = $2 and trip_id = $1`,
    [tripId, expenseId, e.kind, e.category, e.description, e.amount, e.payer_id, e.split_mode, JSON.stringify(e.splits), e.spent_on],
  ]]);
}

export async function deleteExpense(tripId, expenseId) {
  await assertTrip(tripId);
  return mutate(tripId, [[`delete from dc_expenses where id = $2 and trip_id = $1`, [tripId, expenseId]]]);
}
