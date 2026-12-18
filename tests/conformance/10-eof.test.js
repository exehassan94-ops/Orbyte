import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "./wire.js";

test("9112 §8: EOF during a request never dispatches a partial message", async t => {
  let calls = 0;
  const { exchange } = await listen(t, app => app.post("/", (_, res) => { calls++; res.empty(); }));
  const line = "POST / HTTP/1.1\r\nHost: local\r\n";
  for (const input of [
    "POST / HTTP/1.1\r", line, line + "\r",
    line + "Content-Length: 3\r\n\r\nab",
    line + "Transfer-Encoding: chunked\r\n\r\n1\r\nx\r\n0\r\n",
  ]) {
    const wire = await exchange(input, true);
    assert.match(wire, /^HTTP\/1\.1 400 .*Connection: close\r\n\r\n$/s);
  }
  assert.equal(calls, 0);
  assert.equal(await exchange("", true), "");
  assert.match(await exchange(line + "Content-Length: 3\r\n\r\nabc", true), /^HTTP\/1\.1 204 /);
  assert.equal(calls, 1);
});

test("9112 §9.6: ignore further requests after explicit close", async t => {
  let calls = 0;
  const { exchange } = await listen(t, app => app.get("/", (_, res) => { calls++; res.text("done"); }));
  const wire = await exchange(message("GET /").repeat(2));
  assert.match(wire, /Connection: close\r\n\r\ndone$/);
  assert.equal(calls, 1);
});
