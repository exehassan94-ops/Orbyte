import assert from "node:assert/strict";
import { once } from "node:events";
import { Socket, createConnection } from "node:net";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "orbyte-server";
import { createLifecycle } from "../../src/http/connection-lifecycle.js";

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
