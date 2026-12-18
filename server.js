import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { empty, settle, apply } from "./public/core.js";
mkdirSync("data", { recursive: true, mode: 0o700 });
const db = new DatabaseSync("data/book.sqlite");
db.exec(
  "CREATE TABLE IF NOT EXISTS book(id INTEGER PRIMARY KEY, token TEXT, rev INTEGER, body TEXT)",
);
db.prepare("INSERT OR IGNORE INTO book VALUES(1,?,0,?)").run(
  randomBytes(24).toString("hex"),
  JSON.stringify(empty()),
);
const read = () => db.prepare("SELECT * FROM book WHERE id=1").get();
const token = read().token;
const today = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: process.env.TZ || "Asia/Tomsk",
  }).format(new Date());
function update(x) {
  const { body, rev } = read(),
    s = JSON.parse(body),
    t = today();
  if (x && x.rev !== rev)
    throw Error("Данные изменились. Обновите страницу и повторите.");
  settle(s, t);
  if (x) apply(s, x, t);
  const next = JSON.stringify(s),
    r = rev + Number(next !== body);
  if (r !== rev)
    db.prepare("UPDATE book SET rev=?,body=? WHERE id=1").run(r, next);
  return { ...s, rev: r, t };
}
setInterval(() => update(), 60000);
const types = {
  "/": "text/html",
  "/app.js": "text/javascript",
  "/core.js": "text/javascript",
  "/style.css": "text/css",
  "/sw.js": "text/javascript",
  "/icon.svg": "image/svg+xml",
  "/manifest.webmanifest": "application/manifest+json",
  "/192.png": "image/png",
  "/512.png": "image/png",
};
const server = http
  .createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    );
    const send = (status, obj) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    try {
      const path = req.url;
      if (Object.hasOwn(types, path)) {
        const file = readFileSync(
          "public" + (path === "/" ? "/index.html" : path),
        );
        res.writeHead(200, { "Content-Type": types[path] + "; charset=utf-8" });
        return res.end(file);
      }
      if (path != "/api") return send(404, {});
      if (req.headers["x-finplan"] !== "1") return send(403, {});
      let body = "";
      for await (const part of req.setEncoding("utf8")) {
        body += part;
        if (body.length > 10000) return send(413, {});
      }
      const x = body ? JSON.parse(body) : null;
      if (x?.key === token)
        res.setHeader(
          "Set-Cookie",
          "session=" +
            token +
            "; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000" +
            (req.headers["x-forwarded-proto"] === "https" ? "; Secure" : ""),
        );
      else if (
        !(req.headers.cookie || "").split("; ").includes("session=" + token)
      )
        return send(401, { error: "Введите ключ доступа" });
      send(200, update(x?.key === token ? null : x));
    } catch (e) {
      send(400, { error: e.message });
    }
  })
  .listen(process.env.PORT || 3080, process.env.HOST || "127.0.0.1", () =>
    console.log("Порт", server.address().port, "Ключ доступа:", token),
  );
