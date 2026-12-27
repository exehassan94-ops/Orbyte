import { listen, message } from "../conformance/wire.js";
import { buffer } from "node:stream/consumers";
import assert from "node:assert/strict";
import { once } from "node:events";
import { open } from "node:fs/promises";
import { Socket, createConnection } from "node:net";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "orbyte-server";
import { createLifecycle } from "../../src/http/connection-lifecycle.js";

test("repeated forced shutdown waits for the prepared file and cancels the handler", { timeout: 8000 }, async t => {
  const app = createServer({ port: 0, shutdownTimeoutMs: 60, handlerTimeoutMs: 0,
    logger: { info() {}, error() {} } });
  const ready = Promise.withResolvers();
  app.get("/", async (req, res) => {
    const file = await open(new URL(import.meta.url));
    res.file(file, 1);
    ready.resolve({ file, signal: req.signal });
    await once(req.signal, "abort");
  });
  const server = await app.listen();
  t.after(() => app.close());
  const client = createConnection({ host: server.address.address, port: server.address.port });
  t.after(() => client.destroy());
  client.write("GET / HTTP/1.1\r\nHost: local\r\n\r\n");
  const { file, signal } = await ready.promise;
  await Promise.all([app.close(), server.close(), app.close()]);
  assert.equal(signal.aborted, true);
  assert.equal(server.activeConnections, 0);
  assert.equal(file.fd, -1);
  await server.close();
});

test("terminal state cannot be rearmed and error writes retire the read deadline", async t => {
  const socket = new Socket();
  t.after(() => socket.destroy());
  const connection = createLifecycle({ idleTimeoutMs: 25, requestTimeoutMs: 25 }).track(socket);
  assert.equal(connection.state, "connected");
  connection.idle();
  connection.receiving();
  assert.equal(connection.state, "headers");
  connection.body();
  connection.receiving();
  assert.equal(connection.state, "body");
  connection.writing();
  await delay(70);
  assert.equal(connection.state, "writing");
  assert.equal(socket.destroyed, false);
  connection.receiving();
  connection.processing();
  connection.writing();
  connection.idle();
  connection.closing();
  connection.closing();
  const closed = once(socket, "close");
  socket.destroy();
  await closed;
  connection.idle();
  connection.receiving();
  assert.equal(connection.state, "closed");
  assert.ok(connection.expired);
});

test("disconnects during partial headers and uploads release all tracked sockets", { timeout: 8000 }, async t => {
  const app = createServer({ port: 0, logger: { info() {}, error() {} } });
  let calls = 0;
  app.use((_, res) => { calls++; res.empty(); });
  const server = await app.listen();
  t.after(() => app.close());
  const clients = Array.from({ length: 12 }, () =>
    createConnection({ host: server.address.address, port: server.address.port }));
  t.after(() => clients.forEach(socket => socket.destroy()));
  await Promise.all(clients.map(socket => once(socket, "connect")));
  for (const [i, socket] of clients.entries()) {
    socket.write("POST / HTTP/1.1\r\nHost: local\r\n" + (i % 2 ? "Content-Length: 3\r\n\r\nx" : "X:"));
  }
  for (let i = 0; i < 100 && server.activeConnections < clients.length; i++) await delay(10);
  assert.equal(server.activeConnections, clients.length);
  for (const socket of clients) socket.resetAndDestroy();
  for (let i = 0; i < 100 && server.activeConnections; i++) await delay(10);
  assert.equal(server.activeConnections, 0);
  assert.equal(calls, 0);
});

test("phase deadlines apply independently to headers and both upload modes", async t => {
  for (const streamBodies of [false, true]) {
    const phases = [];
    const { exchange } = await listen(t, app => {
      app.post("/", async (req, res) => {
        if (req.stream) await buffer(req.stream);
        res.text("done");
      });
    }, { streamBodies, requestTimeoutMs: 0, headerTimeoutMs: 100, bodyTimeoutMs: 150,
      onEvent(event) { if (event.type === "timeout") phases.push(event.phase); } });
    assert.match(await exchange("POST / HTTP/1.1\r\nHost: "), /^HTTP\/1.1 408 /);
    assert.match(await exchange(message("POST /", "Content-Length: 3\r\n", "a")), /^HTTP\/1.1 408 /);
    assert.deepEqual(phases, ["headers", "body"]);
  }
});
