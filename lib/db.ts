import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";

type Row = Record<string, any>;
export type QueryFn = <T = Row>(text: string, params?: unknown[]) => Promise<T[]>;
export type Tx = { query: QueryFn };

const g = globalThis as unknown as {
  __fwDb?: Promise<DbHandle>;
  __fwPgLock?: Promise<unknown>;
};

type DbHandle = {
  mode: "local" | "postgres";
  query: QueryFn;
  tx: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;
};

function isPostgres() {
  return Boolean(process.env.DATABASE_URL);
}

export function usingLocalDatabase() {
  return !isPostgres();
}

export function databaseModeLabel() {
  return isPostgres() ? "Supabase PostgreSQL" : "Local embedded PostgreSQL";
}

async function runLocalMigrations(pg: PGlite) {
  await pg.exec(`
    create schema if not exists auth;
    create table if not exists auth.users (
      id uuid primary key default gen_random_uuid(),
      email text
    );
    create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon nologin;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then
        create role authenticated nologin;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then
        create role service_role nologin;
      end if;
    end $$;
    create table if not exists public._app_migrations (
      filename text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    );
  `);

  const dir = path.join(process.cwd(), "supabase", "migrations");
  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
    : [];

  for (const file of files) {
    const sqlText = fs.readFileSync(path.join(dir, file), "utf8");
    const checksum = crypto.createHash("sha256").update(sqlText).digest("hex");
    const applied = await pg.query<{ checksum: string }>(
      "select checksum from public._app_migrations where filename = $1",
      [file],
    );
    if (applied.rows[0]?.checksum === checksum) continue;

    console.log(`[db] applying migration ${file}`);
    await pg.exec(sqlText);
    await pg.query(
      `insert into public._app_migrations (filename, checksum) values ($1,$2)
       on conflict (filename) do update set checksum = excluded.checksum, applied_at = now()`,
      [file, checksum],
    );
  }
}

async function runCloudMigrations(sql: any) {
  const files = fs.existsSync(path.join(process.cwd(), "supabase", "migrations"))
    ? fs
        .readdirSync(path.join(process.cwd(), "supabase", "migrations"))
        .filter((f) => f.endsWith(".sql"))
        .sort()
    : [];
  if (!files.length) return;

  await sql.unsafe("select pg_advisory_lock(hashtext('footwear_gst_billing_migrations'))");
  try {
    await sql.unsafe(`create table if not exists public._app_migrations (
      filename text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    )`);

    for (const file of files) {
      const sqlText = fs.readFileSync(path.join(process.cwd(), "supabase", "migrations", file), "utf8");
      const checksum = crypto.createHash("sha256").update(sqlText).digest("hex");
      const existing = await sql.unsafe(
        "select checksum from public._app_migrations where filename = $1",
        [file],
      );
      if (existing[0]?.checksum === checksum) continue;

      console.log(`[db] applying migration ${file}`);
      await sql.begin(async (tx: any) => {
        await tx.unsafe(sqlText);
        await tx.unsafe(
          `insert into public._app_migrations (filename, checksum) values ($1,$2)
           on conflict (filename) do update set checksum = excluded.checksum, applied_at = now()`,
          [file, checksum],
        );
      });
    }
  } finally {
    await sql.unsafe("select pg_advisory_unlock(hashtext('footwear_gst_billing_migrations'))");
  }
}

async function createHandle(): Promise<DbHandle> {
  if (isPostgres()) {
    if (process.env.NEXT_PUBLIC_SUPABASE_URL && !process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL is required when Supabase is configured.");
    }
    const postgres = (await import("postgres")).default;
    const url = process.env.DATABASE_URL!;
    const isLocalPg = /localhost|127\.0\.0\.1/.test(url);
    const sql = postgres(url, {
      max: 5,
      idle_timeout: 20,
      connect_timeout: 20,
      prepare: false,
      ssl: isLocalPg ? false : "require",
      transform: { undefined: null },
    });

    if (process.env.AUTO_MIGRATE !== "false") {
      try {
        await runCloudMigrations(sql);
      } catch (err) {
        console.error("[db] automatic migration failed", err);
        throw new Error(
          "Could not initialise the Supabase schema. Run the SQL files in supabase/migrations/ in the Supabase SQL editor, then retry. " +
            (err instanceof Error ? err.message : ""),
        );
      }
    }

    const query: QueryFn = async (text, params = []) => {
      return (await sql.unsafe(text, params as any[])) as any[];
    };

    return {
      mode: "postgres",
      query,
      tx: async (fn) => {
        return sql.begin(async (tx: any) => {
          const txQuery: QueryFn = async (text, params = []) =>
            (await tx.unsafe(text, params as any[])) as any[];
          return fn({ query: txQuery });
        });
      },
    };
  }

  if (process.env.VERCEL) {
    throw new Error(
      "DATABASE_URL is not configured. Add your Supabase connection string to the Vercel environment variables.",
    );
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const dataDir = path.join(process.cwd(), ".data", "pglite");
  fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  const pg = await PGlite.create({ dataDir });
  await runLocalMigrations(pg);

  let lock: Promise<unknown> = g.__fwPgLock ?? Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = lock.then(fn, fn);
    lock = run.then(
      () => undefined,
      () => undefined,
    );
    g.__fwPgLock = lock;
    return run;
  };

  return {
    mode: "local",
    query: <T = Row>(text: string, params: unknown[] = []) =>
      serial(async () => {
        const result = await pg.query<T>(text, params as any[]);
        return result.rows as T[];
      }),
    tx: <T>(fn: (tx: Tx) => Promise<T>) =>
      serial(async () => {
        await pg.exec("begin");
        try {
          const result = await fn({
            query: async <R = Row>(text: string, params: unknown[] = []) => {
              const r = await pg.query<R>(text, params as any[]);
              return r.rows as R[];
            },
          });
          await pg.exec("commit");
          return result;
        } catch (err) {
          await pg.exec("rollback");
          throw err;
        }
      }),
  };
}

function getHandle(): Promise<DbHandle> {
  if (!g.__fwDb) {
    g.__fwDb = createHandle().catch((err) => {
      g.__fwDb = undefined;
      throw err;
    });
  }
  return g.__fwDb;
}

export async function query<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  const db = await getHandle();
  return db.query<T>(text, params);
}

export async function queryOne<T = Row>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const db = await getHandle();
  return db.tx(fn);
}

export async function dbMode(): Promise<"local" | "postgres"> {
  return (await getHandle()).mode;
}
