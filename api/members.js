// POST   /api/members?trip=…         → thêm thành viên
// PATCH  /api/members?trip=…&id=…    → đổi tên
// DELETE /api/members?trip=…&id=…    → xoá (khi chưa có khoản chi liên quan)
import {handler, json, readJson, HttpError} from '../lib/http.js';
import {addMember, checkTripId, removeMember, renameMember} from '../lib/trips.js';

function memberId(url) {
  const id = url.searchParams.get('id');
  if (!id) throw new HttpError(400, 'Thiếu mã thành viên.');
  return id;
}

export const POST = handler(async (request, url) =>
  json(await addMember(checkTripId(url.searchParams.get('trip')), await readJson(request)), 201));

export const PATCH = handler(async (request, url) =>
  json(await renameMember(checkTripId(url.searchParams.get('trip')), memberId(url), await readJson(request))));

export const DELETE = handler(async (request, url) =>
  json(await removeMember(checkTripId(url.searchParams.get('trip')), memberId(url))));
