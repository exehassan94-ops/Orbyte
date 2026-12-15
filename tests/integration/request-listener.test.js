import assert from "node:assert/strict";
import { once } from "node:events";
import { createConnection } from "node:net";
import { test } from "node:test";
import { listenRequests } from "../../src/http/request-listener.js";

const get = (path) => "GET " + path + " HTTP/1.1\r\nHost: localhost\r\n\r\n";
const post = "POST /upload HTTP/1.1\r\nHost: localhost\r\n";

async function setup(t, onRequest) {
  const errors = [];
  const server = await listenRequests({
    port: 0,
    shutdownTimeoutMs: 100,
    logger: { info() {}, error: (...args) => errors.push(args.at(-1)) },
    onRequest,
  });
  t.after(() => server.close());

  async function connect() {
    const socket = createConnection({ host: "127.0.0.1", port: server.address.port });
    t.after(() => socket.destroy());
    socket.setTimeout(3000, () => socket.destroy(new Error("Client timeout")));
    await once(socket, "connect");
    socket.resume();
    return socket;
  }
  return { connect, errors };
}

test("persistent socket dispatches pipelined requests serially and stops at close", async (t) => {
  const seen = [];
  const { connect, errors } = await setup(t, async (request) => {
    seen.push(request.path);
    await new Promise((resolve) => setImmediate(resolve));
    seen.push(request.body.toString());
  });
  const client = await connect();
  const closed = once(client, "close");
  client.write(post + "Content-Length: 2\r\n\r\nhi" +
    post + "Transfer-Encoding: chunked\r\n\r\n2\r\nok\r\n0\r\n\r\n" +
    "GET /last HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n" + get("/ignored"));
  await closed;
  assert.deepEqual(seen, ["/upload", "hi", "/upload", "ok", "/last", ""]);
  assert.deepEqual(errors, []);
});

test("two clients can interleave partial messages and reuse a socket", { timeout: 6000 }, async (t) => {
  const seen = [];
  const first = Promise.withResolvers();
  const { connect, errors } = await setup(t, (request) => {
    seen.push(request.path + request.body.toString());
    if (seen.length === 1) first.resolve();
  });
  const a = await connect();
  const b = await connect();
  a.write(post + "Content-Length: 3\r\n\r\nab");
  b.write(get("/one"));
  await first.promise;
  const ended = once(b, "end");
  b.end(get("/two"));
  await ended;
  const done = once(a, "end");
  a.end("c");
  await done;
  assert.deepEqual(seen, ["/one", "/two", "/uploadabc"]);
  assert.deepEqual(errors, []);
});

test("a malformed stream closes without dispatching later bytes or affecting peers", async (t) => {
  const seen = [];
  const { connect, errors } = await setup(t, (request) => seen.push(request.path));
  const bad = await connect();
  const good = await connect();
  const closed = once(bad, "close");
  bad.write(get("/valid") + "GET / HTTP/1.1\r\n\r\n" + get("/ignored"));
  await closed;
  const done = once(good, "end");
  good.end(get("/healthy"));
  await done;
  assert.deepEqual(seen, ["/valid", "/healthy"]);
  assert.deepEqual(errors, ["MISSING_HOST"]);
});
