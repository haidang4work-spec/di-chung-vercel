// Kiểm thử API với Postgres thật. Chạy khi có TEST_DATABASE_URL, ví dụ:
// TEST_DATABASE_URL=postgres://postgres@localhost:5433/dichung npm test
import {test, after} from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'cần TEST_DATABASE_URL';
if (url) {
  process.env.DATABASE_URL = url;
  process.env.DB_DRIVER = 'pg';
}

async function call(mod, method, path, body) {
  const m = await import(`../api/${mod}.js`);
  const res = await m[method](new Request('http://x' + path, {
    method, body: body ? JSON.stringify(body) : undefined, headers: {'content-type': 'application/json'},
  }));
  return {status: res.status, data: await res.json()};
}

after(async () => {
  if (url) (await import('../lib/db.js')).closeDatabase();
});

test('luồng đầy đủ: tạo chuyến, thêm khoản, sửa, xoá', {skip}, async () => {
  const {query} = await import('../lib/db.js');
  await query('drop table if exists dc_expenses, dc_members, dc_trips');

  // Bảng chưa có → API tự tạo bảng
  let r = await call('trips', 'POST', '/api/trips', {name: '  Đà Lạt  ', currency: 'VND', members: ['An', 'Bình', 'an', 'Chi']});
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const {trip, members} = r.data;
  assert.equal(trip.name, 'Đà Lạt');
  assert.equal(members.length, 3, 'tên trùng bị loại');
  assert.equal(trip.id.length, 22);
  const [a, b, c] = members.map((m) => m.id);
  const v1 = trip.version;

  r = await call('trips', 'GET', `/api/trips?id=${trip.id}&v=${v1}`);
  assert.deepEqual(r.data, {unchanged: true, version: v1});

  r = await call('expenses', 'POST', `/api/expenses?trip=${trip.id}`, {
    amount: 300000, payer_id: a, split_mode: 'equal', splits: [{m: a, v: 1}, {m: b, v: 1}, {m: c, v: 1}],
    description: 'Lẩu', category: 'food', spent_on: '2026-12-01',
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.expenses[0].amount, 300000);
  assert.equal(r.data.expenses[0].spent_on, '2026-12-01');
  assert.ok(r.data.trip.version > v1);
  const eid = r.data.created;

  // Sai: tổng phần chia không khớp
  r = await call('expenses', 'POST', `/api/expenses?trip=${trip.id}`, {
    amount: 100, payer_id: a, split_mode: 'exact', splits: [{m: a, v: 50}], spent_on: '2026-12-01',
  });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /Tổng/);

  // Sai: chuyển cho chính mình
  r = await call('expenses', 'POST', `/api/expenses?trip=${trip.id}`, {
    kind: 'transfer', amount: 100, payer_id: a, split_mode: 'equal', splits: [{m: a, v: 1}], spent_on: '2026-12-01',
  });
  assert.equal(r.status, 400);

  r = await call('expenses', 'PUT', `/api/expenses?trip=${trip.id}&id=${eid}`, {
    amount: 450000, payer_id: b, split_mode: 'shares', splits: [{m: a, v: 2}, {m: b, v: 1}], description: 'Lẩu gà', spent_on: '2026-12-02',
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.expenses[0].payer_id, b);
  assert.deepEqual(r.data.expenses[0].splits, [{m: a, v: 2}, {m: b, v: 1}]);

  // Không xoá được thành viên đã có khoản chi, xoá được người chưa liên quan
  r = await call('members', 'DELETE', `/api/members?trip=${trip.id}&id=${a}`);
  assert.equal(r.status, 409);
  r = await call('members', 'DELETE', `/api/members?trip=${trip.id}&id=${c}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.members.length, 2);

  r = await call('members', 'POST', `/api/members?trip=${trip.id}`, {name: 'Dũng'});
  assert.equal(r.status, 201);
  r = await call('members', 'POST', `/api/members?trip=${trip.id}`, {name: 'dũng'});
  assert.equal(r.status, 409);
  r = await call('members', 'PATCH', `/api/members?trip=${trip.id}&id=${a}`, {name: 'An Nguyễn'});
  assert.equal(r.data.members.find((m) => m.id === a).name, 'An Nguyễn');

  // Đã có khoản chi thì không đổi loại tiền được
  r = await call('trips', 'PATCH', `/api/trips?id=${trip.id}`, {currency: 'USD'});
  assert.equal(r.status, 409);
  r = await call('trips', 'PATCH', `/api/trips?id=${trip.id}`, {name: 'Đà Lạt 2026'});
  assert.equal(r.data.trip.name, 'Đà Lạt 2026');

  r = await call('expenses', 'DELETE', `/api/expenses?trip=${trip.id}&id=${eid}`);
  assert.equal(r.data.expenses.length, 0);
});

test('mã chuyến sai và dữ liệu hỏng', {skip}, async () => {
  let r = await call('trips', 'GET', '/api/trips?id=abc');
  assert.equal(r.status, 404);
  r = await call('trips', 'GET', '/api/trips?id=AAAAAAAAAAAAAAAAAAAAAA');
  assert.equal(r.status, 404);
  const m = await import('../api/trips.js');
  const res = await m.POST(new Request('http://x/api/trips', {method: 'POST', body: '{oops'}));
  assert.equal(res.status, 400);
  r = await call('trips', 'POST', '/api/trips', {name: 'X', members: []});
  assert.equal(r.status, 400);
});
