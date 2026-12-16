import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseAmount, allocate, shareOf, computeBalances, suggestSettlements, formatMoney, guessCategory, amountToInput} from '../public/js/money.js';

test('đọc số tiền kiểu Việt Nam', () => {
  const cases = {
    '150000': 150000, '150.000': 150000, '150,000': 150000, '150k': 150000, '150 k': 150000,
    '1tr2': 1200000, '1tr250': 1250000, '1,5tr': 1500000, '1.5 triệu': 1500000, '2k5': 2500,
    '50k+30k': 80000, '50k + 30.000': 80000, '120.000đ': 120000, '1 củ': 1000000, '2 tỷ': 2000000000,
    '1.200.000 ₫': 1200000,
  };
  for (const [input, want] of Object.entries(cases)) assert.equal(parseAmount(input, 'VND'), want, input);
  for (const bad of ['', 'abc', '0', '-5', '1.5tr2', '12xyz', '+', '1e5']) assert.equal(parseAmount(bad, 'VND'), null, bad);
});

test('đọc số tiền có phần lẻ', () => {
  assert.equal(parseAmount('12.50', 'USD'), 1250);
  assert.equal(parseAmount('12,5', 'USD'), 1250);
  assert.equal(parseAmount('1,234.56', 'USD'), 123456);
  assert.equal(parseAmount('1.234,56', 'EUR'), 123456);
  assert.equal(parseAmount('1,234', 'USD'), 123400);
  assert.equal(parseAmount('20', 'USD'), 2000);
});

test('chia đều luôn khớp tổng', () => {
  const m = allocate(100000, [{m: 'a', w: 1}, {m: 'b', w: 1}, {m: 'c', w: 1}]);
  assert.deepEqual([...m.values()].reduce((a, b) => a + b), 100000);
  assert.deepEqual([...m.values()].sort(), [33333, 33333, 33334]);
  const w = allocate(1000, [{m: 'a', w: 2}, {m: 'b', w: 1}, {m: 'c', w: 0}]);
  assert.equal(w.get('a'), 667);
  assert.equal(w.get('b'), 333);
  assert.equal(w.has('c'), false);
});

test('số dư và gợi ý thanh toán', () => {
  const members = [{id: 'a', name: 'An'}, {id: 'b', name: 'Bình'}, {id: 'c', name: 'Chi'}];
  const expenses = [
    {amount: 300000, payer_id: 'a', split_mode: 'equal', splits: [{m: 'a', v: 1}, {m: 'b', v: 1}, {m: 'c', v: 1}]},
    {amount: 60000, payer_id: 'b', split_mode: 'exact', splits: [{m: 'b', v: 20000}, {m: 'c', v: 40000}]},
  ];
  const bal = computeBalances(members, expenses);
  assert.deepEqual(bal.map((b) => b.balance), [200000, -60000, -140000]);
  assert.equal(bal.reduce((s, b) => s + b.balance, 0), 0);
  const plan = suggestSettlements(bal);
  assert.deepEqual(plan, [{from: 'c', to: 'a', amount: 140000}, {from: 'b', to: 'a', amount: 60000}]);
  // Ghi nhận chuyển tiền thì về 0
  const after = computeBalances(members, [...expenses, ...plan.map((p) => ({amount: p.amount, payer_id: p.from, split_mode: 'equal', splits: [{m: p.to, v: 1}]}))]);
  assert.ok(after.every((b) => b.balance === 0));
});

test('chia theo phần', () => {
  const s = shareOf({amount: 900000, split_mode: 'shares', splits: [{m: 'a', v: 2}, {m: 'b', v: 1}]});
  assert.equal(s.get('a'), 600000);
  assert.equal(s.get('b'), 300000);
});

test('định dạng & đoán nhóm', () => {
  assert.match(formatMoney(150000, 'VND'), /150\.000/);
  assert.match(formatMoney(-5000, 'VND'), /^−/);
  assert.equal(amountToInput(1250, 'USD'), '12,50');
  assert.equal(guessCategory('Lẩu gà tối'), 'food');
  assert.equal(guessCategory('Grab ra sân bay'), 'transport');
  assert.equal(guessCategory('Homestay 2 đêm'), 'stay');
  assert.equal(guessCategory('xyz'), null);
});
