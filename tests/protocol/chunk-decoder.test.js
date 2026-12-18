import assert from "node:assert/strict";
import { test } from "node:test";
import { BodyParser, BodyError } from "../../src/http/parser/body-parser.js";
import { HeaderParser } from "../../src/http/parser/header-parser.js";

const headers = new Map([["transfer-encoding", ["Chunked"]]]);
const payload = Buffer.from("0123456789\r\n\x00\xff", "latin1");
const wire = Buffer.from(
  '00A ; key = "a;\\"b";flag;token=ok\r\n0123456789\r\n4\r\n\r\n\x00\xff\r\n' +
  "00;end\r\nX-Test: first\r\nx-test: second\r\n\r\n", "latin1"
);
const next = Buffer.from("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");

function rejects(input, code, maxBodyBytes = 1024) {
  const parser = new BodyParser(headers, { maxBodyBytes });
  assert.throws(() => parser.push(Buffer.from(input)),
    (error) => error instanceof BodyError && error.code === code, input.slice(0, 30));
  assert.throws(() => parser.push(next), { code: "PARSER_CLOSED" });
}

test("every split preserves binary data, trailer order and the next request", () => {
  for (let i = 0; i < wire.length; i++) {
    const parser = new BodyParser(headers, { maxBodyBytes: payload.length });
    assert.equal(parser.push(wire.subarray(0, i)), null);
    const result = parser.push(Buffer.concat([wire.subarray(i), next]));
    assert.deepEqual(result.body, payload);
    assert.deepEqual(result.trailers, new Map([["x-test", ["first", "second"]]]));
    assert.deepEqual(result.remainder, next);
    parser.end();
    assert.throws(() => parser.push(next), { code: "PARSER_CLOSED" });
  }
});

test("one-byte reads and early EOF at each boundary", () => {
  const parser = new BodyParser(headers);
  for (let i = 0; i < wire.length; i++) {
    const partial = new BodyParser(headers);
    partial.push(wire.subarray(0, i));
    assert.throws(() => partial.end(), { code: "INCOMPLETE_BODY" });
    const result = parser.push(Buffer.of(wire[i]));
    if (i === wire.length - 1) assert.deepEqual(result.body, payload);
    else assert.equal(result, null);
  }
});

test("header parser feeds a zero-length chunked message with no trailers", () => {
  const section = new HeaderParser().push(Buffer.from(
    "Host: localhost\r\nTransfer-Encoding: CHUNKED\r\n\r\n0\r\n\r\n"
  ));
  const parser = new BodyParser(section.headers, { maxBodyBytes: 0 });
  assert.deepEqual(parser.push(section.remainder), {
    body: Buffer.alloc(0), remainder: Buffer.alloc(0), trailers: new Map(),
  });
});

test("rejects malformed sizes, extensions and data delimiters", () => {
  for (const size of ["", "-1", " 1", "g"]) rejects(size + "\r\n", "INVALID_CHUNK_SIZE");
  for (const suffix of ["x1", ";", ";a=", ';a="open', ";a=b ", ";a=\x00"]) {
    rejects("1" + suffix + "\r\n", "INVALID_CHUNK_EXTENSION");
  }
  for (const input of ["1\n", "1\rX", "1\r\naX", "1\r\na\rX", "0\r\n\n"]) {
    rejects(input, "INVALID_CHUNK_CRLF");
  }
});

test("limits decoded bytes across chunks before receiving oversized data", () => {
  rejects("1\r\na\r\n2\r\n", "BODY_TOO_LARGE", 2);
  rejects("f".repeat(100) + "\r\n", "BODY_TOO_LARGE");
  rejects("1\r\n", "BODY_TOO_LARGE", 0);
});

test("a single full-size binary chunk ends at its exact byte boundary", () => {
  const body = Buffer.alloc(1024 * 1024, 0xff);
  const parser = new BodyParser(headers);
  assert.equal(parser.push(Buffer.from(body.length.toString(16) + "\r\n")), null);
  for (let offset = 0; offset < body.length; offset += 8191) {
    assert.equal(parser.push(body.subarray(offset, offset + 8191)), null);
  }
  const result = parser.push(Buffer.concat([Buffer.from("\r\n0\r\n\r\n"), next]));
  assert.deepEqual(result.body, body);
  assert.deepEqual(result.remainder, next);
  rejects("100001\r\n", "BODY_TOO_LARGE", body.length);
});

test("zero chunk shares the exact metadata budget with trailers", () => {
  const fields = ("X:" + "a".repeat(8188) + "\r\n").repeat(8);
  assert.equal(fields.length, 65536);
  const parse = text => new BodyParser(headers, { maxBodyBytes: 0 }).push(Buffer.from(text));
  const result = parse("0\r\n" + fields + "\r\n");
  assert.equal(result.trailers.get("x").length, 8);
  assert.equal(result.body.length, 0);
  rejects("00\r\n" + fields + "\r\n", "CHUNK_METADATA_TOO_LARGE");
  assert.equal(parse("0\r\n" + "X: z\r\n".repeat(100) + "\r\n").trailers.get("x").length, 100);
});

test("limits framing bytes, individual lines and trailer count", () => {
  rejects("0".repeat(8193), "CHUNK_LINE_TOO_LONG");
  rejects(("1;key=" + "a".repeat(4096) + "\r\nx\r\n").repeat(16), "CHUNK_METADATA_TOO_LARGE");
  rejects("0\r\n" + "X: a\r\n".repeat(101), "TOO_MANY_TRAILERS");
  rejects("0\r\n" + ("X:" + "a".repeat(8190) + "\r\n").repeat(8), "CHUNK_METADATA_TOO_LARGE");
});

test("rejects malformed trailers and attempts to redefine framing or routing", () => {
  for (const field of ["Content-Length", "Transfer-Encoding", "HOST", "Connection"]) {
    rejects("0\r\n" + field + ": x\r\n", "FORBIDDEN_TRAILER");
  }
  for (const line of [" folded", "Bad : x", "X: \x00"]) {
    rejects("0\r\n" + line + "\r\n", "INVALID_TRAILER");
  }
});
