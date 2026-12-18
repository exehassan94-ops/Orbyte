import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "orbyte-server";
import { listen, message } from "../conformance/wire.js";

test("structured metrics count connections and responses without request content", async t => {
  const events = [];
  const done = Promise.withResolvers();
  const { exchange } = await listen(t, app => app.post("/:id", (_, res) => res.status(201).text("secret")), {
    onEvent(event) {
      events.push(event);
      if (event.type === "disconnected") done.resolve();
    },
  });
  await exchange(message("POST /secret?q=secret", "Authorization: secret\r\nContent-Length: 6\r\n", "secret"));
  await done.promise;
  assert.deepEqual(events.map(e => e.type), ["connected", "request", "response", "disconnected"]);
  assert.equal(events[0].active, 1);
  assert.equal(events[2].status, 201);
  assert.ok(events[2].durationMs >= 0);
  assert.equal(events[3].active, 0);
  assert.ok(events.every(Object.isFrozen));
  assert.doesNotMatch(JSON.stringify(events), /secret|127\.0\.0\.1/i);
});

test("observer failures cannot prevent errors, timeouts or subsequent responses", async t => {
  assert.throws(() => createServer({ onEvent: true }), /onEvent/);
  const seen = [];
  const { exchange } = await listen(t, app => app.get("/", (_, res) => res.empty()), {
    requestTimeoutMs: 100,
    onEvent(event) {
      seen.push(event);
      if (event.type === "connected") throw new Error("sink failed");
      return Promise.reject(new Error("sink rejected"));
    },
  });
  assert.match(await exchange("GET / HTTP/1.1\r\n\r\n"), /^HTTP\/1.1 400 /);
  assert.match(await exchange("GET / HTTP/1.1\r\n"), /^HTTP\/1.1 408 /);
  assert.match(await exchange(message("GET /")), /^HTTP\/1.1 204 /);
  assert.ok(seen.some(e => e.type === "parse-error" && e.status === 400));
  assert.ok(seen.some(e => e.type === "timeout" && e.phase === "headers"));
});
