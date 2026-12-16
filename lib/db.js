// Lớp truy cập cơ sở dữ liệu.
// - Trên Vercel: dùng driver HTTP của Neon (@neondatabase/serverless).
// - Khi chạy thử trên máy (DB_DRIVER=pg): dùng gói `pg` với Postgres cục bộ.

let driverPromise = null;

export function databaseUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
}

export function hasDatabase() {
  return Boolean(databaseUrl());
}

async function loadDriver() {
  const url = databaseUrl();
  if (!url) throw Object.assign(new Error('NO_DATABASE'), {code: 'NO_DATABASE'});

  if (process.env.DB_DRIVER === 'pg') {
    const {default: pg} = await import('pg');
    const pool = new pg.Pool({connectionString: url, max: 4});
    return {
      async query(text, params = []) {
        return (await pool.query(text, params)).rows;
      },
      async transaction(list) {
        const client = await pool.connect();
        try {
          await client.query('begin');
          const out = [];
          for (const [text, params] of list) out.push((await client.query(text, params || [])).rows);
          await client.query('commit');
          return out;
        } catch (err) {
          await client.query('rollback').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
      async end() { await pool.end(); },
    };
  }

  const {neon} = await import('@neondatabase/serverless');
  const sql = neon(url);
  return {
    query: (text, params = []) => sql.query(text, params),
    transaction: (list) => sql.transaction(list.map(([text, params]) => sql.query(text, params || []))),
    async end() {},
  };
}

function driver() {
  if (!driverPromise) driverPromise = loadDriver().catch((err) => { driverPromise = null; throw err; });
  return driverPromise;
}

/** Chạy một câu truy vấn, trả về mảng dòng. */
export async function query(text, params) {
  return (await driver()).query(text, params);
}

/** Chạy nhiều câu trong một giao dịch: [[text, params], ...] → mảng kết quả. */
export async function transaction(list) {
  return (await driver()).transaction(list);
}

export async function closeDatabase() {
  if (!driverPromise) return;
  const d = await driverPromise;
  driverPromise = null;
  await d.end();
}

export const SCHEMA = [
  `create table if not exists dc_trips (
    id text primary key,
    name text not null,
    currency text not null default 'VND',
    version bigint not null default 1,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists dc_members (
    id text primary key,
    trip_id text not null references dc_trips(id) on delete cascade,
    name text not null,
    position int not null default 0,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists dc_members_trip_idx on dc_members(trip_id)`,
  `create table if not exists dc_expenses (
    id text primary key,
    trip_id text not null references dc_trips(id) on delete cascade,
    kind text not null default 'expense',
    category text not null default 'other',
    description text not null default '',
    amount bigint not null check (amount > 0),
    payer_id text not null references dc_members(id),
    split_mode text not null default 'equal',
    splits jsonb not null,
    spent_on date not null default current_date,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists dc_expenses_trip_idx on dc_expenses(trip_id)`,
];

export async function ensureSchema() {
  for (const stmt of SCHEMA) await query(stmt);
}
