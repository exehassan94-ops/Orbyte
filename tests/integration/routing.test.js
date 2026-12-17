import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { createServer } from "orbyte-server";

function application(t) {
  const app = createServer({ port: 0, shutdownTimeoutMs: 200, logger: { info() {}, error() {} } });
  t.after(() => app.close());
  return app;
}

async function request(server, method, path, content = "") {
  const socket = createConnection({ host: "127.0.0.1", port: server.address.port });
  socket.setTimeout(4000, () => socket.destroy(new Error("Response timeout")));
  socket.write(method + " " + path + " HTTP/1.1\r\nHost: local\r\nConnection: close\r\n" +
    "Content-Length: " + Buffer.byteLength(content) + "\r\n\r\n" + content);
  const wire = await buffer(socket);
  const split = wire.indexOf("\r\n\r\n");
  assert.ok(split > 0);
  const [line, ...fields] = wire.toString("ascii", 0, split).split("\r\n");
  return {
    status: Number(line.split(" ")[1]),
    headers: new Map(fields.map((field) => field.split(": "))),
    body: wire.subarray(split + 4),
  };
}

test("package entry point dispatches exact and async dynamic routes over TCP", async (t) => {
  const app = application(t);
  app.get("/users/:id", async (req, res) => {
    await new Promise((resolve) => setImmediate(resolve));
    res.send({ id: req.params.id, tags: req.query.getAll("tag") });
  }).get("/users/me", (_, res) => res.send("profile"))
    .post("/users", (req, res) => res.status(201).json({ name: req.body.toString() }));
  let address;
  const server = await app.listen(0, (bound) => { address = bound; });
  assert.equal(server.address.port, address.port);
  const result = await request(server, "GET", "/users/a%2Fb?tag=1&tag=2");
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(result.body), { id: "a/b", tags: ["1", "2"] });
  assert.equal((await request(server, "GET", "/users/me")).body.toString(), "profile");
  const created = await request(server, "POST", "/users", "Ada");
  assert.equal(created.status, 201);
  assert.deepEqual(JSON.parse(created.body), { name: "Ada" });
});

test("HEAD, OPTIONS and routing errors reach the client with correct framing", async (t) => {
  const app = application(t);
  app.get("/a/:id", (_, res) => res.send("🌍"));
  const server = await app.listen();
  const head = await request(server, "HEAD", "/a/7");
  assert.equal(head.headers.get("Content-Length"), "4");
  assert.equal(head.body.length, 0);
  for (const [method, path, status] of [
    ["OPTIONS", "/a/7", 204], ["OPTIONS", "*", 204], ["PUT", "/a/7", 405],
    ["GET", "/absent", 404], ["GET", "/a/%ff", 400], ["CUSTOM", "/a/7", 501],
  ]) {
    const result = await request(server, method, path);
    assert.equal(result.status, status);
    assert.equal(result.body.length, 0);
    assert.equal(result.headers.get("Allow"), [204, 405].includes(status) ? "GET, HEAD, OPTIONS" : undefined);
  }
});

test("explicit methods, binary and empty replies, and handler errors", async (t) => {
  const app = application(t);
  app.put("/", (_, res) => res.send(Buffer.of(0, 255)))
    .patch("/", (_, res) => res.status(202).send())
    .delete("/", (_, res) => res.send())
    .head("/", (_, res) => res.status(203).text("ok"))
    .options("/", (_, res) => res.send("custom"))
    .get("/", (_, res) => res.status(99).send("invalid"));
  const server = await app.listen();
  assert.deepEqual((await request(server, "PUT", "/")).body, Buffer.of(0, 255));
  assert.equal((await request(server, "PATCH", "/")).status, 202);
  assert.equal((await request(server, "DELETE", "/")).status, 204);
  assert.equal((await request(server, "HEAD", "/")).status, 203);
  assert.equal((await request(server, "OPTIONS", "/")).body.toString(), "custom");
  assert.equal((await request(server, "GET", "/")).status, 500);
});

test("startup errors and repeated shutdowns leave the app reusable", async (t) => {
  const app = application(t);
  await assert.rejects(app.listen(-1), RangeError);
  const first = await app.listen();
  await assert.rejects(app.listen(), /already started/);
  await first.close();
  await assert.rejects(app.listen(() => { throw new Error("startup failed"); }), /startup failed/);
  const second = await app.listen();
  await first.close();
  assert.equal((await request(second, "GET", "/")).status, 404);
  await Promise.all([app.close(), app.close()]);
});

test("overlapping patterns rank paths within the requested method", async (t) => {
  const app = application(t);
  app.get("/:collection/edit", (_, res) => res.send("general"))
    .get("/users/:id", (req, res) => res.send(req.params.id))
    .post("/users/me", (_, res) => res.empty());
  assert.throws(() => app.get("/users/:name", () => {}), /Duplicate route/);
  const server = await app.listen();
  assert.equal((await request(server, "GET", "/users/edit")).body.toString(), "edit");
  assert.equal((await request(server, "GET", "/teams/edit")).body.toString(), "general");
  assert.equal((await request(server, "GET", "/users/me")).body.toString(), "me");
  const denied = await request(server, "PUT", "/users/me");
  assert.equal(denied.status, 405);
  assert.equal(denied.headers.get("Allow"), "GET, POST, HEAD, OPTIONS");
  assert.equal((await request(server, "POST", "/users/me")).status, 204);
});

test("concurrent async handlers retain their own parameters, queries and bodies", async (t) => {
  const app = application(t);
  const count = 16;
  const gate = Promise.withResolvers();
  let arrived = 0;
  t.after(() => gate.resolve());
  app.post("/users/:user/posts/:post", async (req, res) => {
    if (++arrived === count) gate.resolve();
    await gate.promise;
    res.json({ ...req.params, tags: req.query.getAll("tag"), body: req.body.toString() });
  });
  const server = await app.listen();
  await Promise.all(Array.from({ length: count }, async (_, i) => {
    const url = "/users/u" + i + "/posts/" + i + "?tag=a&tag=" + i;
    const result = await request(server, "POST", url, "message-" + i);
    assert.equal(result.status, 200);
    assert.deepEqual(JSON.parse(result.body), {
      user: "u" + i, post: String(i), tags: ["a", String(i)], body: "message-" + i,
    });
  }));
});

test("pipelined routes keep reply order across a miss and a handler failure", async (t) => {
  const app = application(t);
  app.get("/items/:id", async (req, res) => {
    await new Promise((resolve) => setImmediate(resolve));
    res.text(req.params.id);
  }).get("/fail", () => { throw new Error("private detail"); });
  const server = await app.listen();
  const socket = createConnection({ host: "127.0.0.1", port: server.address.port });
  socket.setTimeout(4000, () => socket.destroy(new Error("Pipeline timeout")));
  socket.write(["/items/one", "/missing", "/items/two", "/fail", "/items/ignored"]
    .map((path) => "GET " + path + " HTTP/1.1\r\nHost: local\r\n\r\n").join(""));
  const replies = (await buffer(socket)).toString().split("HTTP/1.1 ").slice(1);
  assert.deepEqual(replies.map((reply) => reply.slice(0, 3)), ["200", "404", "200", "500"]);
  assert.deepEqual(replies.map((reply) => reply.split("\r\n\r\n")[1]), ["one", "", "two", ""]);
  assert.match(replies[3], /Connection: close/);
});
