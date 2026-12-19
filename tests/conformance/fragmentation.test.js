import assert from "node:assert/strict";
import { test } from "node:test";
import { RequestParser } from "../../src/http/parser/request-parser.js";
import { listen, message } from "./wire.js";

function random(seed) {
  return max => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * max);
  };
}

test("seeded TCP splits preserve binary bodies and enforce framing limits", () => {
  for (let seed = 1; seed <= 128; seed++) {
    const pick = random(seed);
    const body = Buffer.from(Array.from({ length: 1 + pick(128) }, () => pick(256)));
    const chunked = seed % 2;
    const header = chunked ? "Transfer-Encoding: chunked" : "Content-Length: " + body.length;
    const wire = Buffer.concat([
      Buffer.from(message("POST /", header + "\r\n")),
      Buffer.from(chunked ? body.length.toString(16) + "\r\n" : ""),
      body, Buffer.from(chunked ? "\r\n0\r\n\r\n" : ""),
    ]);
    function parse(maxBodyBytes) {
      const parser = new RequestParser({ maxBodyBytes });
      for (let i = 0; i < wire.length;) {
        const part = wire.subarray(i, i + 1 + pick(17));
        i += part.length;
        const result = parser.push(part);
        if (result) {
          assert.equal(i, wire.length);
          assert.equal(result.remainder.length, 0);
          return result.request.body;
        }
      }
    }
    assert.deepEqual(parse(body.length), body, "seed " + seed);
    assert.throws(() => parse(body.length - 1), /BODY_TOO_LARGE/, "seed " + seed);
  }
});

test("seeded fragmentation preserves repeated field order and exact body boundaries", () => {
  for (let seed = 1; seed <= 128; seed++) {
    const pick = random(seed);
    const values = Array.from({ length: 2 + pick(6) }, () => String(pick(10000)));
    const fields = values.map((v, i) => (i % 2 ? "X-List" : "x-list") + ":\t" + v + " \r\n").join("");
    const size = pick(65);
    const data = Buffer.alloc(size, pick(256));
    const input = Buffer.concat([
      Buffer.from(message("POST /", fields + "Content-Length: " + size + "\r\n")), data,
    ]);
    const parser = new RequestParser({ maxBodyBytes: size });
    let result;
    for (let offset = 0; offset < input.length;) {
      const part = input.subarray(offset, offset + 1 + pick(13));
      offset += part.length;
      result = parser.push(part);
      assert.equal(Boolean(result), offset === input.length, "seed " + seed);
    }
    assert.deepEqual(result.request.headers.get("x-list"), values, "seed " + seed);
    assert.deepEqual(result.request.body, data, "seed " + seed);
  }
});

test("ambiguous framing cannot dispatch queued requests under concurrency", async t => {
  const calls = [];
  const { exchange } = await listen(t, app => app.post("/", (_, res) => {
    calls.push(1);
    res.empty();
  }));
  const pick = random(9112);
  await Promise.all(Array.from({ length: 32 }, async () => {
    const fields = ["Content-Length: 5", "Transfer-Encoding: chunked"];
    if (pick(2)) fields.reverse();
    const response = await exchange(message("POST /", fields.join("\r\n") + "\r\n", "0\r\n\r\n") + message("POST /"));
    assert.match(response, /^HTTP\/1.1 400 /);
    assert.equal(response.split("HTTP/1.1").length, 2);
  }));
  assert.deepEqual(calls, []);
});
