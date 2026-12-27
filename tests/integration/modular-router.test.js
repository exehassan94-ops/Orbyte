import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { Router, createServer, json } from "orbyte-server";

async function start(t) {
  const app = createServer({ port: 0, shutdownTimeoutMs: 200, logger: { info() {}, error() {} } });
  t.after(() => app.close());
  return app;
}

async function request(server, method, path, content = "", type = "text/plain") {
  const socket = createConnection({ host: "127.0.0.1", port: server.address.port });
  socket.setTimeout(4000, () => socket.destroy(new Error("Response timeout")));
  socket.write(method + " " + path + " HTTP/1.1\r\nHost: local\r\nConnection: close\r\n" +
    "Content-Type: " + type + "\r\nContent-Length: " + Buffer.byteLength(content) + "\r\n\r\n" + content);
  const wire = await buffer(socket);
  const split = wire.indexOf("\r\n\r\n");
  const [line, ...fields] = wire.toString("ascii", 0, split).split("\r\n");
  return {
    status: Number(line.split(" ")[1]),
    headers: new Map(fields.map((field) => field.split(": "))),
    text: wire.subarray(split + 4).toString(),
  };
}

test("mounted router serves the documented example", async (t) => {
  const app = await start(t);
  const router = Router();
  app.use(json());
  router.get("/users", (req, res) => res.status(200).json({ message: "Users fetched" }));
  router.post("/users", (req, res) => res.status(201).json({ got: req.body }));
  app.use("/api", router);
  const server = await app.listen(0);
  const get = await request(server, "GET", "/api/users");
  assert.equal(get.status, 200);
  assert.equal(get.text, '{"message":"Users fetched"}');
  const post = await request(server, "POST", "/api/users", '{"a":1}', "application/json");
  assert.equal(post.status, 201);
  assert.equal(post.text, '{"got":{"a":1}}');
});

test("order, nesting, params, async handlers and route metadata", async (t) => {
  const app = await start(t);
  const order = [];
  app.use((req, res, next) => { order.push("app"); return next(); });
  const posts = Router().get("/:postId", async (req, res) => {
    await new Promise((resolve) => setImmediate(resolve));
    order.push("handler");
    res.json({ ...req.params, route: req.route });
  }, (req, res) => res.text("never"));
  const users = Router().use(async (req, res, next) => {
    order.push("users");
    await next();
  }).use("/:userId/posts", posts);
  const api = Router().use((req, res, next) => { order.push("api"); return next(); });
  api.use("/users", users);
  app.use("/api", api);
  const server = await app.listen(0);
  const res = await request(server, "GET", "/api/users/7/posts/9");
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.text), { userId: "7", postId: "9", route: "/api/users/:userId/posts/:postId" });
  assert.deepEqual(order, ["app", "api", "users", "handler"]);
});

test("multiple handlers pass control with next()", async (t) => {
  const app = await start(t);
  const router = Router().get("/x",
    (req, res, next) => { res.setHeader("X-A", "1"); return next(); },
    (req, res) => res.text("ok"));
  app.use("/r", router);
  const server = await app.listen(0);
  const res = await request(server, "GET", "/r/x");
  assert.equal(res.headers.get("X-A"), "1");
  assert.equal(res.text, "ok");
});

test("unmatched routes, 405, OPTIONS and HEAD behave like app routes", async (t) => {
  const app = await start(t);
  app.use("/api", Router().get("/users", (_, res) => res.text("list")));
  const server = await app.listen(0);
  assert.equal((await request(server, "GET", "/api/nope")).status, 404);
  assert.equal((await request(server, "GET", "/nope")).status, 404);
  const post = await request(server, "POST", "/api/users");
  assert.equal(post.status, 405);
  assert.match(post.headers.get("Allow"), /GET/);
  const options = await request(server, "OPTIONS", "/api/users");
  assert.equal(options.status, 204);
  const head = await request(server, "HEAD", "/api/users");
  assert.equal(head.status, 200);
  assert.equal(head.text, "");
});

test("errors reach app.onError and independent routers do not collide", async (t) => {
  const app = await start(t);
  app.onError((error, req, res) => res.status(500).json({ error: error.message }));
  const a = Router().get("/who", (_, res) => res.text("a")).get("/boom", () => { throw new Error("bad"); });
  const b = Router().get("/who", (_, res) => res.text("b"));
  app.use("/a", a).use("/b", b).use(a === b ? a : Router().get("/root", (_, res) => res.text("root")));
  const server = await app.listen(0);
  assert.equal((await request(server, "GET", "/a/who")).text, "a");
  assert.equal((await request(server, "GET", "/b/who")).text, "b");
  assert.equal((await request(server, "GET", "/root")).text, "root");
  const boom = await request(server, "GET", "/a/boom");
  assert.equal(boom.status, 500);
  assert.equal(boom.text, '{"error":"bad"}');
});

test("conflicts and invalid mounts fail at registration; app routes still work", async (t) => {
  const app = await start(t);
  app.get("/api/users", (_, res) => res.text("app"));
  assert.throws(() => app.use("/api", Router().get("/users", () => {})), /Duplicate/);
  assert.throws(() => app.use("/api", () => {}), TypeError);
  assert.throws(() => app.use("/api"), TypeError);
  assert.throws(() => app.use("/api", Router(), Router()), TypeError);
  app.get("/ok", (_, res) => res.text("fine"));
  const server = await app.listen(0);
  assert.equal((await request(server, "GET", "/ok")).text, "fine");
  assert.equal((await request(server, "GET", "/api/users")).text, "app");
});

test("late global middleware covers earlier routes but a router guard only covers later entries", async t => {
  const app = await start(t);
  const api = Router().get("/public", (_, res) => res.text("public"));
  api.use((_, res) => res.status(403).empty());
  api.get("/private", (_, res) => res.text("private"));
  app.use("/api", api);
  app.use((_, res, next) => { res.setHeader("X-Global", "yes"); return next(); });
  const server = await app.listen();
  const early = await request(server, "GET", "/api/public");
  assert.equal(early.status, 200);
  assert.equal(early.headers.get("X-Global"), "yes");
  assert.equal((await request(server, "GET", "/api/private")).status, 403);
});
