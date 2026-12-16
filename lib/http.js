import {hasDatabase, ensureSchema} from './db.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

const MAX_BODY = 32 * 1024;

export async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'Dữ liệu gửi lên quá lớn.');
  if (!text) return {};
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not object');
    return data;
  } catch {
    throw new HttpError(400, 'Dữ liệu gửi lên không hợp lệ.');
  }
}

let schemaReady = false;

/** Bọc handler: kiểm tra kết nối CSDL, tự tạo bảng nếu thiếu, trả lỗi gọn gàng. */
export function handler(fn) {
  return async (request) => {
    if (!hasDatabase()) {
      return json({error: 'Ứng dụng chưa kết nối cơ sở dữ liệu. Xem hướng dẫn bước 3 trong README.', code: 'NO_DATABASE'}, 503);
    }
    const url = new URL(request.url);
    // Giữ một bản sao để có thể chạy lại sau khi tạo bảng (body chỉ đọc được một lần).
    const spare = request.clone();
    try {
      return await fn(request, url);
    } catch (err) {
      // Bảng chưa tồn tại (deploy trước khi gắn Neon) → tạo bảng rồi thử lại một lần.
      if (err?.code === '42P01' && !schemaReady) {
        try {
          await ensureSchema();
          schemaReady = true;
          return await fn(spare, url);
        } catch (retryErr) {
          err = retryErr;
        }
      }
      if (err instanceof HttpError) return json({error: err.message}, err.status);
      console.error(err);
      return json({error: 'Máy chủ gặp sự cố, vui lòng thử lại sau ít phút.'}, 500);
    }
  };
}
