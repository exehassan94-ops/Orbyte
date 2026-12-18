import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "./wire.js";

const get = "GET / HTTP/1.1\r\nHost: local\r\n";

test("9112 §9.3: reuse up to the configured request cap and close once", async t => {
  let count = 0;
  const { exchange } = await listen(t, app => app.get("/", (_, res) => res.text(String(++count))),
    { maxRequestsPerConnection: 3 });
  const wire = await exchange((get + "\r\n").repeat(4));
  assert.equal(count, 3);
  assert.equal(wire.match(/Connection: close/g)?.length, 1);
  assert.match(wire, /\r\n\r\n1HTTP\/1\.1 200 .*\r\n\r\n2HTTP\/1\.1 200 .*Connection: close\r\n\r\n3$/s);
});

test("9112 §9.6: close wins across repeated Connection fields", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => res.text("one")));
  const wire = await exchange(get + "Connection: keep-alive\r\nConnection: Foo, cLoSe\r\n\r\n" + message("GET /"));
  assert.equal(wire.match(/HTTP\/1.1/g).length, 1);
  assert.match(wire, /Connection: close\r\n\r\none$/);
});
