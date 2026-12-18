import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { buffer } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "orbyte-server";

const seconds = Number(process.argv[2] ?? 60);
assert.ok(Number.isSafeInteger(seconds) && seconds >= 10);
const app = createServer({ port: 0, host: "127.0.0.1", logger: { info() {}, error: console.error } });
app.get("/", (_, res) => res.status(204).empty());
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
  short.write(request + "Connection: close\r\n\r\n");
  assert.match((await buffer(short)).toString(), /^HTTP\/1\.1 204 /);
}

function sample() {
  global.gc();
  const { heapUsed, arrayBuffers, rss } = process.memoryUsage();
  return { heapUsed, arrayBuffers, rss };
}
try {
  for (let i = 0; i < 20; i++) await cycle();
  const before = sample();
  const start = performance.now();
  let rounds = 0;
  while (performance.now() - start < seconds * 1000) {
    await cycle();
    rounds++;
    await delay(25);
  }
  const after = sample();
  console.log({ seconds, rounds, before, after });
  for (const key of ["heapUsed", "arrayBuffers"]) {
    assert.ok(after[key] - before[key] < 16 * 1024 ** 2, key + " grew by 16 MiB or more");
  }
} finally {
  for (const socket of clients) socket.destroy();
  await app.close();
  assert.equal(server.activeConnections, 0);
}
