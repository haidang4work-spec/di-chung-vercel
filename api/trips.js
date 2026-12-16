// GET    /api/trips?id=…&v=…   → trạng thái chuyến (hoặc {unchanged} nếu phiên bản không đổi)
// POST   /api/trips            → tạo chuyến mới
// PATCH  /api/trips?id=…       → đổi tên / loại tiền
import {handler, json, readJson} from '../lib/http.js';
import {checkTripId, createTrip, getState, updateTrip} from '../lib/trips.js';

export const GET = handler(async (request, url) => {
  const id = checkTripId(url.searchParams.get('id'));
  const v = url.searchParams.get('v');
  return json(await getState(id, v === null || v === '' ? null : v));
});

export const POST = handler(async (request) => json(await createTrip(await readJson(request)), 201));

export const PATCH = handler(async (request, url) => {
  const id = checkTripId(url.searchParams.get('id'));
  return json(await updateTrip(id, await readJson(request)));
});
