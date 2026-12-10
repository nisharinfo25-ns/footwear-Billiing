import { PGlite } from "@electric-sql/pglite";
const pg = await PGlite.create({ dataDir: ".data/test-pg" });
await pg.exec("create table if not exists t (id int); insert into t values (1);");
const r = await pg.query("select * from t");
console.log(r.rows);
await pg.close();
