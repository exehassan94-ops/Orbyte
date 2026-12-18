import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { createServer } from "orbyte-server";

async function start(t, setup, options = {}) {
  const app = createServer({ port: 0, logger: { info() {}, error() {} }, ...options });
  setup(app);
  const server = await app.listen();
  t.after(() => app.close());
  function connect() {
    const socket = createConnection({ host: "127.0.0.1", port: server.address.port });
    socket.setTimeout(3000, () => socket.destroy(new Error("Test deadline")));
    t.after(() => socket.destroy());
    return socket;
  }
  async function get(path, fields = "") {
    const socket = connect();
    socket.write("GET " + path + " HTTP/1.1\r\nHost: local\r\nConnection: close\r\n" + fields + "\r\n");
    return (await buffer(socket)).toString();
  }
  return { app, server, connect, get };
}

test("string ports bind TCP and expose numeric addresses after a rejected listen", async t => {
  const app = createServer({ port: "0", logger: { info() {}, error() {} } });
  t.after(() => app.close());
  app.get("/", (_, res) => res.text("ok"));
  await assert.rejects(app.listen("3000abc"), RangeError);
  for (const input of [undefined, "0"]) {
    let bound;
    const server = await app.listen(input, ({ port }) => { bound = port; });
    assert.ok(Number.isInteger(bound) && bound > 0);
    assert.equal(server.address.port, bound);
    const response = await fetch("http://127.0.0.1:" + bound + "/");
    assert.equal(await response.text(), "ok");
    await app.close();
  }
});

test("request headers and content types, reply status and local redirects", async (t) => {
  const statuses = [];
  const { get } = await start(t, (app) => {
    app.use(async (_, res, next) => { await next(); statuses.push(res.statusCode); });
    app.get("/", (req, res) => res.json([req.get("Host"), req.getAll("X-A"), req.is("text/plain")]));
    app.get("/old", (_, res) => res.redirect("/new?q=1", 307));
    app.get("/bad", (_, res) => res.redirect("//other.example"));
  });
  const wire = await get("/", "Content-Type: Text/Plain; charset=utf-8\r\nX-A: a\r\nx-a: b\r\n");
  assert.deepEqual(JSON.parse(wire.split("\r\n\r\n")[1]), ["local", ["a", "b"], true]);
  assert.match(await get("/old"), /^HTTP\/1.1 307 [\s\S]*Location: \/new\?q=1\r\n/);
  assert.match(await get("/bad"), /^HTTP\/1.1 500 /);
  assert.deepEqual(statuses, [200, 307]);
});

test("custom pages retain status and Allow, and catch forwarded failures", async (t) => {
  const { get } = await start(t, (app) => {
    app.notFound((_, res) => res.html("<h1>Missing</h1>"))
      .errorPage(405, (_, res) => res.text("Wrong method"))
      .errorPage(500, (_, res) => res.text("Unavailable"))
      .onError((error, req, res, next) => next(error));
    app.post("/post", (_, res) => res.empty());
    app.get("/fail", () => { throw new Error("private"); });
    assert.throws(() => app.notFound(() => {}), /Duplicate/);
    assert.throws(() => app.errorPage(200, () => {}), RangeError);
  });
  assert.match(await get("/missing"), /^HTTP\/1.1 404 [\s\S]*<h1>Missing<\/h1>$/);
  assert.match(await get("/post"), /^HTTP\/1.1 405 [\s\S]*Allow: POST, OPTIONS[\s\S]*Wrong method$/);
  const failure = await get("/fail");
  assert.match(failure, /^HTTP\/1.1 500 [\s\S]*Unavailable$/);
  assert.doesNotMatch(failure, /private/);
});

test("idle sockets close quietly and incomplete requests get a single 408", async (t) => {
  const { connect } = await start(t, () => {}, { idleTimeoutMs: 100, requestTimeoutMs: 80 });
  const idle = connect();
  const partial = connect();
  const results = Promise.all([buffer(idle), buffer(partial)]);
  partial.write("GET / HTTP/1.1\r\n");
  const [silent, timeout] = await results;
  assert.equal(silent.length, 0);
  assert.match(timeout.toString(), /^HTTP\/1\.1 408 [^\r]+\r\nDate: [^\r]+\r\nContent-Length: 0\r\nConnection: close\r\n\r\n$/);
});

test("an incomplete request body also times out", async (t) => {
  const { connect } = await start(t, () => {}, { requestTimeoutMs: 50 });
  const client = connect();
  client.write("POST / HTTP/1.1\r\nHost: local\r\nContent-Length: 10\r\n\r\nabc");
  assert.match((await buffer(client)).toString(), /^HTTP\/1.1 408 /);
});

test("shutdown closes idle peers and lets active handlers finish beyond the read timeout", async (t) => {
  const entered = Promise.withResolvers();
  const { connect, get, app, server } = await start(t, (app) => {
    app.get("/", async (_, res) => {
      entered.resolve();
      await delay(100);
      res.text("complete");
    });
  }, { requestTimeoutMs: 30, shutdownTimeoutMs: 1500 });
  const idle = connect();
  await once(idle, "connect");
  const quiet = buffer(idle);
  const response = get("/");
  await entered.promise;
  const stopped = app.close();
  assert.equal((await quiet).length, 0);
  assert.match(await response, /complete$/);
  await stopped;
  assert.equal(server.activeConnections, 0);
});

test("connection limits reject excess clients and free capacity after close", async (t) => {
  const { connect, get } = await start(t, (app) => {
    app.get("/", (_, res) => res.text("ok"));
  }, { maxConnections: 1 });
  const first = connect();
  await once(first, "connect");
  const excess = connect();
  try {
    assert.equal((await buffer(excess)).length, 0);
  } catch (error) {
    assert.equal(error.code, "ECONNRESET");
  }
  first.write("GET / HTTP/1.1\r\nHost: local\r\nConnection: close\r\n\r\n");
  assert.match((await buffer(first)).toString(), /ok$/);
  assert.match(await get("/"), /ok$/);
});

test("configured limits reach the parser before app middleware runs", async (t) => {
  const logs = [];
  const { get, connect } = await start(t, (app) => {
    app.use((req, res, next) => { logs.push(req.method); return next(); });
    app.get("/", (_, res) => res.send("ok"));
  }, {
    env: { ORBYTE_MAX_FIELDS: "3", ORBYTE_MAX_BODY_BYTES: "2", ORBYTE_MAX_LINE_BYTES: "32" },
  });
  assert.match(await get("/"), /ok$/);
  assert.match(await get("/", "X: 1\r\nY: 2\r\n"), /^HTTP\/1.1 431 /);
  assert.match(await get("/" + "a".repeat(40)), /^HTTP\/1.1 414 /);
  const socket = connect();
  socket.write("POST / HTTP/1.1\r\nHost: local\r\nContent-Length: 3\r\n\r\nabc");
  assert.match((await buffer(socket)).toString(), /^HTTP\/1.1 413 /);
  assert.deepEqual(logs, ["GET"]);
});

test("an idle keep-alive deadline starts again after a response", async (t) => {
  const { connect } = await start(t, (app) => {
    app.get("/", (_, res) => res.text("done"));
  }, { idleTimeoutMs: 80 });
  const socket = connect();
  socket.write("GET / HTTP/1.1\r\nHost: local\r\n\r\n");
  const result = (await buffer(socket)).toString();
  assert.match(result, /^HTTP\/1.1 200 /);
  assert.match(result, /done$/);
});

for (const prepared of [true, false]) {
  test("shutdown signals close with prepared=" + prepared, async (t) => {
    const entered = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const { app, connect } = await start(t, app => {
      app.get("/", async (_, res) => {
        if (prepared) res.text("a\r\n\r\nb");
        entered.resolve();
        await resume.promise;
        if (!prepared) res.text("a\r\n\r\nb");
      });
    });
    const client = connect();
    client.write("GET / HTTP/1.1\r\nHost: local\r\n\r\n".repeat(2));
    await entered.promise;
    const done = app.close();
    resume.resolve();
    assert.match((await buffer(client)).toString(), /Connection: close\r\n\r\na\r\n\r\nb$/);
    await done;
  });
}

test("HTTP/1.0 accepts hostless requests and always closes", async t => {
  const { connect } = await start(t, app => app.get("/", (req, res) => res.text(req.version)));
  for (const [headers, expected] of [
    ["Connection: keep-alive\r\n", /^HTTP\/1\.0 200 .*Connection: close\r\n\r\n1\.0$/s],
    ["Transfer-Encoding: chunked\r\n", /^HTTP\/1\.1 400/],
    ["Expect: 100-continue\r\n", /^HTTP\/1\.0 200 .*Connection: close\r\n\r\n1\.0$/s],
    ["Expect: other\r\n", /^HTTP\/1\.1 417/],
  ]) {
    const socket = connect();
    socket.write("GET / HTTP/1.0\r\n" + headers + "\r\n");
    assert.match((await buffer(socket)).toString(), expected);
  }
});

test("absolute targets preserve escaped bytes and override Host", async t => {
  const { get } = await start(t, app => app.get("/", (req, res) =>
    res.text([req.get("host"), req.path, req.rawQuery].join("|"))));
  assert.ok((await get("https://[::1]:443?x=%2F")).endsWith("[::1]:443|/|x=%2F"));
  assert.ok((await get("http://example.org/")).endsWith("example.org|/|"));
});
