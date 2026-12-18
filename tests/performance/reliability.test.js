import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { once } from "node:events";
import { buffer } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { listenHttp } from "../../src/http/http-server.js";
import { RequestParser } from "../../src/http/parser/request-parser.js";

test("fragmented lines grow up to exact limits and preserve the next request", () => {
  const path = "/" + "a".repeat(3000);
  const value = "b".repeat(7100);
  const line = "GET " + path + " HTTP/1.1\r\n";
  const headers = "Host: local\r\nX-Long: " + value + "\r\nX-Short: ok\r\n\r\n";
  const next = "GET / HTTP/1.1\r\nHost: local\r\n\r\n";
  const parser = new RequestParser({ maxLineBytes: line.length, maxHeaderBytes: headers.length });
  for (const byte of Buffer.from((line + headers).slice(0, -1))) {
    assert.equal(parser.push(Buffer.of(byte)), null);
  }
  const { request, remainder } = parser.push(Buffer.from("\n" + next));
  assert.equal(request.path, path);
  assert.deepEqual(request.headers.get("x-long"), [value]);
  assert.deepEqual(request.headers.get("x-short"), ["ok"]);
  assert.equal(parser.push(remainder).request.path, "/");
  const input = Buffer.from(line + headers);
  assert.throws(() => new RequestParser({ maxLineBytes: line.length - 1 }).push(input), /LINE_TOO_LONG/);
  assert.throws(() => new RequestParser({ maxHeaderBytes: headers.length - 1 }).push(input), /HEADERS_TOO_LARGE/);
});

const get = "GET / HTTP/1.1\r\nHost: local\r\n\r\n";

test("a reset during buffered writes releases capacity without continuing the pipeline", { timeout: 8000 }, async t => {
  const calls = [];
  const cancelled = Promise.withResolvers();
  const connect = await start(t, {
    writeTimeoutMs: 0,
    onRequest(req, res) {
      calls.push(req.path);
      if (req.path === "/") {
        req.signal.addEventListener("abort", () => cancelled.resolve(req.signal.reason), { once: true });
        return res.binary(Buffer.alloc(16 * 1024 * 1024));
      }
      res.text("ok", { close: true });
    },
  });
  const slow = connect();
  slow.write(get + get.replace("GET / ", "GET /ignored "));
  await once(slow, "data");
  slow.resetAndDestroy();
  await once(slow, "close");
  assert.ok(await cancelled.promise instanceof Error);
  const healthy = connect();
  healthy.write(get.replace("GET / ", "GET /healthy "));
  assert.match((await buffer(healthy)).toString(), /ok$/);
  assert.deepEqual(calls, ["/", "/healthy"]);
});

test("large buffered writes preserve binary boundaries and the next reply", async t => {
  const data = Buffer.alloc(4 * 65536 + 37);
  for (let i = 0; i < data.length; i++) data[i] = i % 251;
  const connect = await start(t, {
    onRequest(req, res) {
      if (req.path === "/") return res.binary(data);
      res.text("done", { close: true });
    },
  });
  const socket = connect();
  socket.write(get + get.replace("GET / ", "GET /next "));
  const wire = await buffer(socket);
  const startBody = wire.indexOf("\r\n\r\n") + 4;
  assert.ok(startBody > 3);
  assert.ok(wire.subarray(0, startBody).includes("Content-Length: " + data.length + "\r\n"));
  assert.deepEqual(wire.subarray(startBody, startBody + data.length), data);
  assert.match(wire.subarray(startBody + data.length).toString(), /^HTTP\/1\.1 200 .*done$/s);
});

test("a stalled buffered response expires without running the queued handler", { timeout: 8000 }, async t => {
  const calls = [];
  const server = await listenHttp({
    port: 0, writeTimeoutMs: 150, shutdownTimeoutMs: 200, logger: { info() {}, error() {} },
    onRequest(req, res) {
      calls.push(req.path);
      if (req.path === "/") return res.binary(Buffer.alloc(16 * 1024 * 1024));
      res.empty();
    },
  });
  t.after(() => server.close());
  const peer = createConnection({ host: server.address.address, port: server.address.port });
  t.after(() => peer.destroy());
  peer.on("error", error => assert.equal(error.code, "ECONNRESET"));
  peer.write(get + get.replace("GET / ", "GET /unused "));
  for (let i = 0; i < 150 && (!calls.length || server.activeConnections); i++) await delay(25);
  assert.deepEqual(calls, ["/"]);
  assert.equal(server.activeConnections, 0);
});

async function start(t, options) {
  const server = await listenHttp({
    port: 0, shutdownTimeoutMs: 200, logger: { info() {}, error() {} }, ...options,
  });
  t.after(() => server.close());
  return function connect() {
    const socket = createConnection({ host: server.address.address, port: server.address.port });
    t.after(() => socket.destroy());
    return socket;
  };
}

test("stalled file writes release handles while another client completes", { timeout: 6000 }, async (t) => {
  let reads = 0;
  let closes = 0;
  const started = Promise.withResolvers();
  const connect = await start(t, {
    writeTimeoutMs: 150,
    onRequest(req, res) {
      if (req.path === "/") return res.text("ok");
      res.file({
        async read(bytes) {
          started.resolve();
          reads++;
          return { bytesRead: bytes.length };
        },
        async close() { closes++; },
      }, 128 * 1024 * 1024);
    },
  });
  const stalled = connect();
  stalled.on("error", (error) => assert.equal(error.code, "ECONNRESET"));
  stalled.write(get.replace("GET / ", "GET /file "));
  await started.promise;
  const healthy = connect();
  healthy.write(get.replace("Host:", "Connection: close\r\nHost:"));
  assert.match((await buffer(healthy)).toString(), /\r\n\r\nok$/);
  for (let i = 0; !closes && i < 100; i++) await delay(25);
  assert.equal(closes, 1);
  assert.ok(reads < 2048);
});

test("concurrent keep-alive clients get ordered replies up to the configured cap", { timeout: 6000 }, async (t) => {
  const connect = await start(t, {
    maxRequestsPerConnection: 16,
    onRequest(req, res) { res.text(req.path); },
  });
  await Promise.all(Array.from({ length: 24 }, async (_, id) => {
    const client = connect();
    const paths = Array.from({ length: 17 }, (_, n) => "/" + id + "/" + n);
    client.write(paths.map((path) => get.replace("/", path)).join(""));
    const responses = (await buffer(client)).toString().split("HTTP/1.1 200 OK\r\n").slice(1);
    assert.deepEqual(responses.map((reply) => reply.split("\r\n\r\n")[1]), paths.slice(0, 16));
    assert.match(responses.at(-1), /Connection: close\r\n/);
  }));
});
