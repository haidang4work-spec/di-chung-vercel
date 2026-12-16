// POST   /api/expenses?trip=…        → thêm khoản chi / chuyển tiền
// PUT    /api/expenses?trip=…&id=…   → sửa
// DELETE /api/expenses?trip=…&id=…   → xoá
import {handler, json, readJson, HttpError} from '../lib/http.js';
import {addExpense, checkTripId, deleteExpense, updateExpense} from '../lib/trips.js';

function expenseId(url) {
  const id = url.searchParams.get('id');
  if (!id) throw new HttpError(400, 'Thiếu mã khoản chi.');
  return id;
}

export const POST = handler(async (request, url) =>
  json(await addExpense(checkTripId(url.searchParams.get('trip')), await readJson(request)), 201));

export const PUT = handler(async (request, url) =>
  json(await updateExpense(checkTripId(url.searchParams.get('trip')), expenseId(url), await readJson(request))));

export const DELETE = handler(async (request, url) =>
  json(await deleteExpense(checkTripId(url.searchParams.get('trip')), expenseId(url))));
