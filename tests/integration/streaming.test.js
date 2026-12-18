import assert from "node:assert/strict";
import { once } from "node:events";
import { buffer } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { createServer, json } from "orbyte-server";
import { listen, message } from "../conformance/wire.js";

const options = { streamBodies: true };
const head = "POST / HTTP/1.1\r\nHost: local\r\n";
const chunked = "Transfer-Encoding: chunked\r\n";
const expect = "Expect: 100-continue\r\n";

test("concurrent paused uploads bound queued bytes and resume without loss", { timeout: 15000 }, async t => {
  const size = 1024 * 1024 + 17;
  const { exchange } = await listen(t, app => app.post("/", async (req, res) => {
    let count = 0;
    for await (const part of req.stream) {
      if (!count) {
        await delay(25);
        assert.ok(req.stream.readableLength <= 65536);
        assert.equal(req.body, undefined);
      }
      assert.ok(part.every(byte => byte === 97));
      count += part.length;
    }
    res.text(String(count));
  }), { ...options, limits: { maxBodyBytes: size } });
  const wire = message("POST /", "Content-Length: " + size + "\r\n", "a".repeat(size));
  await Promise.all(Array.from({ length: 8 }, async () => {
    const result = await exchange(wire);
    assert.ok(result.endsWith("\r\n\r\n" + size));
  }));
});

test("a handler deadline interrupts a pending streaming read", async t => {
  const { exchange } = await listen(t, app => app.post("/", async (req, res) => {
    await buffer(req.stream);
    res.empty();
  }), { ...options, handlerTimeoutMs: 100, requestTimeoutMs: 0 });
  assert.match(await exchange(head + "Content-Length: 10\r\n\r\nx"), /^HTTP\/1.1 503 .*Connection: close\r\n\r\n$/s);
});

test("streaming is strictly opt-in and early rejection skips Continue and closes", async t => {
  assert.throws(() => createServer({ streamBodies: 1 }), TypeError);
  const { exchange } = await listen(t, app => app.use((req, res) => {
    res.text(req.stream && req.body === undefined ? "rejected" : "unexpected", { status: 403 });
  }), options);
  const wire = await exchange(head + expect + "Content-Length: 200\r\n\r\n");
  assert.match(wire, /^HTTP\/1.1 403 .*Connection: close\r\n\r\nrejected$/s);
});

test("middleware reads before the final byte and retains pipelined framing", async t => {
  const first = Promise.withResolvers();
  const { connect } = await listen(t, app => app.post("/", async (req, res) => {
    let total = 0;
    for await (const bytes of req.stream) {
      total += bytes.length;
      first.resolve(total);
    }
    res.text(String(total));
  }).get("/", (_, res) => res.text("last")), options);
  const socket = connect();
  socket.write(head + expect + "Content-Length: 5\r\n\r\n");
  const [interim] = await once(socket, "data");
  assert.equal(interim.toString(), "HTTP/1.1 100 Continue\r\n\r\n");
  socket.pause();
  socket.write("ab");
  assert.equal(await Promise.race([first.promise, once(socket, "close")]), 2);
  socket.end("cde" + message("GET /"));
  assert.match((await buffer(socket)).toString(), /\r\n\r\n5HTTP\/1.1 200 .*last$/s);
});

test("decoded chunks, trailers and next request stay separate", async t => {
  const { exchange } = await listen(t, app => app.post("/", async (req, res) => {
    const bytes = await buffer(req.stream);
    res.text(bytes.toString() + req.trailers.get("x-end")[0]);
  }).get("/", (_, res) => res.text("last")), options);
  const input = head + chunked + "\r\n1\r\na\r\n2\r\nbc\r\n0\r\nX-End: yes\r\n\r\n";
  assert.match(await exchange(input + message("GET /")), /abcyesHTTP\/1.1 200 .*last$/s);
});

test("streaming enforces framing errors, EOF and total body limits before success", async t => {
  const { exchange } = await listen(t, app => app.post("/", async (req, res) => {
    await buffer(req.stream);
    res.text("accepted");
  }), { ...options, limits: { maxBodyBytes: 3 } });
  for (const [input, status] of [
    [head + expect + "Content-Length: 4\r\n\r\n", 413],
    [head + chunked + "\r\n2\r\nab\r\n2\r\ncd\r\n0\r\n\r\n", 413],
    [head + chunked + "\r\n1\r\nx!\r\n", 400],
    [head + "Content-Length: 3\r\n\r\nab", 400],
  ]) {
    const wire = await exchange(input, true);
    assert.equal(Number(wire.split(" ")[1]), status);
    assert.match(wire, /Connection: close\r\n\r\n$/);
  }
});

test("JSON has a smaller independent limit and preserves raw bytes", async t => {
  const { exchange } = await listen(t, app => app.post("/", json({ limit: 2 }), (req, res) => {
    res.json([req.body, req.rawBody.toString()]);
  }), { ...options, limits: { maxBodyBytes: 10 } });
  const start = head + "Content-Type: application/json\r\n";
  assert.match(await exchange(start + expect + "Content-Length: 3\r\n\r\n"), /^HTTP\/1.1 413 /);
  assert.match(await exchange(start + chunked + "\r\n3\r\n123\r\n"), /^HTTP\/1.1 413 /);
  const input = start + "Connection: close\r\nContent-Length: 2\r\n\r\n{}";
  assert.match(await exchange(input), /\[{},"{}"\]$/);
});

test("request deadline stops a partial upload without completing it or expiring its peer", { timeout: 8000 }, async t => {
  const stopped = Promise.withResolvers();
  let completed = 0;
  const { exchange } = await listen(t, app => app.post("/", async (req, res) => {
    try {
      await buffer(req.stream);
      completed++;
      res.empty();
    } finally {
      stopped.resolve();
    }
  }).get("/", (_, res) => res.text("healthy")), { ...options, requestTimeoutMs: 150, handlerTimeoutMs: 0 });
  const wire = await exchange(head + chunked + "\r\n1\r\nx\r\n");
  assert.match(wire, /^HTTP\/1.1 408 /);
  await stopped.promise;
  assert.equal(completed, 0);
  assert.match(await exchange(message("GET /")), /healthy$/);
});

test("closing a reused connection does not abort a completed request", async t => {
  const signals = [];
  const { exchange } = await listen(t, app => app.get("/", (req, res) => {
    signals.push(req.signal);
    res.empty();
  }), options);
  await exchange("GET / HTTP/1.1\r\nHost: local\r\n\r\n" + message("GET /"));
  assert.equal(signals.length, 2);
  assert.notEqual(signals[0], signals[1]);
  assert.ok(signals.every(signal => !signal.aborted));
});

test("upload expiry and disconnect cancel unfinished consumers", { timeout: 8000 }, async t => {
  const entered = Promise.withResolvers();
  const aborted = Promise.withResolvers();
  const { connect, exchange } = await listen(t, app => app.post("/", async (req, res) => {
    req.signal.addEventListener("abort", () => aborted.resolve(), { once: true });
    entered.resolve();
    await buffer(req.stream);
    res.empty();
  }), { ...options, requestTimeoutMs: 300 });
  const partial = head + "Content-Length: 3\r\n\r\nx";
  const socket = connect();
  socket.write(partial);
  await entered.promise;
  socket.resetAndDestroy();
  await aborted.promise;
  const wire = await exchange(partial);
  assert.match(wire, /^HTTP\/1.1 408 /);
  assert.equal(wire.match(/HTTP\/1.1/g).length, 1);
});
