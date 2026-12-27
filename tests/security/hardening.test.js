import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStaticHandler } from "../../src/static/static-server.js";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { createServer } from "orbyte-server";
import { resolveConfig } from "../../src/core/config.js";

test("handler timeout has independent, validated settings", () => {
  assert.equal(resolveConfig().handlerTimeoutMs, 30000);
  assert.equal(resolveConfig({ env: { ORBYTE_HANDLER_TIMEOUT_MS: "90" } }).handlerTimeoutMs, 90);
  assert.equal(resolveConfig({ handlerTimeoutMs: 0 }).handlerTimeoutMs, 0);
  for (const handlerTimeoutMs of [-1, 2 ** 31, 1.5]) {
    assert.throws(() => resolveConfig({ handlerTimeoutMs }), RangeError);
  }
});

const get = (path) => "GET " + path + " HTTP/1.1\r\nHost: local\r\nConnection: close\r\n\r\n";

async function start(t, options, register) {
  const app = createServer({ port: 0, logger: { info() {}, error() {} }, ...options });
  register(app);
  const server = await app.listen();
  t.after(() => app.close());
  return async (input) => {
    const socket = createConnection({ host: "127.0.0.1", port: server.address.port });
    socket.setTimeout(3000, () => socket.destroy(new Error("Client timeout")));
    socket.write(input);
    return (await buffer(socket)).toString();
  };
}

test("throwing and rejecting transport loggers cannot interrupt requests or shutdown", async (t) => {
  const calls = [];
  const logger = {
    info(event) { calls.push(event); throw new Error("Unavailable log sink"); },
    async error(event, error) { calls.push(event, error); throw new Error("Unavailable log sink"); },
  };
  const send = await start(t, { logger, logConnections: true }, (app) => {
    app.get("/error", () => { throw new Error("Handler failed"); });
    app.get("/", (_, res) => res.text("ok"));
  });
  const wire = await send(get("/error"));
  assert.match(wire, /^HTTP\/1\.1 500 /);
  assert.doesNotMatch(wire, /Handler failed/);
  assert.match(calls.find(value => value instanceof Error).stack, /Error: Handler failed/);
  assert.match(await send(get("/")), /\r\n\r\nok$/);
  assert.ok(calls.includes("[Orbyte] Connected"));
  assert.ok(calls.includes("[Orbyte] Request handler failed"));
});

test("deadline aborts work, releases a prepared file and stops pipelining", async (t) => {
  let closes = 0;
  let healthy = 0;
  let signal;
  const gate = Promise.withResolvers();
  const finished = Promise.withResolvers();
  const send = await start(t, { handlerTimeoutMs: 80 }, (app) => {
    app.get("/slow", async (req, res) => {
      signal = req.signal;
      res.file({ async close() { closes++; } }, 0);
      await gate.promise;
      finished.resolve();
      throw new Error("Late rejection");
    });
    app.get("/", (_, res) => { healthy++; res.text("ok"); });
  });
  const wire = await send("GET /slow HTTP/1.1\r\nHost: local\r\n\r\n" + get("/"));
  assert.match(wire, /^HTTP\/1\.1 503 [\s\S]*Connection: close\r\n\r\n$/);
  assert.ok(signal.aborted);
  assert.equal(closes, 1);
  assert.equal(healthy, 0);
  gate.resolve();
  await finished.promise;
  assert.match(await send(get("/")), /\r\n\r\nok$/);
  assert.equal(closes, 1);
});

test("a disconnected client cancels handler work even with the deadline disabled", { timeout: 4000 }, async (t) => {
  const entered = Promise.withResolvers();
  const aborted = Promise.withResolvers();
  const app = createServer({ port: 0, handlerTimeoutMs: 0, logger: { info() {}, error() {} } });
  app.get("/", async (req, res) => {
    req.signal.addEventListener("abort", () => aborted.resolve(), { once: true });
    entered.resolve();
    await aborted.promise;
    res.text("late");
  });
  const server = await app.listen();
  t.after(() => app.close());
  const client = createConnection({ host: "127.0.0.1", port: server.address.port });
  client.write(get("/"));
  await entered.promise;
  client.resetAndDestroy();
  await aborted.promise;
});

test("static GET and HEAD refuse changed identities until a trusted reload", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "orbyte-identity-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "public");
  await mkdir(root);
  const asset = join(root, "asset.txt");
  await writeFile(asset, "first");
  const serve = await createStaticHandler(root);
  const send = await start(t, {}, (app) => app.use((req, res) => serve(req, res)));
  assert.match(await send(get("/asset.txt")), /first$/);
  await rename(asset, join(parent, "previous.txt"));
  await writeFile(asset, "other");
  await writeFile(join(root, "added.txt"), "new");
  for (const path of ["/asset.txt", "/added.txt"]) {
    for (const method of ["GET", "HEAD"]) {
      const wire = await send(get(path).replace("GET", method));
      assert.match(wire, /^HTTP\/1\.1 404 /);
      assert.ok(wire.endsWith("\r\n\r\n"));
    }
  }
  await serve.refresh();
  assert.match(await send(get("/added.txt")), /new$/);
  assert.match(await send(get("/asset.txt")), /other$/);
  await rename(root, join(parent, "previous-root"));
  await mkdir(root);
  await writeFile(asset, "third");
  assert.match(await send(get("/asset.txt")), /^HTTP\/1\.1 404 /);
});
