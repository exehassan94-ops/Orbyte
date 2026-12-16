import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createConnection } from "node:net";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { createServer } from "orbyte-server";

const limit = 1024 * 1024;
const body = Buffer.alloc(limit);
for (let i = 0; i < limit; i++) body[i] = i % 251;
const digest = (data) => createHash("sha256").update(data).digest("hex");
const post = "POST /upload HTTP/1.1\r\nHost: local\r\n";
const next = "GET /ready HTTP/1.1\r\nHost: local\r\nConnection: close\r\n\r\n";

test("default upload boundary preserves binary data, framing and cleanup", { timeout: 15000 }, async (t) => {
  const app = createServer({ port: 0, logger: { info() {}, error() {} } });
  let uploads = 0;
  app.post("/upload", (req, res) => {
    uploads++;
    res.text(digest(req.body));
  });
  app.get("/ready", (_, res) => res.text("ready"));
  const server = await app.listen();
  t.after(() => app.close());

  async function send(...parts) {
    const socket = createConnection({ host: "127.0.0.1", port: server.address.port });
    socket.setTimeout(5000, () => socket.destroy(new Error("Upload timeout")));
    try {
      for (const part of parts) socket.write(part);
      return (await buffer(socket)).toString();
    } finally {
      socket.destroy();
    }
  }

  const fixed = post + "Content-Length: " + limit + "\r\n\r\n";
  const chunked = post + "Transfer-Encoding: chunked\r\n\r\n";
  const half = limit / 2;
  const size = half.toString(16) + "\r\n";
  const chunks = [chunked, size, body.subarray(0, half), "\r\n", size, body.subarray(half), "\r\n"];
  const replies = await Promise.all([
    send(fixed, body, next),
    send(...chunks, "0\r\n\r\n", next),
  ]);
  for (const wire of replies) {
    assert.match(wire, /^HTTP\/1\.1 200 /);
    assert.ok(wire.includes("\r\n\r\n" + digest(body) + "HTTP/1.1 200 "));
    assert.ok(wire.endsWith("\r\n\r\nready"));
  }
  for (const wire of [
    await send(post + "Content-Length: " + (limit + 1) + "\r\n\r\n"),
    await send(...chunks, "1\r\n"),
  ]) {
    assert.match(wire, /^HTTP\/1\.1 413 /);
    assert.match(wire, /\r\nConnection: close\r\n/);
  }
  assert.equal(uploads, 2);
  await app.close();
  assert.equal(server.activeConnections, 0);
});
