// Chạy trong bước build của Vercel: tạo bảng nếu đã có DATABASE_URL.
// Không có biến này thì bỏ qua để trang vẫn deploy được (app sẽ hiện hướng dẫn kết nối).
import {hasDatabase, ensureSchema, closeDatabase} from '../lib/db.js';

if (!hasDatabase()) {
  console.log('[di-chung] Chưa có DATABASE_URL: bỏ qua bước tạo bảng. Kết nối Neon rồi Redeploy.');
} else {
  try {
    await ensureSchema();
    console.log('[di-chung] Cơ sở dữ liệu đã sẵn sàng.');
  } catch (err) {
    // Không làm hỏng bản deploy: API sẽ tự tạo bảng ở lần gọi đầu tiên.
    console.warn('[di-chung] Chưa tạo được bảng lúc build:', err.message);
  } finally {
    await closeDatabase();
  }
}
