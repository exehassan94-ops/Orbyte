import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "./wire.js";
import { setImmediate } from "node:timers/promises";

test("one slow pipeline holds only its own subsequent requests", { timeout: 8000 }, async t => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const calls = [];
  const { exchange } = await listen(t, app => app.get("/:id", async (req, res) => {
    calls.push(req.params.id);
    if (req.path === "/slow") {
      entered.resolve();
      await release.promise;
    }
    res.text(req.params.id, { close: req.path === "/stop" });
  }));
  const pipeline = ["slow", "fast", "stop", "ignored"].map(id =>
    "GET /" + id + " HTTP/1.1\r\nHost: local\r\n\r\n").join("");
  const responses = exchange(pipeline);
  try {
    await Promise.race([entered.promise, responses.then(() => assert.fail("closed before handler"))]);
    assert.match(await exchange(message("GET /peer")), /\r\n\r\npeer$/);
    assert.deepEqual(calls, ["slow", "peer"]);
  } finally {
    release.resolve();
  }
  const replies = (await responses).split("HTTP/1.1 200 OK\r\n").slice(1);
  assert.deepEqual(replies.map(part => part.split("\r\n\r\n")[1]), ["slow", "fast", "stop"]);
  assert.match(replies[2], /Connection: close\r\n/);
  assert.deepEqual(calls, ["slow", "peer", "fast", "stop"]);
});

test("9112 §9.3.2: asynchronous handlers, HEAD and POST preserve response boundaries", async t => {
  const { exchange } = await listen(t, app => app.get("/:id", async (req, res) => {
    await setImmediate();
    res.text(req.params.id);
  }).post("/", (req, res) => res.text(req.body.toString())));
  const requests = Array.from({ length: 24 }, (_, i) =>
    "GET /" + i + " HTTP/1.1\r\nHost: local\r\n\r\n");
  const wire = await exchange(requests.join("") + "HEAD /hidden HTTP/1.1\r\nHost: local\r\n\r\n" +
    message("POST /", "Content-Length: 3\r\n", "end"));
  const parts = wire.split("HTTP/1.1 200 OK\r\n");
  assert.equal(parts.shift(), "");
  assert.deepEqual(parts.map(part => part.split("\r\n\r\n")[1]),
    [...requests.map((_, i) => String(i)), "", "end"]);
});

test("9112 §9.3: a later parse error follows the earlier final response", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => res.text("first")));
  const wire = await exchange("GET / HTTP/1.1\r\nHost: local\r\n\r\nGET / HTTP/1.1\r\n\r\n");
  assert.match(wire, /^HTTP\/1.1 200 .*firstHTTP\/1.1 400 .*Connection: close\r\n\r\n$/s);
});
