import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "../conformance/wire.js";

test("framing rejection terminates the connection without dispatching residual bytes", async t => {
  const seen = [];
  const { exchange } = await listen(t, app => app.use((req, res) => {
    seen.push(req.path);
    res.empty();
  }));
  const length = "Content-Length: 0";
  const transfer = "Transfer-Encoding: chunked";
  const start = "POST / HTTP/1.1\r\nHost: local\r\n";
  for (const fields of [
    [length, transfer], [transfer, length], [length, length], [transfer, transfer],
    [length, "Content-Length: 1"], ["Transfer-Encoding: chunked, gzip"],
    ["Content-Length : 0"], ["X: a", " folded"], ["X: a\n"],
  ]) {
    const wire = await exchange(start + fields.join("\r\n") + "\r\n\r\n" + message("GET /unused"));
    assert.match(wire, /^HTTP\/1\.1 400 [^\r]+\r\n(?:[^\r\n]+\r\n)*Connection: close\r\n\r\n$/);
    assert.deepEqual(seen, []);
  }
  assert.match(await exchange(message("GET /fresh")), /^HTTP\/1\.1 204 /);
  assert.deepEqual(seen, ["/fresh"]);
});

test("invalid chunk framing ends only the affected pipeline after earlier replies", async t => {
  const seen = [];
  const { exchange } = await listen(t, app => app.use((req, res) => {
    seen.push(req.path);
    res.empty();
  }));
  const valid = "GET /first HTTP/1.1\r\nHost: local\r\n\r\n";
  const invalid = "POST / HTTP/1.1\r\nHost: local\r\nTransfer-Encoding: chunked\r\n\r\n1\r\nx!\r\n";
  const wire = await exchange(valid + invalid + message("GET /unused"));
  assert.deepEqual(wire.match(/HTTP\/1\.1 \d+/g), ["HTTP/1.1 204", "HTTP/1.1 400"]);
  assert.match(wire, /Connection: close\r\n\r\n$/);
  assert.deepEqual(seen, ["/first"]);
});
