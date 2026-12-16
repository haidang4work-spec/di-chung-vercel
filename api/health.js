import {hasDatabase, query} from '../lib/db.js';
import {json} from '../lib/http.js';

export async function GET() {
  if (!hasDatabase()) return json({ok: false, database: false});
  try {
    await query('select 1');
    return json({ok: true, database: true});
  } catch (err) {
    console.error(err);
    return json({ok: false, database: true, error: 'Không kết nối được cơ sở dữ liệu.'}, 503);
  }
}
