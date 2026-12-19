import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { buffer } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "orbyte-server";

const seconds = Number(process.argv[2] ?? 60);
assert.ok(Number.isSafeInteger(seconds) && seconds >= 10);
const app = createServer({ port: 0, host: "127.0.0.1", logger: { info() {}, error: console.error } });
app.get("/", (_, res) => res.status(204).empty());
const payload = Buffer.alloc(64 * 1024, 97);
async function* chunks() {
  yield payload.subarray(0, 32768);
  yield payload.subarray(32768);
}
app.get("/download", (_, res) => res.stream(chunks(), { length: payload.length }));
const server = await app.listen();
const timed = () => createConnection({ host: "127.0.0.1", port: server.address.port })
  .setTimeout(5000, function () { this.destroy(new Error("Stalled client")); });
const request = "GET / HTTP/1.1\r\nHost: local\r\n";
const clients = Array.from({ length: 48 }, timed);
const readers = clients.map(socket => socket[Symbol.asyncIterator]());
async function cycle() {
  await Promise.all(clients.map(async (socket, index) => {
    socket.write(request + "\r\n");
    let reply = "";
    while (!reply.endsWith("\r\n\r\n")) {
      const { value, done } = await readers[index].next();
      assert.equal(done, false);
      reply += value;
      assert.ok(reply.length < 4096);
    }
    assert.match(reply, /^HTTP\/1\.1 204 /);
  }));
  const short = timed();
  short.write("GET /download HTTP/1.1\r\nHost: local\r\nConnection: close\r\n\r\n");
  const wire = await buffer(short);
  const split = wire.indexOf("\r\n\r\n");
  assert.ok(split > 0);
  assert.match(wire.toString("ascii", 0, split), /^HTTP\/1\.1 200 /);
  assert.ok(wire.subarray(split + 4).equals(payload), "Incomplete or incorrect stream");
}

function sample(elapsedMs, rounds) {
  // A second collection updates V8's external allocation counters.
  global.gc();
  global.gc();
  const { heapUsed, arrayBuffers, external, rss } = process.memoryUsage();
  const usage = { heapUsed, arrayBuffers, external, rss };
  console.log(JSON.stringify({ elapsedMs: Math.round(elapsedMs), rounds,
    connections: server.activeConnections, ...usage }));
  // The last short connection may still be waiting for its close event.
  assert.ok(server.activeConnections >= clients.length && server.activeConnections <= clients.length + 1);
  return usage;
}
try {
  for (let i = 0; i < 20; i++) await cycle();
  const before = sample(0, 0);
  const start = performance.now();
  const interval = Math.min(15000, seconds * 250);
  let checkpoint = interval;
  let rounds = 0;
  while (true) {
    await cycle();
    rounds++;
    await delay(25);
    const elapsed = performance.now() - start;
    const finished = elapsed >= seconds * 1000;
    if (!finished && elapsed < checkpoint) continue;
    const after = sample(elapsed, rounds);
    for (const key of ["heapUsed", "arrayBuffers", "external"]) {
      assert.ok(after[key] - before[key] < 16 * 1024 ** 2, key + " grew by 16 MiB or more");
    }
    if (finished) break;
    checkpoint += interval;
  }
} finally {
  for (const socket of clients) socket.destroy();
  await app.close();
  assert.equal(server.activeConnections, 0);
}
