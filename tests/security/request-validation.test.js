import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { createServer } from "orbyte-server";

test("invalid requests close the connection before application dispatch", async (t) => {
  let calls = 0;
  const app = createServer({
    port: 0,
    logger: { info() {}, error() {} },
    limits: { maxBodyBytes: 8, maxFields: 4 },
  });
  app.use((_, res) => { calls++; res.empty(); });
  const { address } = await app.listen();
  t.after(() => app.close());

  const next = "GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n";
  for (const [headers, status] of [
    ["Connection: keep-alive, Content-Length", 400],
    ["Connection: TRANSFER-Encoding", 400],
    ["Connection: keep-alive\r\nConnection: host", 400],
    ["Content-Length: 0\r\nTransfer-Encoding: chunked", 400],
    ["Content-Length: 0\r\nContent-Length: 0", 400],
    ["Host: duplicate", 400],
    ["Content-Length : 0", 400],
    ["Content-Length: 9", 413],
    ["X: 1\r\nX: 2\r\nX: 3\r\nX: 4", 431],
    ["Expect: unsupported\r\nContent-Length: 1", 417],
    ["Expect: 100-continue\r\nContent-Length: 9", 413],
  ]) {
    const socket = createConnection({ host: address.address, port: address.port });
    socket.setTimeout(3000, () => socket.destroy(new Error("Test deadline")));
    socket.write("POST / HTTP/1.1\r\nHost: localhost\r\n" + headers + "\r\n\r\n" +
      (status === 417 ? "" : next));
    const wire = (await buffer(socket)).toString();
    assert.equal(wire.split(" ")[1], String(status), headers);
    assert.match(wire, /\r\nConnection: close\r\n/i);
    assert.equal(wire.split("HTTP/1.1").length, 2);
    assert.equal(calls, 0);
  }
});
