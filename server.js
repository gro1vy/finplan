import http from "node:http";
import { connect } from "./storage.js";

import { readFileSync } from "node:fs";
import { settle, apply } from "./public/core.js";
const { read, save, token } = await connect();
const today = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: process.env.TZ || "Asia/Tomsk",
  }).format(new Date());
async function update(x) {
  const { body, rev } = await read(),
    s = JSON.parse(body),
    t = today();
  if (x && x.rev !== rev)
    throw Error("Данные изменились. Обновите страницу и повторите.");
  settle(s, t);
  if (x) apply(s, x, t);
  const next = JSON.stringify(s),
    r = rev + Number(next !== body);
  if (r !== rev && !(await save(next, rev)))
    throw Error("Данные изменились. Обновите страницу и повторите.");
  return { ...s, rev: r, t };
}
setInterval(
  () =>
    update().catch((e) => console.error("Не удалось обновить данные", e.code)),
  60000,
);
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
      if (path === "/health") {
        await read();
        return send(200, { ok: true });
      }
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
      send(200, await update(x?.key === token ? null : x));
    } catch (e) {
      if (e.code) return send(503, { error: "База временно недоступна" });
      send(400, { error: e.message });
    }
  })
  .listen(process.env.PORT || 3080, process.env.HOST || "127.0.0.1", () =>
    process.env.PGHOST
      ? console.log("Порт", server.address().port)
      : console.log("Порт", server.address().port, "Ключ доступа:", token),
  );
