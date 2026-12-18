import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
test(
  "Вход, синхронизация, конфликт версий и перезапуск",
  { timeout: 15000 },
  async (ctx) => {
    const cwd = mkdtempSync(join(tmpdir(), "rovno-test-"));
    let child, url;
    ctx.after(() => {
      child?.kill();
      rmSync(cwd, { recursive: true, force: true });
    });
    async function launch() {
      child = spawn(process.execPath, [resolve("server.js")], {
        cwd,
        env: { ...process.env, PGHOST: "", PORT: "0", HOST: "127.0.0.1" },
      });
      const [line] = await Promise.race([
        once(child.stdout, "data"),
        once(child, "exit").then(() => {
          throw Error("Сервер остановлен");
        }),
      ]);
      url = "http://127.0.0.1:" + String(line).split(" ")[1] + "/api";
      return String(line).trim().split(" ").at(-1);
    }
    const request = (cookie = "", x) =>
      fetch(url, {
        method: x ? "POST" : "GET",
        headers: { cookie, "X-Finplan": "1" },
        body: JSON.stringify(x),
      });
    const key = await launch();
    assert.equal((await request()).status, 401);
    const login = async () =>
      (await request("", { key })).headers.get("set-cookie").split(";")[0];
    const a = await login(),
      b = await login();
    const op = {
      kind: "account",
      label: "Карта",
      type: "plain",
      amount: 12345,
      rev: (await (await request(a)).json()).rev,
    };
    assert.equal((await request(a, op)).status, 200);
    assert.equal((await request(b, { ...op, label: "Другое" })).status, 400);
    const state = await (await request(b)).json();
    assert.equal(state.accounts[0].balance, 12345);
    child.kill();
    await once(child, "exit");
    assert.equal(await launch(), key);
    assert.deepEqual(await (await request(a)).json(), state);
  },
);
