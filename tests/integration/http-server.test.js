import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createConnection } from "node:net";
import { buffer } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { listenHttp } from "../../src/http/http-server.js";

const get = "GET / HTTP/1.1\r\nHost: localhost\r\n\r\n";
const last = "GET /last HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n";

async function setup(t, onRequest, limits) {
  const server = await listenHttp({
    port: 0, shutdownTimeoutMs: 100, limits, onRequest,
    logger: { info() {}, error() {} },
  });
  t.after(() => server.close());
  return async function connect() {
    const socket = createConnection({ host: "127.0.0.1", port: server.address.port });
    t.after(() => socket.destroy());
    socket.setTimeout(5000, () => socket.destroy(new Error("Response timeout")));
    await once(socket, "connect");
    return socket;
  };
}

function normalize(wire) {
  return wire.toString("latin1").replace(/Date: [^\r\n]+\r\n/g, "");
}

test("one leading CRLF and a waiting Expect client work with both body formats", async t => {
  const connect = await setup(t, (req, res) => res.text(req.body.toString()));
  for (const [header, data] of [["Content-Length: 2", "ok"], ["Transfer-Encoding: chunked", "2\r\nok\r\n0\r\n\r\n"]]) {
    const socket = await connect();
    socket.write("\r");
    socket.write("\nPOST / HTTP/1.1\r\nHost: localhost\r\nExpect: 100-Continue\r\nConnection: close\r\n" + header + "\r\n\r\n");
    let interim = "";
    while (!interim.includes("\r\n\r\n")) interim += (await once(socket, "data"))[0];
    assert.equal(interim, "HTTP/1.1 100 Continue\r\n\r\n");
    socket.pause();
    socket.write(data);
    assert.match((await buffer(socket)).toString(), /^HTTP\/1\.1 200 [\s\S]*\r\n\r\nok$/);
  }
});

test("an empty body does not trigger Continue and a second blank line is rejected", async t => {
  const connect = await setup(t, (_, res) => res.empty());
  const empty = await connect();
  empty.write("POST / HTTP/1.1\r\nHost: localhost\r\nExpect: 100-continue\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
  assert.match((await buffer(empty)).toString(), /^HTTP\/1\.1 204 /);
  const repeated = await connect();
  repeated.write("\r\n\r\n" + last);
  assert.match((await buffer(repeated)).toString(), /^HTTP\/1\.1 400 /);
});

test("small chunks fit the full decoded body limit", async t => {
  const connect = await setup(t, (req, res) => res.text(String(req.body.length)));
  for (const [size, count] of [["40", 10240], ["0040", 10240], ["40", 16384]]) {
    const socket = await connect();
    socket.write("POST / HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n" +
      (size + "\r\n" + "x".repeat(64) + "\r\n").repeat(count) + "0\r\n\r\n");
    const wire = (await buffer(socket)).toString();
    assert.match(wire, /^HTTP\/1\.1 200 /);
    assert.equal(wire.split("\r\n\r\n")[1], String(count * 64));
  }
});

test("serializes async pipelined replies in order and stops at client close", async (t) => {
  const seen = [];
  const connect = await setup(t, async (request, reply) => {
    seen.push(request.path);
    if (request.path === "/") {
      await delay(15);
      return reply.text("first");
    }
    reply.json({ ok: true }, { close: false });
  });
  const client = await connect();
  client.write(get + last + get);
  assert.equal(normalize(await buffer(client)),
    "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: 5\r\n\r\nfirst" +
    'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{"ok":true}');
  assert.deepEqual(seen, ["/", "/last"]);
});

test("HEAD suppresses the payload and server close ends dispatch", async (t) => {
  const connect = await setup(t, (_, reply) => reply.html("café", { close: true }));
  const client = await connect();
  client.write(get.replace("GET", "HEAD") + get);
  assert.equal(normalize(await buffer(client)),
    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: 5\r\nConnection: close\r\n\r\n");
});

test("a half-closed client still receives a delayed response to a chunked request", async (t) => {
  const connect = await setup(t, async (request, reply) => {
    await delay(20);
    reply.binary(request.body);
  });
  const client = await connect();
  client.end("POST / HTTP/1.1\r\nHost: local\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nhi\r\n0\r\n\r\n");
  assert.match(normalize(await buffer(client)), /Content-Length: 2\r\n\r\nhi$/);
});

test("a persistent client can wait for a reply before sending more", async (t) => {
  const connect = await setup(t, (_, reply) => reply.empty());
  const client = await connect();
  client.write(get);
  let first = "";
  for await (const part of client.iterator({ destroyOnReturn: false })) {
    first += part.toString();
    if (first.includes("\r\n\r\n")) break;
  }
  assert.equal(normalize(first), "HTTP/1.1 204 No Content\r\n\r\n");
  client.write(last);
  assert.equal(normalize(await buffer(client)), "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n");
});

test("basic server example returns HTML over TCP", { timeout: 10000 }, async (t) => {
  const server = spawn(process.execPath, ["server.js", "0"], {
    cwd: new URL("../../examples/basic-server/", import.meta.url),
    windowsHide: true, timeout: 9000,
  });
  t.after(() => server.kill());
  const lines = createInterface({ input: server.stdout });
  const { value } = await lines[Symbol.asyncIterator]().next();
  assert.match(value, /Listening on 127\.0\.0\.1:\d+$/);
  const client = createConnection({ host: "127.0.0.1", port: Number(value.split(":").at(-1)) });
  t.after(() => client.destroy());
  client.write(last);
  const response = normalize(await buffer(client));
  assert.match(response, /^HTTP\/1\.1 200 OK\r\nContent-Type: text\/html/);
  assert.match(response, /<h1>Welcome to Orbyte!<\/h1>/);
});

test("slow reader receives a large binary response intact before the next response", async (t) => {
  const bytes = Buffer.alloc(4 * 1024 * 1024, 0xff);
  const connect = await setup(t, (request, reply) =>
    request.path === "/" ? reply.binary(bytes) : reply.empty());
  const client = await connect();
  client.write(get + last);
  await delay(30);
  const wire = await buffer(client);
  const start = wire.indexOf("\r\n\r\n") + 4;
  assert.ok(wire.subarray(start, start + bytes.length).equals(bytes));
  assert.equal(normalize(wire.subarray(start + bytes.length)),
    "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n");
});

test("malformed, oversized and incomplete requests get a final error and close", async (t) => {
  let calls = 0;
  const connect = await setup(t, () => calls++, { maxBodyBytes: 1, maxFields: 2 });
  for (const [message, status] of [
    ["GET / HTTP/1.1\r\n\r\n" + get, 400],
    [get.replace("1.1", "2.0"), 505],
    [get.slice(0, -2) + "Content-Length: 2\r\n\r\n", 413],
    [get.slice(0, -2) + "X: a\r\nY: b\r\n\r\n", 431],
    [get.slice(0, -2) + "Content-Length: 1\r\n\r\n", 400],
  ]) {
    const client = await connect();
    client.end(message);
    const wire = normalize(await buffer(client));
    assert.ok(wire.startsWith("HTTP/1.1 " + status + " "), wire);
    assert.ok(wire.endsWith("Content-Length: 0\r\nConnection: close\r\n\r\n"));
  }
  assert.equal(calls, 0);
});

test("handler errors, missing replies and double replies produce one generic 500", async (t) => {
  const connect = await setup(t, (request, reply) => {
    if (request.path === "/throw") throw new Error("private detail");
    if (request.path === "/twice") {
      reply.text("first");
      reply.empty();
    }
  });
  for (const path of ["/throw", "/missing", "/twice"]) {
    const client = await connect();
    client.write(get.replace("/", path));
    assert.equal(normalize(await buffer(client)),
      "HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
  }
});
