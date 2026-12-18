import assert from "node:assert/strict";
import { test } from "node:test";
import { RequestParser, RequestParseError } from "../../src/http/parser/request-parser.js";

function random(seed) {
  return max => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed * max / 2 ** 32);
  };
}

function parse(bytes, width) {
  const parser = new RequestParser({ maxBodyBytes: 256 });
  const messages = [];
  try {
    for (let offset = 0; offset < bytes.length;) {
      let input = bytes.subarray(offset, offset + width());
      offset += input.length;
      while (input.length) {
        const result = parser.push(input);
        if (!result) break;
        assert.ok(result.remainder.length < input.length);
        messages.push(result.request);
        input = result.remainder;
      }
    }
    parser.end();
    return { messages };
  } catch (error) {
    if (!(error instanceof RequestParseError)) throw error;
    assert.throws(() => parser.push(bytes), { code: "PARSER_CLOSED" });
    return { messages, error: error.code };
  }
}

const head = "POST /file?q=1 HTTP/1.1\r\nHost: local\r\n";
const get = "GET /next HTTP/1.1\r\nHost: local\r\n\r\n";

test("seeded binary bodies and mixed pipelines are independent of read boundaries", () => {
  for (let seed = 1; seed <= 128; seed++) {
    const pick = random(seed);
    const size = 1 + pick(256);
    const data = Buffer.from(Array.from({ length: size }, () => pick(256)));
    const bytes = Buffer.concat([
      Buffer.from(head + "Content-Length: " + size + "\r\n\r\n"), data,
      Buffer.from(head + "Transfer-Encoding: chunked\r\n\r\n" + size.toString(16) + ";id=x\r\n"),
      data, Buffer.from("\r\n0\r\nX-End: ok\r\n\r\n" + get),
    ]);
    const whole = parse(bytes, () => bytes.length);
    assert.equal(whole.error, undefined);
    assert.deepEqual(whole.messages.map(req => req.body), [data, data, Buffer.alloc(0)]);
    assert.deepEqual(whole.messages[1].trailers.get("x-end"), ["ok"]);
    assert.equal(whole.messages[2].path, "/next");
    assert.deepEqual(parse(bytes, () => 1 + pick(29)), whole, "seed " + seed);
    if (seed === 1) assert.deepEqual(parse(bytes, () => 1), whole);
  }
});

test("seeded truncations yield the same completed prefix and terminal error", () => {
  const pick = random(9112);
  const post = head + "Transfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n0\r\nX: ok\r\n\r\n";
  for (let length = 1; length < post.length; length++) {
    const bytes = Buffer.from(get + post.slice(0, length));
    const whole = parse(bytes, () => bytes.length);
    assert.equal(whole.messages.length, 1);
    assert.match(whole.error, /^INCOMPLETE_/);
    assert.deepEqual(parse(bytes, () => 1 + pick(13)), whole, "cut " + length);
  }
});
