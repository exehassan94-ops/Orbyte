import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "./wire.js";
import { rejects, splits } from "./parser.js";

test("9112 §6.3: decimal lengths count octets and respect the body limit", () => {
  const input = message("POST /", "Content-Length: 0002\r\n", "\xc3\xa9");
  splits(input, req => assert.equal(req.body.toString(), "é"), { maxBodyBytes: 2 });
  rejects(input, "BODY_TOO_LARGE", { maxBodyBytes: 1 });
  rejects(message("POST /", "Content-Length: -1\r\n"), "INVALID_CONTENT_LENGTH");
});

test("9112 §6.3: reject ambiguous or indeterminate lengths and close", async t => {
  let calls = 0;
  const { exchange } = await listen(t, app => app.post("/", (_, res) => { calls++; res.empty(); }));
  const length = "Content-Length: 0";
  const coding = "Transfer-Encoding: ";
  for (const [fields, status] of [
    [[length, coding + "chunked"], 400], [[coding + "chunked", length], 400],
    [[coding + "gzip"], 400], [[coding + "chunked, gzip"], 400],
    [[coding + "chunked, chunked"], 400], [[coding + "gzip, chunked"], 501],
    [[coding + "gzip, chunked", length], 400],
  ]) {
    const wire = await exchange("POST / HTTP/1.1\r\nHost: local\r\n" + fields.join("\r\n") + "\r\n\r\n");
    assert.equal(Number(wire.split(" ")[1]), status, fields.join("; "));
    assert.match(wire, /\r\nConnection: close\r\n\r\n$/);
  }
  assert.equal(calls, 0);
});
