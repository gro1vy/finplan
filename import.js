// Import a read-only SQLite snapshot without copying the local login key.
import { DatabaseSync } from "node:sqlite";
import { connect } from "./storage.js";
import { empty } from "./public/core.js";
if (!process.env.PGHOST) throw Error("PostgreSQL required");
const source = new DatabaseSync("/tmp/source.sqlite", { readOnly: true });
const { body } = source.prepare("SELECT body FROM book WHERE id=1").get();
source.close();
const state = JSON.parse(body);
const db = await connect();
try {
  const current = await db.read();
  const original = JSON.parse(current.body);
  delete original.cursor;
  delete original.tracksPlans;
  if (JSON.stringify(original) !== JSON.stringify(empty()))
    throw Error("База уже содержит данные");
  for (const field of ["accounts", "events", "plans", "goals"])
    if (!Array.isArray(state[field])) throw Error("Некорректная база");
  if (!(await db.save(body, current.rev))) throw Error("База изменилась");
  console.log("Импорт завершён");
} finally {
  await db.close();
}
