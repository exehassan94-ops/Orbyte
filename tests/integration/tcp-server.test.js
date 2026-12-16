import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { createConnection } from "node:net";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { listenTcp } from "../../src/transport/tcp-server.js";

async function start(t, options = {}) {
  const server = await listenTcp({
    port: 0,
    shutdownTimeoutMs: 500,
    logger: { info() {}, error: assert.fail },
    onConnection(socket) {
      socket.pipe(socket);
    },
    ...options,
  });
  t.after(() => server.close());
  return server;
}

async function connect(t, { address }) {
  const socket = createConnection({ host: address.address, port: address.port });
  t.after(() => socket.destroy());
  socket.setTimeout(3000, () => socket.destroy(new Error("Test client timed out")));
  await once(socket, "connect");
  return socket;
}

test("concurrent clients receive their own binary streams across writes", async (t) => {
  const server = await start(t);
  await Promise.all([0, 128, 255].map(async (byte) => {
    const client = await connect(t, server);
    const payload = Buffer.alloc(256 * 1024, byte);
    const reply = buffer(client);
    client.write(payload.subarray(0, 17));
    client.end(payload.subarray(17));
    assert.deepEqual(await reply, payload);
  }));
});

test("a failed bind rejects without affecting the existing listener", async (t) => {
  const server = await start(t);
  await assert.rejects(start(t, { port: server.address.port }), { code: "EADDRINUSE" });
  const client = await connect(t, server);
  client.end("ok");
  assert.equal((await buffer(client)).toString(), "ok");
});

test("shutdown allows an established client to finish and refuses new clients", async (t) => {
  const server = await start(t);
  const client = await connect(t, server);
  client.write("a");
  assert.equal((await once(client, "data"))[0].toString(), "a");
  assert.equal(server.activeConnections, 1);
  const closed = server.close();
  assert.equal(server.close(), closed);
  client.end("last");
  assert.equal((await buffer(client)).toString(), "last");
  await closed;
  assert.equal(server.activeConnections, 0);
  await assert.rejects(connect(t, server), { code: "ECONNREFUSED" });
});

test("shutdown releases idle clients at the deadline", async (t) => {
  const server = await start(t, { shutdownTimeoutMs: 30 });
  const client = await connect(t, server);
  client.write("a");
  await once(client, "data");
  const ended = buffer(client);
  await server.close();
  await ended;
  assert.equal(server.activeConnections, 0);
});

test("a handler failure closes only the affected connection", async (t) => {
  const errors = [];
  const server = await start(t, {
    logger: { info() {}, error: (...args) => errors.push(args) },
    async onConnection(socket) {
      if (!errors.length) throw new Error("handler failed");
      socket.end("healthy");
    },
  });
  assert.equal((await buffer(await connect(t, server))).length, 0);
  assert.equal(errors[0][0], "[Orbyte] Client error");
  assert.doesNotMatch(JSON.stringify(errors), /handler failed/);
  assert.equal((await buffer(await connect(t, server))).toString(), "healthy");
});

test("invalid configuration is rejected before listening", async (t) => {
  await assert.rejects(start(t, { port: -1 }), RangeError);
  await assert.rejects(start(t, { host: "" }), TypeError);
  await assert.rejects(start(t, { maxConnections: 0 }), RangeError);
  await assert.rejects(start(t, { shutdownTimeoutMs: -1 }), RangeError);
});

test("the example client verifies a UTF-8 echo from the example server", async (t) => {
  const cwd = new URL("../../examples/echo-server/", import.meta.url);
  const host = "127.0.0.1";
  const server = spawn(process.execPath, ["server.js", host, "0"], {
    cwd, windowsHide: true, timeout: 10000,
  });
  t.after(() => server.kill());
  const lines = createInterface({ input: server.stdout });
  const { value } = await lines[Symbol.asyncIterator]().next();
  assert.match(value, /Listening on 127\.0\.0\.1:\d+$/);
  const port = value.split(":").at(-1);
  const { stdout } = await promisify(execFile)(
    process.execPath, ["client.js", host, port, "Orbyte 🌍"], { cwd, windowsHide: true }
  );
  assert.equal(stdout.trim(), "Verified 11 bytes: Orbyte 🌍");
});
