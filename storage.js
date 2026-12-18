import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { empty } from "./public/core.js";

export async function connect() {
  const initial = JSON.stringify(empty());
  if (!process.env.PGHOST) {
    const { DatabaseSync } = await import("node:sqlite");
    mkdirSync("data", { recursive: true, mode: 0o700 });
    const db = new DatabaseSync("data/book.sqlite");
    db.exec(
      "CREATE TABLE IF NOT EXISTS book(id INTEGER PRIMARY KEY, token TEXT, rev INTEGER, body TEXT)",
    );
    db.prepare("INSERT OR IGNORE INTO book VALUES(1,?,0,?)").run(
      randomBytes(24).toString("hex"),
      initial,
    );
    const read = () => db.prepare("SELECT * FROM book WHERE id=1").get();
    return {
      token: read().token,
      read,
      save: (body, rev) =>
        db
          .prepare("UPDATE book SET rev=rev+1,body=? WHERE id=1 AND rev=?")
          .run(body, rev).changes === 1,
    };
  }
  const token = process.env.APP_KEY;
  if (!/^[a-f0-9]{48,128}$/i.test(token ?? ""))
    throw Error("Invalid APP_KEY. Run sh init-env.sh");
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionTimeoutMillis: 4000, max: 5 });
  pool.on("error", (err) => console.error("PostgreSQL", err.code));
  await pool.query(
    "CREATE TABLE IF NOT EXISTS book(id INTEGER PRIMARY KEY, rev INTEGER NOT NULL, body TEXT NOT NULL)",
  );
  await pool.query("INSERT INTO book VALUES(1,0,$1) ON CONFLICT DO NOTHING", [
    initial,
  ]);
  return {
    token,
    read: async () =>
      (await pool.query("SELECT rev,body FROM book WHERE id=1")).rows[0],
    save: async (body, rev) =>
      (
        await pool.query(
          "UPDATE book SET rev=rev+1,body=$1 WHERE id=1 AND rev=$2",
          [body, rev],
        )
      ).rowCount === 1,
    close: () => pool.end(),
  };
}
