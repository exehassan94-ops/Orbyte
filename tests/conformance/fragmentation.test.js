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

// Generate valid messages from known values, then vary transport boundaries
// independently from HTTP chunk boundaries. Never connect to a live target.
test("generated uploads round-trip across arbitrary TCP and HTTP chunk boundaries", t => {
  const start = Number(process.env.ORBYTE_CASE_SEED ?? 0);
  const count = Number(process.env.ORBYTE_CASE_COUNT ?? 128);
  assert.ok(Number.isSafeInteger(start) && start >= 0 && start <= 0xffffffff);
  assert.ok(Number.isSafeInteger(count) && count > 0 && count <= 100000);
  t.diagnostic("ORBYTE_CASE_SEED=" + start + " ORBYTE_CASE_COUNT=" + count);
  for (let i = 0; i < count; i++) {
    const seed = (start + i) >>> 0;
    try {
      checkUpload(seed);
    } catch (cause) {
      throw new Error("Replay with ORBYTE_CASE_SEED=" + seed + " ORBYTE_CASE_COUNT=1", { cause });
    }
  }
});

function checkUpload(seed) {
  const pick = random(seed);
  const method = ["POST", "PUT", "PATCH"][seed % 3];
  const path = "/uploads/" + seed;
  const body = Buffer.alloc(pick(1025));
  for (let i = 0; i < body.length; i++) body[i] = pick(256);
  const chunked = seed % 2 === 0;
  const framing = chunked ? "Transfer-Encoding: chunked" : "Content-Length: " + body.length;
  const head = message(method + " " + path + "?part=1&part=2", framing + "\r\n");
  const parts = [Buffer.from(head)];
  if (chunked) {
    for (let i = 0; i < body.length;) {
      const part = body.subarray(i, i + 1 + pick(128));
      parts.push(Buffer.from(part.length.toString(16) + "\r\n"), part, Buffer.from("\r\n"));
      i += part.length;
    }
    parts.push(Buffer.from("0\r\n\r\n"));
  } else {
    parts.push(body);
  }
  const wire = Buffer.concat(parts);
  const parser = new RequestParser();
  let result;
  for (let i = 0; i < wire.length;) {
    const fragment = wire.subarray(i, i + 1 + pick(96));
    i += fragment.length;
    result = parser.push(fragment);
    assert.equal(Boolean(result), i === wire.length);
  }
  assert.equal(result.remainder.length, 0);
  assert.equal(result.request.method, method);
  assert.equal(result.request.path, path);
  assert.deepEqual(result.request.query.getAll("part"), ["1", "2"]);
  assert.deepEqual(result.request.body, body);
  parser.end();
}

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
