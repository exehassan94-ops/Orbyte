import assert from "node:assert/strict";
import { test } from "node:test";
import { BodyParser, BodyError } from "../../src/http/parser/body-parser.js";
import { HeaderParser } from "../../src/http/parser/header-parser.js";
import { RequestLineParser } from "../../src/http/parser/request-line.js";

const withLength = (length) => new Map([["content-length", [String(length)]]]);
const next = Buffer.from("GET /next HTTP/1.1\r\nHost: localhost\r\n\r\n");
const payload = Buffer.concat([Buffer.from("🌍\r\n\r\n"), Buffer.of(0, 255)]);

test("every body split preserves binary bytes and the next request", () => {
  for (let i = 0; i < payload.length; i++) {
    const parser = new BodyParser(withLength(payload.length));
    assert.equal(parser.push(payload.subarray(0, i)), null);
    const result = parser.push(Buffer.concat([payload.subarray(i), next]));
    assert.deepEqual(result, { body: payload, remainder: next });
    parser.end();
    assert.throws(() => parser.push(next), { code: "PARSER_CLOSED" });
  }
});

test("request line, headers and body chain across a single TCP read", () => {
  const head = Buffer.from("POST / HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0010\r\n\r\n");
  const line = new RequestLineParser().push(Buffer.concat([head, payload, next]));
  const section = new HeaderParser().push(line.remainder);
  const result = new BodyParser(section.headers).push(section.remainder);
  assert.deepEqual(result.body, payload);
  assert.equal(new RequestLineParser().push(result.remainder).path, "/next");
});

test("single-byte reads can reuse the input buffer", () => {
  const parser = new BodyParser(withLength(payload.length));
  const chunk = Buffer.alloc(1);
  let result;
  for (const byte of payload) {
    chunk[0] = byte;
    result = parser.push(chunk);
  }
  chunk.fill(0);
  assert.deepEqual(result.body, payload);
  assert.equal(result.remainder.length, 0);
});

test("absent and zero lengths finish immediately without consuming data", () => {
  for (const headers of [new Map(), withLength(0)]) {
    for (const chunk of [Buffer.alloc(0), next]) {
      const parser = new BodyParser(headers, { maxBodyBytes: 0 });
      assert.deepEqual(parser.push(chunk), { body: Buffer.alloc(0), remainder: chunk });
    }
  }
});

test("limits apply before buffering and accept exact lengths", () => {
  const options = { maxBodyBytes: payload.length };
  const parser = new BodyParser(withLength(payload.length), options);
  assert.deepEqual(parser.push(payload).body, payload);
  for (const n of [payload.length + 1, "9007199254740993", "9".repeat(500)]) {
    assert.throws(() => new BodyParser(withLength(n), options), { code: "BODY_TOO_LARGE" });
  }
  assert.throws(() => new BodyParser(withLength(1048577)), { code: "BODY_TOO_LARGE" });
  for (const maxBodyBytes of [-1, 1.5, Infinity]) {
    assert.throws(() => new BodyParser(new Map(), { maxBodyBytes }), RangeError);
  }
});

test("EOF before any declared byte boundary fails and closes the parser", () => {
  for (let i = 0; i < payload.length; i++) {
    const parser = new BodyParser(withLength(payload.length));
    parser.push(payload.subarray(0, i));
    assert.throws(() => parser.end(),
      (error) => error instanceof BodyError && error.code === "INCOMPLETE_BODY");
    assert.throws(() => parser.push(next), { code: "PARSER_CLOSED" });
  }
});

test("invalid lengths and transfer coding cannot fall back to an empty body", () => {
  for (const values of [["-1"], ["1.5"], [""], ["2", "2"], ["1e3"]]) {
    const headers = new Map([["content-length", values]]);
    assert.throws(() => new BodyParser(headers), { code: "INVALID_CONTENT_LENGTH" });
  }
  const headers = new Map([["transfer-encoding", ["gzip"]]]);
  assert.throws(() => new BodyParser(headers), { code: "UNSUPPORTED_TRANSFER_ENCODING" });
  headers.set("transfer-encoding", ["chunked"]);
  headers.set("content-length", ["0"]);
  assert.throws(() => new BodyParser(headers), { code: "AMBIGUOUS_FRAMING" });
});
