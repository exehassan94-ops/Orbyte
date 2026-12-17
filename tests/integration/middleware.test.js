import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { createServer, cors, json, logger } from "orbyte-server";

test("middleware can recover locally from a rejected downstream handler", async (t) => {
  const request = await start(t, (app) => {
    app.use(async (_, res, next) => {
      try {
        await next();
      } catch {
        res.status(409).text("conflict");
      }
    });
    app.get("/", async () => { throw new Error("rejected"); });
  });
  const result = await request("/");
  assert.equal(result.status, 409);
  assert.equal(result.content, "conflict");
});

async function start(t, configure) {
  const app = createServer({ port: 0, shutdownTimeoutMs: 200, logger: { info() {}, error() {} } });
  t.after(() => app.close());
  configure(app);
  const server = await app.listen();
  return async (path, { method = "GET", headers = [], body = "" } = {}) => {
    const socket = createConnection({ host: "127.0.0.1", port: server.address.port });
    socket.setTimeout(4000, () => socket.destroy(new Error("Request timeout")));
    socket.write([
      method + " " + path + " HTTP/1.1", "Host: localhost", "Connection: close",
      "Content-Length: " + Buffer.byteLength(body), ...headers, "", body,
    ].join("\r\n"));
    const [head, content] = (await buffer(socket)).toString().split("\r\n\r\n");
    return { status: Number(head.split(" ")[1]), head, content };
  };
}

test("global and route middleware share params in order without crossing requests", async (t) => {
  const request = await start(t, (app) => {
    app.use((req, res, next) => { req.trace = [req.params.id]; return next(); });
    app.get("/x/:id", async (req, res, next) => {
      await new Promise((resolve) => setImmediate(resolve));
      req.trace.push("route");
      await next();
    }, (req, res) => res.json(req.trace));
    app.get("/y/:id", (req, res) => res.json(req.trace));
  });
  const replies = await Promise.all([request("/x/1"), request("/x/2"), request("/y/3")]);
  assert.deepEqual(replies.map((r) => JSON.parse(r.content)), [["1", "route"], ["2", "route"], ["3"]]);
});

test("global middleware can intercept a request and observes automatic replies", async (t) => {
  const seen = [];
  const request = await start(t, (app) => {
    app.use(async (req, res, next) => {
      if (req.path === "/stop") return res.status(403).text("blocked");
      await next();
      seen.push(res.prepared);
    }).get("/stop", () => assert.fail());
  });
  assert.equal((await request("/stop")).status, 403);
  assert.equal((await request("/missing")).status, 404);
  assert.equal((await request("/stop", { method: "OPTIONS" })).status, 403);
  assert.deepEqual(seen, [true]);
});

test("pipelined requests isolate parsed bodies, origins and error replies", async (t) => {
  const app = createServer({ port: 0, logger: { info() {}, error() {} } });
  t.after(() => app.close());
  const logs = [];
  app.use(logger({ write: (entry) => logs.push(entry) }), cors(), json());
  app.post("/", (req, res) => res.json(req.body));
  const server = await app.listen();
  const socket = createConnection({ host: "127.0.0.1", port: server.address.port });
  socket.setTimeout(4000, () => socket.destroy(new Error("Pipeline timeout")));
  const base = "POST / HTTP/1.1\r\nHost: local\r\nContent-Type: application/json\r\n";
  socket.write(base + "Origin: https://app.example\r\nContent-Length: 1\r\n\r\n{" +
    base + "Connection: close\r\nTransfer-Encoding: chunked\r\n\r\n4\r\nnull\r\n0\r\n\r\n");
  const replies = (await buffer(socket)).toString().split("HTTP/1.1 ").slice(1);
  assert.equal(replies.length, 2);
  assert.match(replies[0], /^400 /);
  assert.match(replies[0], /Access-Control-Allow-Origin: \*/);
  assert.match(replies[1], /^200 /);
  assert.doesNotMatch(replies[1], /Access-Control-Allow-Origin/);
  assert.ok(replies[1].endsWith("\r\n\r\nnull"));
  assert.equal(logs.length, 2);
});

test("registration validates every function before adding it", () => {
  assert.throws(() => json({ limit: -1 }), RangeError);
  assert.throws(() => cors({ origins: ["bad"] }), TypeError);
  assert.throws(() => logger({ write: true }), TypeError);
  const app = createServer();
  assert.throws(() => app.onError(false), TypeError);
  assert.throws(() => app.use(), TypeError);
  assert.throws(() => app.use(() => {}, null), TypeError);
  assert.throws(() => app.get("/", undefined, () => {}), TypeError);
  assert.equal(app.get("/", () => {}), app);
});

test("JSON respects media types, byte limits, charset and raw bytes", async (t) => {
  const request = await start(t, (app) => {
    app.post("/", json({ limit: 8 }), (req, res) => {
      res.json({ value: req.body, raw: req.rawBody?.toString(), binary: Buffer.isBuffer(req.body) });
    });
  });
  const post = (body, type = "application/json") =>
    request("/", { method: "POST", headers: ["Content-Type: " + type], body });
  const result = await post("false", "application/problem+json; charset=UTF-8");
  assert.deepEqual(JSON.parse(result.content), { value: false, raw: "false", binary: false });
  assert.equal((await post("{")).status, 400);
  assert.deepEqual(JSON.parse((await post("")).content), { raw: "", binary: false });
  assert.equal((await post(" ")).status, 400);
  assert.equal((await post('"🌍🌍"')).status, 413);
  assert.equal((await post("null", "application/json;charset=latin1")).status, 415);
  assert.equal(JSON.parse((await post("text", "text/plain")).content).binary, true);
});

test("empty JSON on GET and DELETE passes through without inventing data", async t => {
  const send = await start(t, app => {
    app.use(json());
    const respond = (req, res) => res.json([req.body === undefined, req.rawBody.length]);
    app.get("/", respond).delete("/", respond);
  });
  for (const method of ["GET", "DELETE"]) {
    const result = await send("/", { method, headers: ["Content-Type: application/json"] });
    assert.equal(result.status, 200);
    assert.deepEqual(JSON.parse(result.content), [true, 0]);
  }
});

test("request logs contain only the method and registered pattern", async (t) => {
  const logs = [];
  const request = await start(t, (app) => {
    app.use(logger({ write: (item) => logs.push(item) }));
    app.get("/users/:id", (_, res) => res.empty());
  });
  await request("/users/private?key=hidden");
  await request("/unknown");
  assert.deepEqual(logs, [{ method: "GET", route: "/users/:id" }, { method: "GET", route: null }]);
});

test("CORS checks origins, actual route methods and requested header names", async (t) => {
  const request = await start(t, (app) => {
    app.use(cors({ origins: ["https://app.example"] }));
    app.post("/items/:id", (_, res) => res.empty());
  });
  const preflight = (origin, method, name) => request("/items/1", {
    method: "OPTIONS",
    headers: ["Origin: " + origin, "Access-Control-Request-Method: " + method,
      "Access-Control-Request-Headers: " + name],
  });
  const origin = "https://app.example";
  const result = await preflight(origin, "POST", "Content-Type");
  assert.equal(result.status, 204);
  assert.match(result.head, /Access-Control-Allow-Origin: https:\/\/app\.example\r\n/);
  assert.match(result.head, /Access-Control-Allow-Methods: POST, OPTIONS/);
  assert.match(result.head, /Access-Control-Allow-Headers: content-type/);
  assert.match(result.head, /Vary: Origin, Access-Control-Request-Method, Access-Control-Request-Headers/);
  for (const denied of [
    await preflight(origin, "DELETE", "Content-Type"),
    await preflight(origin, "POST", "Authorization"),
    await preflight("https://other.example", "POST", "Content-Type"),
  ]) {
    assert.equal(denied.status, 403);
    assert.doesNotMatch(denied.head, /Access-Control-Allow-Origin/);
  }
  const denied = await request("/items/1", { method: "POST", headers: ["Origin: https://other.example"] });
  assert.doesNotMatch(denied.head, /Access-Control-Allow-Origin/);
});

test("middleware headers apply to automatic responses and invalid values never reach the wire", async (t) => {
  const request = await start(t, (app) => {
    app.use(cors());
    app.get("/", (_, res) => res.setHeader("X-Test", "x\r\nInvalid: x").send("secret"));
  });
  const missing = await request("/missing", { headers: ["Origin: https://app.example"] });
  assert.equal(missing.status, 404);
  assert.match(missing.head, /Access-Control-Allow-Origin: \*/);
  const invalid = await request("/");
  assert.equal(invalid.status, 500);
  assert.doesNotMatch(invalid.head, /Invalid/);
});

test("a custom Content-Type overrides each buffered helper default exactly once", async t => {
  const send = await start(t, app => {
    for (const name of ["text", "html", "json"]) {
      app.get("/" + name, (_, res) => res.setHeader("cOnTenT-TyPe", "application/custom")[name]("ok"));
    }
    app.get("/bad", (_, res) => res.setHeader("Content-Type", "text/plain\r\nX-Bad: yes").text("oops"));
  });
  for (const name of ["text", "html", "json"]) {
    const { status, head, content } = await send("/" + name);
    assert.equal(status, 200);
    assert.deepEqual(head.match(/Content-Type:.*/gi), ["Content-Type: application/custom"]);
    assert.equal(content, name === "json" ? '"ok"' : "ok");
  }
  assert.equal((await send("/bad")).status, 500);
});

test("error middleware and 500 pages can replace stale headers", async t => {
  for (const page of [true, false]) {
    const send = await start(t, app => {
      app.use(cors());
      app.get("/", (_, res) => {
        res.status(201).setHeader("X-Trace", "old").setHeader("Set-Cookie", "stale=1");
        throw new Error("private");
      });
      const render = (_, res) => res.text("recovered", { headers: {
        "x-trace": "new", "Access-Control-Allow-Origin": "https://app.example",
      } });
      if (page) app.errorPage(500, render);
      else app.onError((err, req, res) => render(req, res));
    });
    const { status, head, content } = await send("/", { headers: ["Origin: https://app.example"] });
    assert.equal(status, 500);
    assert.equal(content, "recovered");
    assert.match(head, /x-trace: new/);
    assert.match(head, /Access-Control-Allow-Origin: https:\/\/app.example/);
    assert.doesNotMatch(head, /old|stale/);
  }
});

test("async exceptions and next(error) reach ordered error handlers", async (t) => {
  const request = await start(t, (app) => {
    app.get("/throw", async () => { throw new Error("private"); });
    app.get("/forward", (_, res, next) => { next(new Error("private")); });
    app.get("/missing", () => {});
    app.onError((error, req, res, next) => {
      if (req.path === "/throw") throw new Error("replacement");
      return next(error);
    });
    app.onError(async (error, req, res) => {
      if (error.message === "replacement") return res.status(503).send("unavailable");
      res.json({ failed: true });
    });
  });
  assert.equal((await request("/throw")).status, 503);
  for (const path of ["/forward", "/missing"]) {
    const response = await request(path);
    assert.equal(response.status, 500);
    assert.deepEqual(JSON.parse(response.content), { failed: true });
  }
});

test("unhandled and post-response failures use the safe HTTP fallback", async (t) => {
  const request = await start(t, (app) => {
    app.get("/early", () => { throw new Error("secret"); });
    app.get("/late", (_, res) => { res.text("secret"); throw new Error("secret"); });
    app.onError((error, req, res, next) => next(error));
  });
  for (const path of ["/early", "/late"]) {
    const result = await request(path);
    assert.equal(result.status, 500);
    assert.equal(result.content, "");
  }
});
